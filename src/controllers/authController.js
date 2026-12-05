import * as auth from '../services/authService.js';
import * as tokens from '../services/tokenService.js';
import { getUser } from '../services/userService.js';

export async function register(req, res) {
  const result = await auth.registerTenant(req.valid.body);
  res.status(201).location(`/api/v1/tenants/${result.tenant._id}`).json({ data: result });
}
export async function login(req, res) {
  res.json({ data: await auth.login(req.valid.body) });
}
export async function refresh(req, res) {
  res.json({ data: await tokens.rotateRefreshToken(req.valid.body.refreshToken) });
}
export async function logout(req, res) {
  await tokens.revokeRefreshToken(req.valid.body.refreshToken);
  res.status(204).end();
}
export async function me(req, res) {
  res.json({ data: await getUser(req.auth.userId) });
}
