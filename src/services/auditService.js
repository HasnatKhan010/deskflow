import { AuditLog } from '../models/AuditLog.js';

export async function listAudit({ type, ticketId, page, limit }) {
  const filter = {};
  if (type) filter.type = type;
  if (ticketId) filter.ticketId = ticketId;
  const [data, total] = await Promise.all([
    AuditLog.find(filter).sort({ occurredAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    AuditLog.countDocuments(filter),
  ]);
  return { data, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}
