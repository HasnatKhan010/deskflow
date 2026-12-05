import { Kafka, logLevel, Partitioners } from 'kafkajs';
import { env } from './env.js';
import { logger } from '../lib/logger.js';
import { withTimeout } from '../lib/timeout.js';

export const TOPIC_EVENTS = 'ticket.events';
export const TOPIC_DLQ = 'ticket.events.dlq';

export const createKafka = (clientId, retry = { retries: 8, initialRetryTime: 300 }) =>
  new Kafka({ clientId, brokers: env.kafkaBrokers, logLevel: logLevel.NOTHING, connectionTimeout: 1500, requestTimeout: 5000, retry });

export const createProducer = (kafka) =>
  kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner, allowAutoTopicCreation: false });

export async function ensureTopics(kafka) {
  const admin = kafka.admin();
  await admin.connect();
  try {
    const existing = await admin.listTopics();
    const wanted = [
      { topic: TOPIC_EVENTS, numPartitions: 3 },
      { topic: TOPIC_DLQ, numPartitions: 1 },
    ].filter((t) => !existing.includes(t.topic));
    if (wanted.length) {
      await admin.createTopics({ waitForLeaders: true, topics: wanted });
      logger.info({ topics: wanted.map((t) => t.topic) }, 'kafka topics created');
    }
  } finally {
    await admin.disconnect();
  }
}

/** Readiness probe with a short deadline. A fresh admin client avoids reusing a broken connection. */
export async function pingKafka() {
  const admin = createKafka('deskflow-health', { retries: 0 }).admin();
  try {
    await withTimeout(
      (async () => {
        await admin.connect();
        await admin.fetchTopicMetadata({ topics: [TOPIC_EVENTS] });
      })(),
      2000,
      'kafka ping',
    );
  } finally {
    admin.disconnect().catch(() => {});
  }
}
