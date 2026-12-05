import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

export const ROLES = ['admin', 'agent', 'customer'];

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, email: 1 }, { unique: true });
schema.index({ tenantId: 1, role: 1 });
schema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model('User', schema);
