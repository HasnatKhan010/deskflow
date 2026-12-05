import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { User } from '../models/User.js';
import { runAsSystem, runWithTenant } from '../context/tenantContext.js';
import { unauthorized } from '../lib/errors.js';

const ISSUER = 'deskflow';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export const signAccessToken = (user) =>
  jwt.sign({ tid: String(user.tenantId), role: user.role, name: user.name }, env.jwtSecret, {
    algorithm: 'HS256', expiresIn: env.accessTtl, issuer: ISSUER, subject: String(user._id),
  });

/** Used by both the REST middleware and the Socket.IO handshake. */
export function verifyAccessToken(token) {
  try {
    const claims = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'], issuer: ISSUER });
    return { userId: claims.sub, tenantId: claims.tid, role: claims.role, name: claims.name, exp: claims.exp };
  } catch {
    throw unauthorized('Invalid or expired access token');
  }
}

async function createRefreshToken(user, familyId) {
  const token = randomBytes(48).toString('base64url');
  await RefreshToken.create({
    userId: user._id,
    tokenHash: sha256(token),
    familyId,
    expiresAt: new Date(Date.now() + env.refreshTtlDays * 86_400_000),
  });
  return token;
}

/** Must run inside the user's tenant context. */
export async function issueTokens(user, familyId = randomUUID()) {
  return {
    accessToken: signAccessToken(user),
    refreshToken: await createRefreshToken(user, familyId),
    tokenType: 'Bearer',
    expiresIn: env.accessTtl,
  };
}

// The refresh token is the only credential here, so the tenant is discovered from the stored hash.
const findByToken = (token) => runAsSystem(() => RefreshToken.findOne({ tokenHash: sha256(token) }).lean());

export async function rotateRefreshToken(token) {
  const found = await findByToken(token);
  if (!found) throw unauthorized('Invalid refresh token');
  return runWithTenant(found.tenantId, async () => {
    // Atomic "use once": only one caller can flip revokedAt from null.
    const used = await RefreshToken.findOneAndUpdate(
      { _id: found._id, revokedAt: null, expiresAt: { $gt: new Date() } },
      { revokedAt: new Date() },
    );
    if (!used) {
      // A revoked or expired token was presented again: assume theft and kill the whole family.
      await RefreshToken.updateMany({ familyId: found.familyId, revokedAt: null }, { revokedAt: new Date() });
      throw unauthorized('Refresh token is no longer valid');
    }
    const user = await User.findById(found.userId);
    if (!user) throw unauthorized('Account no longer exists');
    return issueTokens(user, found.familyId);
  });
}

export async function revokeRefreshToken(token) {
  const found = await findByToken(token);
  if (!found) return;
  await runWithTenant(found.tenantId, () =>
    RefreshToken.updateMany({ familyId: found.familyId, revokedAt: null }, { revokedAt: new Date() }));
}

export const revokeAllForUser = (userId) =>
  RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
