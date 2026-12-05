import { connectMongo, disconnectMongo } from '../config/mongo.js';
import { createKafka, ensureTopics, TOPIC_EVENTS } from '../config/kafka.js';
import { logger } from '../lib/logger.js';
import { sleep } from '../lib/timeout.js';

const isEvent = (e) => Boolean(e?.eventId && e.type && e.ticketId && /^[a-f\d]{24}$/i.test(e.tenantId ?? ''));

/** Shared start-up for the two consumer processes. */
export async function runConsumer(groupId, onEvent, { onStart, onStop } = {}) {
  await connectMongo();
  const kafka = createKafka(groupId, { retries: 20, initialRetryTime: 500 });
  for (let attempt = 1; ; attempt += 1) {
    try {
      await ensureTopics(kafka);
      break;
    } catch (err) {
      if (attempt >= 30) throw err;
      await sleep(2000);
    }
  }
  await onStart?.(kafka);
  const consumer = kafka.consumer({ groupId, sessionTimeout: 30000, heartbeatInterval: 3000 });
  consumer.on(consumer.events.CRASH, ({ payload }) => {
    logger.error({ err: payload.error.message, restart: payload.restart }, 'consumer crashed');
    if (!payload.restart) process.exit(1);
  });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC_EVENTS, fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ message, partition, heartbeat }) => {
      let event = null;
      try { event = JSON.parse(message.value.toString()); } catch { /* handled below */ }
      if (!isEvent(event)) {
        logger.error({ partition, offset: message.offset }, 'skipping malformed message');
        return;
      }
      await onEvent(event, { partition, offset: message.offset, heartbeat, raw: message });
    },
  });
  logger.info({ groupId }, 'consumer running');

  const stop = async () => {
    await consumer.disconnect().catch(() => {});
    await onStop?.();
    await disconnectMongo();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
