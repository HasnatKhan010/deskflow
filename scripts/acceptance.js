// The acceptance demonstration of the assignment.
//   node scripts/acceptance.js               steps 1-5
//   node scripts/acceptance.js redis-down    step 6 (stop Redis first)
//   node scripts/acceptance.js kafka-down    API keeps working without Kafka (stop Kafka first)
//   node scripts/acceptance.js fail-notify   step 7 (start notification-service with FAIL_NOTIFY=true)
import mongoose from 'mongoose';
import { api, login, connectSocket, emit, waitFor, sleep, createReporter } from './lib.js';
import { connectMongo, disconnectMongo } from '../src/config/mongo.js';
import { createKafka, createProducer, TOPIC_EVENTS } from '../src/config/kafka.js';
import { runAsSystem } from '../src/context/tenantContext.js';
import { OutboxEvent } from '../src/models/OutboxEvent.js';
import { Notification } from '../src/models/Notification.js';

const mode = process.argv[2] ?? 'main';
const ticketBody = (title) => ({ title, description: 'Acceptance demonstration', priority: 'high' });
const eventFor = (ticketId, type) => waitFor(() => runAsSystem(() => OutboxEvent.findOne({ ticketId, 'event.type': type }).lean()));
const notification = (eventId) => runAsSystem(() => Notification.findOne({ eventId }).lean());

async function main(r) {
  const customer = await login('acme', 'customer1');
  const agent = await login('acme', 'agent1');
  const outsider = await login('globex', 'agent1');
  const admin = await login('acme', 'admin');
  const globexAdmin = await login('globex', 'admin');
  const sockets = {
    customer: await connectSocket(customer.token),
    agent: await connectSocket(agent.token),
    outsider: await connectSocket(outsider.token),
  };
  console.log('Connected sockets: Acme customer1, Acme agent1, Globex agent1');
  await sleep(300);
  const first = (s, name) => s.received.find((e) => e.event === name);

  r.section('(1) Acme customer creates a ticket');
  const sentAt = Date.now();
  const ticket = (await api('POST', '/tickets', { token: customer.token, body: ticketBody('Acceptance: VPN is down') })).body.data;
  const created = await waitFor(() => first(sockets.agent, 'ticket:created'), 1000, 10);
  r.check('Acme agent receives ticket:created within 1 second', Boolean(created), created ? `${created.at - sentAt} ms, ticket #${ticket.number}` : 'nothing');
  await sleep(1000);
  const leaked = sockets.outsider.received.filter((e) => e.event !== 'presence:agents');
  r.check('Globex agent receives nothing', leaked.length === 0, `${leaked.length} ticket events`);

  r.section('(2) Agent changes the status; one e-mail, even if the event is delivered twice');
  await api('PATCH', `/tickets/${ticket._id}/status`, { token: agent.token, body: { status: 'in_progress' } });
  const updated = await waitFor(() => first(sockets.customer, 'ticket:updated'), 2000, 10);
  r.check('customer receives ticket:updated', updated?.data.ticket.status === 'in_progress', updated ? `${updated.data.previousStatus} -> ${updated.data.ticket.status}` : 'nothing');
  const row = await eventFor(ticket._id, 'ticket.status_changed');
  console.log('event:', JSON.stringify(row.event));
  const sent = await waitFor(async () => (await notification(row.eventId))?.status === 'sent', 30000, 300);
  r.check('notification-service sent the e-mail', Boolean(sent), `eventId ${row.eventId}`);
  const producer = createProducer(createKafka('acceptance'));
  await producer.connect();
  await producer.send({ topic: TOPIC_EVENTS, messages: [{ key: row.ticketId, value: JSON.stringify(row.event) }] });
  await producer.disconnect();
  console.log('the same event (same eventId) was published a second time');
  const dup = await waitFor(async () => (await notification(row.eventId))?.duplicates >= 1, 20000, 300);
  const record = await notification(row.eventId);
  r.check('redelivery is ignored: exactly one e-mail', Boolean(dup) && record.sentCount === 1, `sentCount=${record.sentCount} duplicates=${record.duplicates}`);

  r.section('(3) Cache: MISS, HIT, then MISS again after an update');
  const get = () => api('GET', '/tickets?status=in_progress&limit=5', { token: agent.token });
  for (const [label, expected] of [['first GET', 'MISS'], ['second GET', 'HIT']]) {
    const res = await get();
    r.check(`${label}: X-Cache ${expected}`, res.status === 200 && res.headers.get('x-cache') === expected, `HTTP ${res.status} X-Cache: ${res.headers.get('x-cache')} ${res.ms} ms`);
  }
  await api('PATCH', `/tickets/${ticket._id}`, { token: agent.token, body: { priority: 'medium' } });
  const afterWrite = await get();
  r.check('GET after update: X-Cache MISS', afterWrite.headers.get('x-cache') === 'MISS', `X-Cache: ${afterWrite.headers.get('x-cache')}`);
  const s1 = await api('GET', '/stats', { token: agent.token });
  const s2 = await api('GET', '/stats', { token: agent.token });
  r.check('GET /stats is cached too', s2.headers.get('x-cache') === 'HIT', `${s1.headers.get('x-cache')} then ${s2.headers.get('x-cache')}`);

  r.section('(4) Globex admin requests an Acme ticket id');
  const stolen = await api('GET', `/tickets/${ticket._id}`, { token: globexAdmin.token });
  r.check('response is 404', stolen.status === 404, `HTTP ${stolen.status} ${JSON.stringify(stolen.body)}`);

  r.section('(5) Six login attempts within one minute');
  const email = `ratelimit-${Date.now()}@acme.test`;
  let last;
  for (let i = 1; i <= 6; i += 1) {
    last = await api('POST', '/auth/login', { body: { tenantSlug: 'acme', email, password: 'wrong-password' } });
    console.log(`attempt ${i}: HTTP ${last.status}  remaining=${last.headers.get('x-ratelimit-remaining')}  Retry-After=${last.headers.get('retry-after') ?? '-'}`);
    if (i < 6) r.check(`attempt ${i} is processed (401)`, last.status === 401);
  }
  r.check('sixth attempt -> 429 with Retry-After', last.status === 429 && Number(last.headers.get('retry-after')) > 0, `Retry-After: ${last.headers.get('retry-after')}`);
  console.log(JSON.stringify(last.body));

  r.section('Audit API (admin only, tenant scoped, paginated)');
  const entries = await waitFor(async () => {
    const res = await api('GET', `/audit?ticketId=${ticket._id}&limit=5`, { token: admin.token });
    return res.body.data.length >= 2 ? res : null;
  }, 20000, 500);
  r.check('audit-service stored the events', Boolean(entries), `GET /api/v1/audit -> ${entries?.status}`);
  console.log(JSON.stringify(entries?.body, null, 2));
  Object.values(sockets).forEach((s) => s.close());
}

