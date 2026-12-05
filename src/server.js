import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createSocketServer } from './sockets/index.js';
import { connectMongo, disconnectMongo } from './config/mongo.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { startOutboxRelay, stopOutboxRelay } from './events/outbox.js';
import { closeKafkaProbe } from './config/kafka.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';

await connectMongo();
connectRedis(); // not awaited: Redis and Kafka are optional at start-up

const server = createServer(createApp());
const io = createSocketServer(server);
server.listen(env.port, () => logger.info({ port: env.port }, 'deskflow api listening'));
startOutboxRelay();

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 8000).unref();
  await io.close(); // clients see a transport close and reconnect on their own
  await stopOutboxRelay();
  await closeKafkaProbe();
  await disconnectRedis();
  await disconnectMongo();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandled rejection'));
