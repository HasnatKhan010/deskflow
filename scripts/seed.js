// Seeds two tenants (Acme, Globex): 1 admin, 2 agents, 2 customers and 5 tickets each.
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectMongo, disconnectMongo } from '../src/config/mongo.js';
import { runAsSystem, runWithTenant } from '../src/context/tenantContext.js';
import { Tenant } from '../src/models/Tenant.js';
import { User } from '../src/models/User.js';
import { Ticket } from '../src/models/Ticket.js';
import { Comment } from '../src/models/Comment.js';
import { Counter } from '../src/models/Counter.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { OutboxEvent } from '../src/models/OutboxEvent.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Notification } from '../src/models/Notification.js';

const MODELS = [Tenant, User, Ticket, Comment, Counter, RefreshToken, OutboxEvent, AuditLog, Notification];
const COMPANIES = [{ name: 'Acme', slug: 'acme' }, { name: 'Globex', slug: 'globex' }];
const PEOPLE = [
  ['admin', 'admin', 'Admin'],
  ['agent1', 'agent', 'Agent One'],
  ['agent2', 'agent', 'Agent Two'],
  ['customer1', 'customer', 'Customer One'],
  ['customer2', 'customer', 'Customer Two'],
];
// title, priority, status, customer key, assignee key
const TICKETS = [
  ['Cannot log in to the portal', 'high', 'open', 'customer1', null],
  ['Invoice shows the wrong amount', 'medium', 'in_progress', 'customer1', 'agent1'],
  ['Feature request: dark mode', 'low', 'open', 'customer2', null],
  ['Password reset e-mail never arrives', 'high', 'resolved', 'customer2', 'agent2'],
  ['Export to CSV is slow', 'medium', 'closed', 'customer1', 'agent1'],
];

await connectMongo();
await runAsSystem(async () => {
  for (const model of MODELS) {
    await model.deleteMany({});
    await model.syncIndexes();
  }
});

const passwordHash = await bcrypt.hash(env.seedPassword, 10);
for (const { name, slug } of COMPANIES) {
  const tenantId = new mongoose.Types.ObjectId();
  await runWithTenant(tenantId, async () => {
    await Tenant.create({ _id: tenantId, name, slug });
    const users = {};
    for (const [key, role, label] of PEOPLE) {
      users[key] = await User.create({ name: `${name} ${label}`, email: `${key}@${slug}.test`, role, passwordHash });
    }
    let number = 0;
    for (const [title, priority, status, customer, assignee] of TICKETS) {
      number += 1;
      await Ticket.create({
        number, title: `${name}: ${title}`, description: `${title} (seed data for ${name})`, priority, status,
        createdBy: users[customer]._id, assignee: assignee ? users[assignee]._id : null,
      });
    }
    await Counter.create({ name: 'ticket', value: number });
    console.log(`Seeded ${name} (slug "${slug}"): ${PEOPLE.length} users, ${number} tickets`);
    for (const [key, role] of PEOPLE) console.log(`   ${role.padEnd(8)} ${key}@${slug}.test`);
  });
}
console.log('Password for every seeded user: the value of SEED_PASSWORD in .env');
await disconnectMongo();
