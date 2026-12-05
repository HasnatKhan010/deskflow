process.env.SERVICE_NAME = 'audit-service';
const { runConsumer } = await import('./runner.js');
const { AuditLog } = await import('../models/AuditLog.js');
const { runWithTenant } = await import('../context/tenantContext.js');
const { logger } = await import('../lib/logger.js');

await runConsumer('audit-service', (event, { partition, offset }) =>
  runWithTenant(event.tenantId, async () => {
    // Upsert on eventId: a redelivered event never creates a second audit row.
    const result = await AuditLog.updateOne(
      { eventId: event.eventId },
      {
        $setOnInsert: {
          type: event.type, ticketId: event.ticketId, occurredAt: new Date(event.occurredAt),
          payload: event.payload, kafka: { partition, offset },
        },
      },
      { upsert: true },
    );
    logger.info({ eventId: event.eventId, type: event.type, key: event.ticketId, partition, offset },
      result.upsertedCount ? 'audit entry stored' : 'audit entry already stored');
  }));
