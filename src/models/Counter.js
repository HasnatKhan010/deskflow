import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenantPlugin.js';

const schema = new mongoose.Schema({ name: { type: String, required: true }, value: { type: Number, default: 0 } });
schema.plugin(tenantPlugin);
schema.index({ tenantId: 1, name: 1 }, { unique: true });

export const Counter = mongoose.model('Counter', schema);
