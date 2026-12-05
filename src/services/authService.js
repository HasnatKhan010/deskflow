import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { Tenant } from '../models/Tenant.js';
import { User } from '../models/User.js';
import { runAsSystem, runWithTenant } from '../context/tenantContext.js';
import { issueTokens } from './tokenService.js';
import { AppError, conflict } from '../lib/errors.js';

export const HASH_ROUNDS = 10;
export const hashPassword = (password) => bcrypt.hash(password, HASH_ROUNDS);
const DUMMY_HASH = bcrypt.hashSync('no-such-user', HASH_ROUNDS);

/** A company registers itself: creates the tenant and its first admin. */
export async function registerTenant({ companyName, slug, admin }) {
  const tenantId = new mongoose.Types.ObjectId();
  return runWithTenant(tenantId, async () => {
    let tenant;
    try {
      tenant = await Tenant.create({ _id: tenantId, name: companyName, slug });
    } catch (err) {
      if (err.code === 11000) throw conflict('SLUG_TAKEN', 'This company slug is already registered');
      throw err;
    }
    try {
      const user = await User.create({
        name: admin.name, email: admin.email, role: 'admin', passwordHash: await hashPassword(admin.password),
      });
      return { tenant, admin: user, tokens: await issueTokens(user) };
    } catch (err) {
      await Tenant.deleteOne({ _id: tenantId });
      throw err;
    }
  });
}

export async function login({ tenantSlug, email, password }) {
  // Before authentication there is no token, so the tenant is looked up by its public slug.
  const tenant = await runAsSystem(() => Tenant.findOne({ slug: tenantSlug }).lean());
  const user = tenant && (await runWithTenant(tenant._id, () => User.findOne({ email }).select('+passwordHash')));
  const valid = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid company, email or password');
  return runWithTenant(tenant._id, async () => ({ user, tokens: await issueTokens(user) }));
}
