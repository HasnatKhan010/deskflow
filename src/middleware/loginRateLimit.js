import { safeRedis } from '../config/redis.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

// INCR and EXPIRE run atomically in Lua, otherwise a crash between them could block a user forever.
const SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return { n, redis.call('TTL', KEYS[1]) }`;

const memory = new Map(); // used only while Redis is down, so brute-force protection never disappears

function countInMemory(key) {
  const now = Date.now();
  if (memory.size > 10000) for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) entry = { count: 0, resetAt: now + env.loginWindow * 1000 };
  entry.count += 1;
  memory.set(key, entry);
  return [entry.count, Math.ceil((entry.resetAt - now) / 1000)];
}

/** At most LOGIN_MAX_ATTEMPTS per window for each IP + e-mail pair. */
export async function loginRateLimit(req, res, next) {
  const key = `ratelimit:login:${req.ip}:${req.valid.body.email}`;
  const [count, ttl] =
    (await safeRedis((r) => r.eval(SCRIPT, { keys: [key], arguments: [String(env.loginWindow)] }))) ?? countInMemory(key);
  res.set('X-RateLimit-Limit', String(env.loginMaxAttempts));
  res.set('X-RateLimit-Remaining', String(Math.max(env.loginMaxAttempts - count, 0)));
  if (count > env.loginMaxAttempts) {
    const retryAfter = Math.max(ttl, 1);
    res.set('Retry-After', String(retryAfter));
    throw new AppError(429, 'TOO_MANY_REQUESTS', `Too many login attempts. Try again in ${retryAfter} seconds`);
  }
  next();
}
