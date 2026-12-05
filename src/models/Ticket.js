import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

export const PRIORITIES = ['low', 'medium', 'high'];
export const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
export const NEXT_STATUS = { open: 'in_progress', in_progress: 'resolved', resolved: 'closed', closed: null };

const schema = new mongoose.Schema(
  {
    number: { type: Number, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    status: { type: String, enum: STATUSES, default: 'open' },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, number: 1 }, { unique: true }); // unique ticket number per tenant
schema.index({ tenantId: 1, status: 1, createdAt: -1 });
schema.index({ tenantId: 1, priority: 1, createdAt: -1 });
schema.index({ tenantId: 1, assignee: 1, createdAt: -1 });
schema.index({ tenantId: 1, createdBy: 1, createdAt: -1 });
schema.set('toJSON', { versionKey: false });

export const Ticket = mongoose.model('Ticket', schema);
