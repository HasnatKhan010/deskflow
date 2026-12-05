// Proves tenant isolation: users of tenant B (Globex) cannot read, update or delete data of tenant A (Acme).
import { api, login, connectSocket, emit, createReporter } from './lib.js';

const r = createReporter('tenantTest.js - tenant isolation (attacker: Globex, victim: Acme)');

const acmeAdmin = await login('acme', 'admin');
const globexAdmin = await login('globex', 'admin');
const globexAgent = await login('globex', 'agent1');

// Victim data
const ticket = (await api('GET', '/tickets?limit=1', { token: acmeAdmin.token })).body.data[0];
const comment = (await api('POST', `/tickets/${ticket._id}/comments`, { token: acmeAdmin.token, body: { body: 'Acme internal note' } })).body.data;
const victimUser = (await api('GET', '/users?role=agent', { token: acmeAdmin.token })).body.data[0];
const tenantA = (await api('GET', '/tenants/me', { token: acmeAdmin.token })).body.data;
const before = (await api('GET', `/tickets/${ticket._id}`, { token: acmeAdmin.token })).body.data;
console.log(`Acme tenant  ${tenantA._id}\nAcme ticket  ${ticket._id}\nAcme comment ${comment._id}\nAcme user    ${victimUser._id}`);

const attacks = [
  ['read ticket', 'GET', `/tickets/${ticket._id}`],
  ['update ticket', 'PATCH', `/tickets/${ticket._id}`, { title: 'hacked by Globex' }],
  ['update ticket status', 'PATCH', `/tickets/${ticket._id}/status`, { status: 'in_progress' }],
  ['delete ticket', 'DELETE', `/tickets/${ticket._id}`],
  ['read ticket comments', 'GET', `/tickets/${ticket._id}/comments`],
  ['add comment to ticket', 'POST', `/tickets/${ticket._id}/comments`, { body: 'spam' }],
  ['read comment', 'GET', `/comments/${comment._id}`],
  ['update comment', 'PATCH', `/comments/${comment._id}`, { body: 'hacked' }],
  ['delete comment', 'DELETE', `/comments/${comment._id}`],
  ['read user', 'GET', `/users/${victimUser._id}`],
  ['update user', 'PATCH', `/users/${victimUser._id}`, { name: 'hacked' }],
  ['delete user', 'DELETE', `/users/${victimUser._id}`],
  ['read tenant', 'GET', `/tenants/${tenantA._id}`],
  ['update tenant', 'PATCH', `/tenants/${tenantA._id}`, { name: 'hacked' }],
];

r.section('Globex ADMIN attacks Acme resources by id (expected: 404)');
for (const [label, method, path, body] of attacks) {
  const res = await api(method, path, { token: globexAdmin.token, body });
  r.check(`${label.padEnd(22)} ${method.padEnd(6)} -> 404`, res.status === 404, `got ${res.status} ${res.body?.error?.code ?? ''}`);
}

r.section('Globex AGENT attacks Acme tickets (expected: 404)');
for (const [label, method, path, body] of attacks.filter(([, m, p]) => p.startsWith('/tickets') && m !== 'DELETE')) {
  const res = await api(method, path, { token: globexAgent.token, body });
  r.check(`${label.padEnd(22)} ${method.padEnd(6)} -> 404`, res.status === 404, `got ${res.status}`);
}

r.section('Lists, filters and injected tenantId');
const list = (await api('GET', '/tickets?limit=100', { token: globexAdmin.token })).body.data;
r.check('Globex ticket list contains no Acme ticket', list.length > 0 && list.every((t) => t.tenantId !== tenantA._id), `${list.length} tickets`);
const userList = (await api('GET', '/users?limit=100', { token: globexAdmin.token })).body.data;
r.check('Globex user list contains no Acme user', userList.length > 0 && userList.every((u) => u.tenantId !== tenantA._id), `${userList.length} users`);
const audit = (await api('GET', '/audit?limit=100', { token: globexAdmin.token })).body.data;
r.check('Globex audit log contains no Acme entry', audit.every((a) => a.tenantId !== tenantA._id), `${audit.length} entries`);
const byAssignee = (await api('GET', `/tickets?assignee=${victimUser._id}`, { token: globexAdmin.token })).body.data;
r.check('filtering by an Acme assignee returns nothing', byAssignee.length === 0);
const injectedBody = await api('POST', '/tickets', { token: globexAdmin.token, body: { title: 'inject', description: 'x', tenantId: tenantA._id } });
r.check('tenantId in a request body is rejected', injectedBody.status === 400, `got ${injectedBody.status}`);
const injectedQuery = await api('GET', `/tickets?tenantId=${tenantA._id}`, { token: globexAdmin.token });
r.check('tenantId in a query string is rejected', injectedQuery.status === 400, `got ${injectedQuery.status}`);
const own = (await api('GET', '/tickets?limit=1', { token: globexAdmin.token })).body.data[0];
const foreignAssignee = await api('PATCH', `/tickets/${own._id}`, { token: globexAdmin.token, body: { assignee: victimUser._id } });
r.check('cannot assign an Acme user to a Globex ticket', foreignAssignee.status === 400, `got ${foreignAssignee.status}`);

r.section('Socket.IO');
const socket = await connectSocket(globexAgent.token);
const opened = await emit(socket, 'ticket:open', { ticketId: ticket._id });
r.check('Globex socket cannot open an Acme ticket room', opened.ok === false && opened.error.code === 'NOT_FOUND', opened.error?.code);
const synced = await emit(socket, 'sync', { openTickets: [ticket._id] });
r.check('Globex snapshot never contains Acme data', synced.snapshot.open.length === 0 && synced.snapshot.tickets.every((t) => t.tenantId !== tenantA._id));
socket.close();

r.section('Acme data is untouched');
const after = (await api('GET', `/tickets/${ticket._id}`, { token: acmeAdmin.token })).body.data;
r.check('Acme ticket title and status unchanged', after.title === before.title && after.status === before.status);
const commentAfter = await api('GET', `/comments/${comment._id}`, { token: acmeAdmin.token });
r.check('Acme comment unchanged', commentAfter.body.data.body === 'Acme internal note');
const userAfter = await api('GET', `/users/${victimUser._id}`, { token: acmeAdmin.token });
r.check('Acme user unchanged', userAfter.body.data.name === victimUser.name);
await api('DELETE', `/comments/${comment._id}`, { token: acmeAdmin.token });
r.finish();
