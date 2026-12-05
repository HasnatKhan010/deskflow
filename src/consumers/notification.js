process.env.SERVICE_NAME = 'notification-service';
const { runConsumer } = await import('./runner.js');
const { createNotificationHandler } = await import('./notificationHandler.js');
const { createProducer } = await import('../config/kafka.js');
const { env } = await import('../config/env.js');
const { logger } = await import('../lib/logger.js');

let producer;
if (env.failNotify) logger.warn('FAIL_NOTIFY is ON - every notification will fail');

await runConsumer('notification-service', createNotificationHandler(() => producer), {
  onStart: async (kafka) => {
    producer = createProducer(kafka);
    await producer.connect();
  },
  onStop: () => producer?.disconnect(),
});
