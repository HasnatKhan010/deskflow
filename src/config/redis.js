import { createClient } from 'redis';
import { env } from './env.js';
import { logger } from '../lib/logger.js';
import { withTimeout } from '../lib/timeout.js';

const COMMAND_TIMEOUT_MS = 300;

export const redis = createClient({
  url: env.redisUrl,
  disableOfflineQueue: true, // fail immediately instead of queueing while Redis is down
  socket: { connectTimeout: 500, reconnectStrategy: (retries) => Math.min(retries * 500, 3000) },
});

let reportedDown = false;
redis.on('error', (err) => {
  if (!reportedDown) logger.warn({ err: err.message }, 'redis unavailable - cache bypassed');
  reportedDown = true;
});

const readyListeners = [];
export const onRedisReady = (fn) => readyListeners.push(fn);
redis.on('ready', () => {
  reportedDown = false;
  logger.info('redis ready');
  readyListeners.forEach((fn) => fn());
});

/** Starts connecting in the background: the API must be able to boot without Redis. */
export function connectRedis() {
  redis.connect().catch((err) => logger.warn({ err: err.message }, 'redis connect failed'));
}

/** Runs a Redis command and returns `fallback` if Redis is down or slow. Never throws, never hangs. */
export async function safeRedis(command, fallback = null) {
  if (!redis.isReady) return fallback;
  try {
    return await withTimeout(command(redis), COMMAND_TIMEOUT_MS, 'redis');
  } catch (err) {
    logger.warn({ err: err.message }, 'redis command failed');
    return fallback;
  }
}

export async function pingRedis() {
  if (!redis.isReady) throw new Error('not connected');
  await withTimeout(redis.ping(), COMMAND_TIMEOUT_MS, 'redis ping');
}

export async function disconnectRedis() {
  if (redis.isOpen) redis.destroy();
}
