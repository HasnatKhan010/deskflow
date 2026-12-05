import mongoose from 'mongoose';
import { getContext } from '../../context/tenantContext.js';

const QUERY_OPS = ['countDocuments', 'deleteMany', 'deleteOne', 'distinct', 'find', 'findOne',
  'findOneAndDelete', 'findOneAndUpdate', 'updateMany', 'updateOne'];
// Operations that cannot be filtered safely are rejected inside a tenant context.
const BLOCKED_OPS = ['estimatedDocumentCount', 'replaceOne', 'findOneAndReplace'];

/** Returns null for an explicit system context; throws when there is no context at all (fail closed). */
function activeTenant(model) {
  const ctx = getContext();
  if (ctx?.system) return null;
  if (!ctx?.tenantId) throw new Error(`TenantContextMissing: refusing to access "${model}" without a tenant`);
  return new mongoose.Types.ObjectId(ctx.tenantId);
}

/**
 * The ONE central place where multi-tenancy is enforced. Every model uses this plugin, so a developer
 * cannot forget the tenant filter: it is added automatically, and it overrides anything passed in.
 */
export function tenantPlugin(schema) {
  schema.add({ tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, immutable: true } });

  schema.pre(QUERY_OPS, { query: true, document: false }, function scopeQuery() {
    const tenantId = activeTenant(this.model.modelName);
    if (!tenantId) return;
    this.setQuery({ ...this.getQuery(), tenantId });
    const update = this.getUpdate?.();
    if (update) {
      delete update.tenantId;
      for (const op of ['$set', '$setOnInsert', '$unset', '$rename', '$inc']) delete update[op]?.tenantId;
    }
  });

  schema.pre(BLOCKED_OPS, { query: true, document: false }, function blockQuery() {
    if (activeTenant(this.model.modelName)) throw new Error('Operation is not allowed inside a tenant context');
  });

  schema.pre('aggregate', function scopeAggregate() {
    const tenantId = activeTenant(this.model()?.modelName ?? 'aggregate');
    if (tenantId) this.pipeline().unshift({ $match: { tenantId } });
  });

  schema.pre('bulkWrite', function blockBulk() {
    if (activeTenant('bulkWrite')) throw new Error('bulkWrite is not allowed inside a tenant context');
  });

  // Runs for create(), save() and insertMany().
  schema.pre('validate', function stampTenant() {
    const tenantId = activeTenant(this.constructor.modelName);
    if (!tenantId) return;
    if (this.isNew && !this.tenantId) this.tenantId = tenantId;
    if (String(this.tenantId) !== String(tenantId)) throw new Error('Cross-tenant write rejected');
  });
}
