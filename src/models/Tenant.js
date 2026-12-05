import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

// A tenant document carries tenantId === its own _id, so the same isolation rule protects it.
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
schema.index({ slug: 1 }, { unique: true });
schema.index({ tenantId: 1 }, { unique: true });

export const Tenant = mongoose.model('Tenant', schema);