async function redisDown(r) {
  r.section('(6) Redis is stopped');
  const agent = await login('acme', 'agent1');
  for (const path of ['/tickets?limit=3', '/stats', '/tickets?limit=3']) {
    const res = await api('GET', path, { token: agent.token });
    r.check(`GET ${path} -> 200 without hanging`, res.status === 200 && res.ms < 2000, `HTTP ${res.status} X-Cache: ${res.headers.get('x-cache')} ${res.ms} ms`);
  }
  const write = await api('POST', '/tickets', { token: agent.token, body: ticketBody('Created while Redis is down') });
  r.check('writes still work -> 201', write.status === 201, `${write.ms} ms`);
  const email = `nored-${Date.now()}@acme.test`;
  const codes = [];
  for (let i = 0; i < 6; i += 1) codes.push((await api('POST', '/auth/login', { body: { tenantSlug: 'acme', email, password: 'x' } })).status);
  r.check('login limit still enforced (in-memory fallback)', codes.at(-1) === 429, codes.join(' '));
  const ready = await api('GET', '/health/ready');
  r.check('/health/ready reports degraded (HTTP 200)', ready.status === 200 && ready.body.status === 'degraded', `HTTP ${ready.status}`);
  r.check('MongoDB and Kafka are still reported up', ready.body.checks.mongodb.status === 'up' && ready.body.checks.kafka.status === 'up', `mongodb=${ready.body.checks.mongodb.status} kafka=${ready.body.checks.kafka.status}`);
  console.log(JSON.stringify(ready.body, null, 2));
}

async function kafkaDown(r) {
  r.section('Kafka is stopped');
  const agent = await login('acme', 'agent1');
  const res = await api('POST', '/tickets', { token: agent.token, body: ticketBody('Created while Kafka is down') });
  r.check('API request still succeeds -> 201', res.status === 201 && res.ms < 3000, `HTTP ${res.status} ${res.ms} ms`);
  const row = await runAsSystem(() => OutboxEvent.findOne({ ticketId: res.body.data._id }).lean());
  r.check('event is waiting in the outbox', row && row.publishedAt === null, `eventId ${row?.eventId}`);
  const ready = await api('GET', '/health/ready');
  r.check('/health/ready reports degraded', ready.body.status === 'degraded', `HTTP ${ready.status}`);
  console.log(JSON.stringify(ready.body, null, 2));
}

async function kafkaBack(r) {
  r.section('Kafka is back');
  const rows = await waitFor(async () => {
    const pending = await runAsSystem(() => OutboxEvent.countDocuments({ publishedAt: null }));
    return pending === 0;
  }, 90000, 1000);
  r.check('outbox relay delivered every waiting event', Boolean(rows));
}

async function failNotify(r) {
  r.section('(7) FAIL_NOTIFY=true: retries with back-off, then dead-letter topic');
  const customer = await login('acme', 'customer1');
  const ticket = (await api('POST', '/tickets', { token: customer.token, body: ticketBody('This notification will fail') })).body.data;
  const row = await eventFor(ticket._id, 'ticket.created');
  console.log(`ticket ${ticket._id}, eventId ${row.eventId}`);
  const dead = await waitFor(async () => (await notification(row.eventId))?.status === 'dead', 90000, 500);
  const record = await notification(row.eventId);
  r.check('1 attempt + 3 retries, then moved to ticket.events.dlq', Boolean(dead) && record.attempts === 4, `status=${record?.status} attempts=${record?.attempts}`);
}

const modes = { main, 'redis-down': redisDown, 'kafka-down': kafkaDown, 'kafka-back': kafkaBack, 'fail-notify': failNotify };
const reporter = createReporter(`Acceptance demonstration (${mode})`);
await connectMongo();
try {
  await modes[mode](reporter);
} catch (err) {
  reporter.check('script completed', false, err.stack);
}
reporter.finish();
await disconnectMongo();
await mongoose.disconnect();
process.exit(process.exitCode);
