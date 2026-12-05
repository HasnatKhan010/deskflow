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

let probe = null;

/**
 * Readiness probe with a short deadline. The admin connection is kept open between probes, so a healthy
 * broker does not need a new DNS lookup each time; after any failure it is thrown away.
 */
export async function pingKafka() {
  const current = probe;
  const admin = current ?? createKafka('deskflow-health', { retries: 0 }).admin();
  try {
    await withTimeout(
      (async () => {
        if (!current) await admin.connect();
        await admin.describeCluster();
      })(),
      2500,
      'kafka ping',
    );
    if (probe && probe !== admin) admin.disconnect().catch(() => {});
    else probe = admin;
  } catch (err) {
    if (probe === admin) probe = null;
    admin.disconnect().catch(() => {});
    throw err;
  }
}

export async function closeKafkaProbe() {
  const old = probe;
  probe = null;
  await old?.disconnect().catch(() => {});
}
