import { User } from '../models/User.js';
import { Ticket } from '../models/Ticket.js';
import { hashPassword } from './authService.js';
import { revokeAllForUser } from './tokenService.js';
import { invalidateTenant } from './cacheService.js';
import { disconnectUser } from '../sockets/emitter.js';
import { conflict, notFound } from '../lib/errors.js';

export async function listUsers({ role, page, limit }) {
  const filter = role ? { role } : {};
  const [data, total] = await Promise.all([
    User.find(filter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  return { data, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function getUser(id) {
  const user = await User.findById(id);
  if (!user) throw notFound('User');
  return user;
}

export async function createUser({ name, email, password, role }) {
  if (await User.exists({ email })) throw conflict('EMAIL_TAKEN', 'A user with this email already exists');
  return User.create({ name, email, role, passwordHash: await hashPassword(password) });
}

export async function updateUser(id, changes, actor) {
  const user = await getUser(id);
  const roleChanged = Boolean(changes.role) && changes.role !== user.role;
  if (roleChanged && String(user._id) === actor.userId) {
    throw conflict('SELF_ROLE_CHANGE', 'You cannot change your own role');
  }
  if (changes.name) user.name = changes.name;
  if (changes.role) user.role = changes.role;
  if (changes.password) user.passwordHash = await hashPassword(changes.password);
  await user.save();
  if (roleChanged || changes.password) {
    // Old privileges must not survive: end refresh sessions and live sockets.
    await revokeAllForUser(user._id);
    disconnectUser(user._id);
    if (user.role === 'customer') await Ticket.updateMany({ assignee: user._id }, { assignee: null });
  }
  await invalidateTenant(actor.tenantId);
  return user;
}

export async function deleteUser(id, actor) {
  if (id === actor.userId) throw conflict('SELF_DELETE', 'You cannot delete your own account');
  const user = await User.findByIdAndDelete(id);
  if (!user) throw notFound('User');
  await revokeAllForUser(user._id);
  await Ticket.updateMany({ assignee: user._id }, { assignee: null });
  disconnectUser(user._id);
  await invalidateTenant(actor.tenantId);
}
