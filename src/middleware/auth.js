import { verifyAccessToken } from '../services/tokenService.js';
import { enterTenant } from '../context/tenantContext.js';
import { unauthorized, forbidden } from '../lib/errors.js';

/**
 * Verifies the Bearer token and opens the tenant context for the rest of the request.
 * The tenantId comes from the verified token and from nowhere else.
 */
export function authenticate(req, _res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized('Missing Bearer token');
  req.auth = verifyAccessToken(token);
  enterTenant({ tenantId: req.auth.tenantId, userId: req.auth.userId, role: req.auth.role }, next);
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.auth.role)) throw forbidden(`This action requires role: ${roles.join(' or ')}`);
  next();
};
