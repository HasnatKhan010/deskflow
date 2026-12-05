import { Notification } from '../models/Notification.js';
import { runWithTenant } from '../context/tenantContext.js';
import { TOPIC_DLQ } from '../config/kafka.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { sleep } from '../lib/timeout.js';

const MAX_RETRIES = 3;
const BACKOFF_MS = [500, 1000, 2000]; // exponential back-off

const SUBJECTS = {
  'ticket.created': (p) => `Ticket #${p.number} received: ${p.title}`,
  'ticket.status_changed': (p) => `Ticket #${p.number} is now ${p.to}`,
  'comment.added': (p) => `New comment on ticket #${p.number}`,
};

/** A log line stands in for a real e-mail provider. FAIL_NOTIFY=true simulates an outage. */
function sendEmail(event) {
  if (env.failNotify) throw new Error('SMTP server unavailable (forced by FAIL_NOTIFY)');
  const to = event.payload.customerEmail;
  const subject = SUBJECTS[event.type]?.(event.payload) ?? event.type;
  logger.info({ eventId: event.eventId, type: event.type, to, subject }, `EMAIL SENT to ${to}: ${subject}`);
}

export const createNotificationHandler = (getProducer) => (event, { heartbeat, partition, offset, raw }) =>
  runWithTenant(event.tenantId, async () => {
    const id = { eventId: event.eventId };
    // Idempotency: the unique (tenantId, eventId) row remembers what has already been sent.
    const record = await Notification.findOneAndUpdate(
      id,
      { $setOnInsert: { status: 'processing', to: event.payload.customerEmail } },
      { upsert: true, returnDocument: 'after' },
    );
    if (record.status === 'sent') {
      await Notification.updateOne(id, { $inc: { duplicates: 1 } });
      logger.info({ eventId: event.eventId, type: event.type }, 'duplicate event ignored - notification already sent');
      return;
    }

    let lastError;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      if (attempt > 0) {
        const backoffMs = BACKOFF_MS[attempt - 1];
        logger.warn({ eventId: event.eventId, retry: attempt, backoffMs }, `retry ${attempt}/${MAX_RETRIES} in ${backoffMs} ms`);
        await sleep(backoffMs);
        await heartbeat();
      }
      try {
        sendEmail(event);
        await Notification.updateOne(id, { status: 'sent', $inc: { attempts: 1, sentCount: 1 } });
        return;
      } catch (err) {
        lastError = err;
        await Notification.updateOne(id, { lastError: err.message, $inc: { attempts: 1 } });
        logger.error({ eventId: event.eventId, attempt: attempt + 1, err: err.message }, 'notification failed');
      }
    }

    // If this publish fails it throws, the offset is not committed and Kafka redelivers the event.
    await getProducer().send({
      topic: TOPIC_DLQ,
      messages: [{
        key: event.ticketId,
        value: raw.value.toString(),
        headers: {
          eventId: event.eventId,
          error: lastError.message,
          retries: String(MAX_RETRIES),
          originalPartition: String(partition),
          originalOffset: String(offset),
          failedAt: new Date().toISOString(),
        },
      }],
    });
    await Notification.updateOne(id, { status: 'dead' });
    logger.error({ eventId: event.eventId, topic: TOPIC_DLQ }, `event moved to dead-letter topic ${TOPIC_DLQ}`);
  });
