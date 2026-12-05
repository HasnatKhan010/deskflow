import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true }, // only the SHA-256 hash is stored
    familyId: { type: String, required: true }, // all rotations of one login share a family
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ tokenHash: 1 }, { unique: true });
schema.index({ tenantId: 1, familyId: 1 });
schema.index({ tenantId: 1, userId: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', schema);
