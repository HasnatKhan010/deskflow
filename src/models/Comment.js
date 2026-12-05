import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

const schema = new mongoose.Schema(
  {
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, ticketId: 1, createdAt: 1 });
schema.set('toJSON', { versionKey: false });

export const Comment = mongoose.model('Comment', schema);
