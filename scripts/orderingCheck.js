// Shows that all events of one ticket land in the same partition, in order (message key = ticketId).
import { connectMongo, disconnectMongo } from '../src/config/mongo.js';
import { runAsSystem } from '../src/context/tenantContext.js';
import { AuditLog } from '../src/models/AuditLog.js';

await connectMongo();
const rows = await runAsSystem(() => AuditLog.find().sort({ 'kafka.partition': 1, 'kafka.offset': 1 }).lean());
const tickets = new Map();
for (const row of rows) tickets.set(row.ticketId, [...(tickets.get(row.ticketId) ?? []), row]);
let broken = 0;
const multi = [...tickets].filter(([, list]) => list.length > 1);
for (const [ticketId, list] of multi) {
  list.sort((a, b) => Number(a.kafka.offset) - Number(b.kafka.offset));
  const onePartition = new Set(list.map((x) => x.kafka.partition)).size === 1;
  const ordered = list.every((x, i) => i === 0 || x.occurredAt >= list[i - 1].occurredAt);
  if (!onePartition || !ordered) broken += 1;
  console.log(`ticket ${ticketId} partition ${list[0].kafka.partition}: ${list.map((x) => `${x.type}@${x.kafka.offset}`).join(' -> ')}`);
}
console.log(`\n${multi.length} tickets with several events, ${broken} ordering violations`);
await disconnectMongo();
process.exit(broken || !multi.length ? 1 : 0);
