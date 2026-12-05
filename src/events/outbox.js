import { randomUUID } from 'node:crypto';
import { OutboxEvent } from '../models/OutboxEvent.js';
import { createKafka, createProducer, ensureTopics, TOPIC_EVENTS } from '../config/kafka.js';
import { runAsSystem } from '../context/tenantContext.js';
import { logger } from '../lib/logger.js';
import { withTimeout } from '../lib/timeout.js';

const RELAY_INTERVAL_MS = 2000;
let producer = null;
let timer = null;
let draining = false;
let again = false;
let reportedDown = false;
let connecting = null;

/** One shared connection attempt, however many callers ask for the producer at once. */
function getProducer() {
  if (producer) return Promise.resolve(producer);
  connecting ??= connectProducer().finally(() => { connecting = null; });
  return connecting;
}

async function connectProducer() {
  const kafka = createKafka('deskflow-api', { retries: 1, initialRetryTime: 200 });
  await ensureTopics(kafka);
  const created = createProducer(kafka);
  await created.connect();
  producer = created;
  return producer;
}

async function dropProducer() {
  const old = producer;
  producer = null;
  await old?.disconnect().catch(() => {});
}

/** Publishes pending events strictly in insertion order; stops at the first failure to keep that order. */
async function drain() {
  if (draining) {
    again = true;
    return;
  }
  draining = true;
  try {
    do {
      again = false;
      await runAsSystem(async () => {
        const pending = await OutboxEvent.find({ publishedAt: null }).sort({ _id: 1 }).limit(100).lean();
        for (const row of pending) {
          const client = await withTimeout(getProducer(), 6000, 'kafka connect');
          await withTimeout(
            client.send({
              topic: TOPIC_EVENTS,
              messages: [{ key: row.ticketId, value: JSON.stringify(row.event), headers: { eventId: row.eventId } }],
            }),
            6000,
            'kafka send',
          );
          await OutboxEvent.updateOne({ _id: row._id }, { publishedAt: new Date() });
          logger.info({ eventId: row.eventId, type: row.event.type, key: row.ticketId }, 'event published');
        }
        if (pending.length === 100) again = true;
        if (pending.length) reportedDown = false;
      });
    } while (again);
  } catch (err) {
    if (!reportedDown) logger.warn({ err: err.message }, 'kafka unavailable - events stay in the outbox');
    reportedDown = true;
    await dropProducer();
  } finally {
    draining = false;
  }
}

/**
 * Called after a successful write. The event is first stored in MongoDB (outbox) and Kafka is contacted
 * in the background, so the HTTP request succeeds even when Kafka is down and the event is not lost.
 */
export async function publishEvent(type, ticketId, payload, tenantId) {
  const event = {
    eventId: randomUUID(),
    type,
    tenantId: String(tenantId),
    ticketId: String(ticketId),
    occurredAt: new Date().toISOString(),
    payload,
  };
  try {
    await OutboxEvent.create({ eventId: event.eventId, ticketId: event.ticketId, event });
    setImmediate(drain);
  } catch (err) {
    logger.error({ err: err.message, type }, 'could not store event');
  }
  return event;
}

export function startOutboxRelay() {
  // Create the topics (3 partitions) at boot; if Kafka is down this is retried with the first event.
  getProducer().catch((err) => logger.warn({ err: err.message }, 'kafka not available at start-up'));
  timer = setInterval(drain, RELAY_INTERVAL_MS);
  setImmediate(drain);
}

export async function stopOutboxRelay() {
  clearInterval(timer);
  await dropProducer();
}
