import mongoose from 'mongoose';
import { Ticket, NEXT_STATUS, STATUSES } from '../models/Ticket.js';
import { Comment } from '../models/Comment.js';
import { Counter } from '../models/Counter.js';
import { User } from '../models/User.js';
import { invalidateTenant } from './cacheService.js';
import { publishEvent } from '../events/outbox.js';
import { emitTicketEvent } from '../sockets/emitter.js';
import { AppError, conflict, forbidden, notFound } from '../lib/errors.js';

export const isStaff = (actor) => actor.role === 'admin' || actor.role === 'agent';

/** Ownership rule: customers only ever see tickets they created. */
export const visibilityFilter = (actor) => (isStaff(actor) ? {} : { createdBy: actor.userId });

/** 404 (not 403) for tickets the caller may not see, so ids of other people are not confirmed. */
export async function getTicket(id, actor) {
  const ticket = await Ticket.findOne({ _id: id, ...visibilityFilter(actor) });
  if (!ticket) throw notFound('Ticket');
  return ticket;
}

export async function listTickets({ status, priority, assignee, page, limit }, actor) {
  const filter = { ...visibilityFilter(actor) };
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (assignee) filter.assignee = assignee === 'unassigned' ? null : assignee;
  const [data, total] = await Promise.all([
    Ticket.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    Ticket.countDocuments(filter),
  ]);
  return { data, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function getStats(actor) {
  // aggregate() does not cast strings to ObjectId, so the ownership filter is cast explicitly.
  const match = isStaff(actor) ? {} : { createdBy: new mongoose.Types.ObjectId(actor.userId) };
  const rows = await Ticket.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  rows.forEach((r) => { byStatus[r._id] = r.count; });
  return { byStatus, total: rows.reduce((sum, r) => sum + r.count, 0) };
}

async function assertAssignable(userId) {
  if (!userId) return;
  const user = await User.findById(userId).lean(); // tenant-scoped: foreign users are "not found"
  if (!user || user.role === 'customer') {
    throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must be an agent or admin of your company');
  }
}

async function eventPayload(ticket, extra = {}) {
  const customer = await User.findById(ticket.createdBy).lean();
  return {
    number: ticket.number, title: ticket.title, status: ticket.status, priority: ticket.priority,
    customerId: String(ticket.createdBy), customerEmail: customer?.email ?? null, ...extra,
  };
}

async function nextNumber() {
  const counter = await Counter.findOneAndUpdate(
    { name: 'ticket' }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' },
  );
  return counter.value;
}

export async function createTicket(input, actor) {
  if (!isStaff(actor) && input.assignee) throw forbidden('Customers cannot assign tickets');
  await assertAssignable(input.assignee);
  const ticket = await Ticket.create({ ...input, number: await nextNumber(), createdBy: actor.userId });
  await invalidateTenant(actor.tenantId);
  emitTicketEvent('ticket:created', ticket, { ticket: ticket.toJSON() });
  await publishEvent('ticket.created', ticket._id, await eventPayload(ticket), actor.tenantId);
  return ticket;
}

export async function updateTicket(id, changes, actor) {
  const current = await getTicket(id, actor);
  const filter = { _id: current._id };
  if (!isStaff(actor)) {
    if (changes.priority !== undefined || changes.assignee !== undefined) {
      throw forbidden('Customers may only edit the title and description');
    }
    if (current.status !== 'open') throw conflict('TICKET_LOCKED', 'Customers can only edit open tickets');
    filter.status = 'open';
  }
  await assertAssignable(changes.assignee);
  const ticket = await Ticket.findOneAndUpdate(filter, changes, { returnDocument: 'after', runValidators: true });
  if (!ticket) throw conflict('TICKET_CHANGED', 'The ticket was changed by someone else');
  await invalidateTenant(actor.tenantId);
  emitTicketEvent('ticket:updated', ticket, { ticket: ticket.toJSON() });
  return ticket;
}

export async function changeStatus(id, status, actor) {
  const current = await getTicket(id, actor);
  const allowed = NEXT_STATUS[current.status];
  if (status !== allowed) {
    throw conflict('INVALID_STATUS_TRANSITION', `Cannot change status from "${current.status}" to "${status}"`, {
      from: current.status, to: status, allowed: allowed ? [allowed] : [],
    });
  }
  // The old status is part of the filter, so two concurrent requests cannot both succeed.
  const ticket = await Ticket.findOneAndUpdate(
    { _id: current._id, status: current.status }, { status }, { returnDocument: 'after' },
  );
  if (!ticket) throw conflict('INVALID_STATUS_TRANSITION', 'The ticket status was changed by someone else');
  await invalidateTenant(actor.tenantId);
  emitTicketEvent('ticket:updated', ticket, { ticket: ticket.toJSON(), previousStatus: current.status });
  await publishEvent('ticket.status_changed', ticket._id,
    await eventPayload(ticket, { from: current.status, to: status, changedBy: actor.userId }), actor.tenantId);
  return ticket;
}

export async function deleteTicket(id, actor) {
  const ticket = await Ticket.findByIdAndDelete(id);
  if (!ticket) throw notFound('Ticket');
  await Comment.deleteMany({ ticketId: ticket._id });
  await invalidateTenant(actor.tenantId);
  emitTicketEvent('ticket:updated', ticket, { ticket: ticket.toJSON(), deleted: true });
}

export async function listComments(ticketId, { page, limit }, actor) {
  const ticket = await getTicket(ticketId, actor);
  const filter = { ticketId: ticket._id };
  const [data, total] = await Promise.all([
    Comment.find(filter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
    Comment.countDocuments(filter),
  ]);
  return { data, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function addComment(ticketId, { body }, actor) {
  const ticket = await getTicket(ticketId, actor);
  const comment = await Comment.create({ ticketId: ticket._id, authorId: actor.userId, body });
  await invalidateTenant(actor.tenantId);
  emitTicketEvent('comment:added', ticket, { ticketId: String(ticket._id), comment: comment.toJSON() });
  await publishEvent('comment.added', ticket._id,
    await eventPayload(ticket, { commentId: String(comment._id), authorId: actor.userId }), actor.tenantId);
  return comment;
}

/** A comment is visible only if its ticket is visible to the caller. */
export async function getComment(id, actor) {
  const comment = await Comment.findById(id);
  if (!comment) throw notFound('Comment');
  await getTicket(comment.ticketId, actor).catch(() => { throw notFound('Comment'); });
  return comment;
}

async function editableComment(id, actor) {
  const comment = await getComment(id, actor);
  if (actor.role !== 'admin' && String(comment.authorId) !== actor.userId) {
    throw forbidden('Only the author or an admin can change this comment');
  }
  return comment;
}

export async function updateComment(id, { body }, actor) {
  const comment = await editableComment(id, actor);
  comment.body = body;
  await comment.save();
  await invalidateTenant(actor.tenantId);
  return comment;
}

export async function deleteComment(id, actor) {
  const comment = await editableComment(id, actor);
  await comment.deleteOne();
  await invalidateTenant(actor.tenantId);
}
