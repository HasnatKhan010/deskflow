import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

const schema = new mongoose.Schema(
  {
    eventId: { type: String, required: true },
    ticketId: { type: String, required: true },
    event: { type: Object, required: true },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ eventId: 1 }, { unique: true });
schema.index({ publishedAt: 1, _id: 1 });
schema.index({ publishedAt: 1 }, { expireAfterSeconds: 86400 }); // published rows expire; null never expires

export const OutboxEvent = mongoose.model('OutboxEvent', schema);
