import { Server } from 'socket.io';
import { verifyAccessToken } from '../services/tokenService.js';
import { runWithTenant } from '../context/tenantContext.js';
import * as tickets from '../services/ticketService.js';
import { Comment } from '../models/Comment.js';
import { rooms, setIo } from './emitter.js';
import * as presence from './presence.js';
import { AppError, notFound } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

const isId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);

async function ticketWithComments(ticket) {
  const comments = await Comment.find({ ticketId: ticket._id }).sort({ createdAt: 1, _id: 1 }).limit(100);
  return { ticket: ticket.toJSON(), comments: comments.map((c) => c.toJSON()) };
}

export function createSocketServer(httpServer) {
  const io = new Server(httpServer);
  setIo(io);

  // Handshake authentication: a connection without a valid JWT never reaches "connection".
  io.use((socket, next) => {
    try {
      socket.data.user = verifyAccessToken(socket.handshake.auth?.token ?? '');
      next();
    } catch (err) {
      const error = new Error('UNAUTHORIZED');
      error.data = { code: 'UNAUTHORIZED', message: err.message };
      next(error);
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const tenantRoom = rooms.tenant(user.tenantId);
    socket.join([tenantRoom, rooms.user(user.userId)]);
    if (tickets.isStaff(user)) socket.join(rooms.staff(user.tenantId));

    const publishPresence = () => io.to(tenantRoom).emit('presence:agents', presence.list(user.tenantId));
    if (user.role === 'agent') {
      presence.add(user);
      publishPresence();
    }
    // A socket may not outlive its access token; the client refreshes and reconnects.
    const expiry = setTimeout(() => {
      socket.emit('auth:expired');
      socket.disconnect(true);
    }, Math.max(user.exp * 1000 - Date.now(), 0));

    /** Wraps an event handler: tenant context, acknowledgement and error reporting. */
    const handle = (event, handler) => socket.on(event, async (...args) => {
      const ack = typeof args.at(-1) === 'function' ? args.pop() : () => {};
      try {
        const data = await runWithTenant(user.tenantId, () => handler(args[0] ?? {}));
        ack({ ok: true, ...data });
      } catch (err) {
        if (!(err instanceof AppError)) logger.error({ err, event }, 'socket handler failed');
        const known = err instanceof AppError;
        ack({ ok: false, error: { code: known ? err.code : 'INTERNAL_ERROR', message: known ? err.message : 'Request failed' } });
      }
    });

    const openTicket = async (ticketId) => {
      if (!isId(ticketId)) throw notFound('Ticket');
      const ticket = await tickets.getTicket(ticketId, user); // tenant + ownership check
      await socket.join(rooms.ticket(ticketId));
      return ticket;
    };

    handle('ticket:open', async ({ ticketId }) => ticketWithComments(await openTicket(ticketId)));

    handle('ticket:close', async ({ ticketId }) => {
      if (isId(ticketId)) await socket.leave(rooms.ticket(ticketId));
      return {};
    });

    handle('ticket:typing', async ({ ticketId, isTyping }) => {
      if (!isId(ticketId) || !socket.rooms.has(rooms.ticket(ticketId))) {
        throw new AppError(409, 'TICKET_NOT_OPEN', 'Open the ticket first');
      }
      socket.to(rooms.ticket(ticketId)).emit('ticket:typing', {
        ticketId, userId: user.userId, name: user.name, isTyping: Boolean(isTyping),
      });
      return {};
    });

    handle('presence:list', async () => ({ onlineAgents: presence.list(user.tenantId) }));

    // Resync after a network drop or server restart: rejoin ticket rooms and return a fresh snapshot.
    handle('sync', async ({ openTickets }) => {
      const ids = (Array.isArray(openTickets) ? openTickets : []).filter(isId).slice(0, 20);
      const open = [];
      for (const id of ids) {
        const ticket = await openTicket(id).catch(() => null); // deleted or no longer visible
        if (ticket) open.push(await ticketWithComments(ticket));
      }
      const [list, stats] = await Promise.all([tickets.listTickets({ page: 1, limit: 50 }, user), tickets.getStats(user)]);
      return {
        snapshot: {
          tickets: list.data.map((t) => t.toJSON()),
          stats,
          open,
          rooms: [...socket.rooms].filter((r) => r !== socket.id),
          onlineAgents: presence.list(user.tenantId),
          serverTime: new Date().toISOString(),
        },
      };
    });

    socket.on('disconnect', () => {
      clearTimeout(expiry);
      if (user.role === 'agent') {
        presence.remove(user);
        publishPresence();
      }
    });
  });

  return io;
}
