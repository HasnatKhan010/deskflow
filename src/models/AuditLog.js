import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

const schema = new mongoose.Schema(
  {
    eventId: { type: String, required: true },
    type: { type: String, required: true },
    ticketId: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    payload: { type: Object, default: {} },
    kafka: { partition: Number, offset: String },
  },
  { timestamps: true, collection: 'auditLogs' },
);
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, eventId: 1 }, { unique: true });
schema.index({ tenantId: 1, occurredAt: -1 });
schema.index({ tenantId: 1, ticketId: 1, occurredAt: 1 });
schema.set('toJSON', { versionKey: false });

export const AuditLog = mongoose.model('AuditLog', schema);
