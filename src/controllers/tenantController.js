import * as tenants from '../services/tenantService.js';
import { notFound } from '../lib/errors.js';

export async function current(req, res) {
  res.json({ data: await tenants.getTenant(req.auth.tenantId) });
}
export async function show(req, res) {
  res.json({ data: await tenants.getTenant(req.valid.params.id) });
}
export async function update(req, res) {
  // Only your own tenant is visible; any other id behaves as if it did not exist.
  if (req.valid.params.id !== req.auth.tenantId) throw notFound('Tenant');
  res.json({ data: await tenants.updateTenant(req.valid.params.id, req.valid.body) });
}
