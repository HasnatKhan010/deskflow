/** Online agents per tenant. Connections are counted so two browser tabs count as one agent. */
const tenants = new Map();

export function add({ tenantId, userId, name }) {
  const agents = tenants.get(tenantId) ?? new Map();
  const entry = agents.get(userId) ?? { name, connections: 0 };
  entry.connections += 1;
  agents.set(userId, entry);
  tenants.set(tenantId, agents);
}

export function remove({ tenantId, userId }) {
  const agents = tenants.get(tenantId);
  const entry = agents?.get(userId);
  if (!entry) return;
  entry.connections -= 1;
  if (entry.connections <= 0) agents.delete(userId);
  if (agents.size === 0) tenants.delete(tenantId);
}

export const list = (tenantId) =>
  [...(tenants.get(tenantId) ?? [])].map(([userId, { name }]) => ({ userId, name }));
