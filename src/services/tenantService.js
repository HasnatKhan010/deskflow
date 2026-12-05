import { Tenant } from '../models/Tenant.js';
import { notFound } from '../lib/errors.js';

export async function getTenant(id) {
  const tenant = await Tenant.findById(id); // the plugin makes any other tenant's id invisible
  if (!tenant) throw notFound('Tenant');
  return tenant;
}

export async function updateTenant(id, changes) {
  const tenant = await Tenant.findByIdAndUpdate(id, changes, { returnDocument: 'after', runValidators: true });
  if (!tenant) throw notFound('Tenant');
  return tenant;
}
