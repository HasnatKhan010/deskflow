import { pingMongo } from '../config/mongo.js';
import { pingRedis } from '../config/redis.js';
import { pingKafka } from '../config/kafka.js';

const probe = async (fn) => {
  try {
    await fn();
    return { status: 'up' };
  } catch (err) {
    return { status: 'down', error: err.message };
  }
};

/** MongoDB is critical (down -> 503). Redis and Kafka are optional (down -> degraded, still 200). */
export async function readiness() {
  const [mongodb, redis, kafka] = await Promise.all([probe(pingMongo), probe(pingRedis), probe(pingKafka)]);
  let status = 'ok';
  if (redis.status === 'down' || kafka.status === 'down') status = 'degraded';
  if (mongodb.status === 'down') status = 'down';
  return { status, checks: { mongodb, redis, kafka }, timestamp: new Date().toISOString() };
}
