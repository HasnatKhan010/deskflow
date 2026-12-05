import { buildKey, readCache, writeCache } from '../services/cacheService.js';

/**
 * Cache-aside for GET handlers. Staff of a tenant share entries; each customer has a private scope,
 * because customers see only their own tickets. `load` produces the response body on a miss.
 */
export const cached = (resource, load) => async (req, res) => {
  const scope = req.auth.role === 'customer' ? `customer-${req.auth.userId}` : 'staff';
  const key = await buildKey(req.auth.tenantId, resource, scope, req.valid?.query ?? {});
  const hit = key && (await readCache(key));
  if (hit) return res.set('X-Cache', 'HIT').type('application/json').send(hit);
  const body = JSON.stringify(await load(req));
  if (key) await writeCache(key, body);
  return res.set('X-Cache', 'MISS').type('application/json').send(body);
};
