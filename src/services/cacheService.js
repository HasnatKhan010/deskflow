import { safeRedis, onRedisReady } from '../config/redis.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

const versionKey = (tenantId) => `cache:${tenantId}:version`;
const missedInvalidations = new Set();

/** Key = tenant + cache generation + resource + visibility scope + normalised query string. */
export async function buildKey(tenantId, resource, scope, query) {
  const version = await safeRedis(async (r) => (await r.get(versionKey(tenantId))) ?? '0');
  if (version === null) return null;
  const qs = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)),
  ).toString();
  return `cache:${tenantId}:v${version}:${resource}:${scope}:${qs}`;
}

export const readCache = (key) => safeRedis((r) => r.get(key));

export const writeCache = (key, value) =>
  safeRedis((r) => r.set(key, value, { expiration: { type: 'EX', value: env.cacheTtl } }));

/** Called after every write: bumps the tenant's generation and deletes its cached responses. */
export async function invalidateTenant(tenantId) {
  const ok = await safeRedis(async (r) => {
    await r.incr(versionKey(tenantId));
    for await (const keys of r.scanIterator({ MATCH: `cache:${tenantId}:v[0-9]*:*`, COUNT: 200 })) {
      if (keys.length) await r.del(keys);
    }
    return true;
  }, false);
  if (!ok) missedInvalidations.add(String(tenantId));
}

// A write that happened while Redis was unreachable is replayed as soon as Redis returns.
onRedisReady(() => {
  const tenants = [...missedInvalidations];
  missedInvalidations.clear();
  tenants.forEach((t) => invalidateTenant(t).catch((err) => logger.warn({ err: err.message }, 'invalidate failed')));
});
