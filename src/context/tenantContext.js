import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

/** Runs `fn` with every database operation scoped to one tenant. */
export function runWithTenant(tenantId, fn, extra = {}) {
  if (!tenantId) throw new Error('runWithTenant requires a tenantId');
  return storage.run({ ...extra, tenantId: String(tenantId) }, async () => await fn());
}

/** Explicit, searchable escape hatch for the few cross-tenant jobs (login lookup, outbox relay, seeding). */
export function runAsSystem(fn) {
  return storage.run({ system: true }, async () => await fn());
}

/** Express/Socket helper: enters the context and calls a synchronous continuation. */
export const enterTenant = (store, next) => storage.run(store, next);

export const getContext = () => storage.getStore();
