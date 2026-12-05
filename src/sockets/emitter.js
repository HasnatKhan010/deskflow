/** Rooms and server-to-client emits. Services call this; they never touch Socket.IO directly. */
let io = null;
export const setIo = (server) => { io = server; };

export const rooms = {
  tenant: (tenantId) => `tenant:${tenantId}`,        // every user of the tenant (presence)
  staff: (tenantId) => `tenant:${tenantId}:staff`,   // admins + agents: all ticket events
  user: (userId) => `user:${userId}`,                // one user: a customer's own ticket events
  ticket: (ticketId) => `ticket:${ticketId}`,        // people who have the ticket open (typing)
};

/** Delivers to the tenant's staff plus the customer who owns the ticket, and to nobody else. */
export function emitTicketEvent(name, ticket, data) {
  if (!io) return;
  io.to([rooms.staff(ticket.tenantId), rooms.user(ticket.createdBy)]).emit(name, data);
}

export const disconnectUser = (userId) => io?.in(rooms.user(userId)).disconnectSockets(true);
