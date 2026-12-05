import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

/** One row per eventId: the idempotency ledger of the notification-service. */
const schema = new mongoose.Schema(
  {
    eventId: { type: String, required: true },
    status: { type: String, enum: ['processing', 'sent', 'dead'], required: true },
    attempts: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    duplicates: { type: Number, default: 0 },
    to: String,
    lastError: String,
  },
  { timestamps: true, collection: 'notifications' },
);
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, eventId: 1 }, { unique: true });

export const Notification = mongoose.model('Notification', schema);
