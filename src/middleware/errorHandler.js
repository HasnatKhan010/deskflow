import { ZodError } from 'zod';
import { AppError, notFound } from '../lib/errors.js';

export const routeNotFound = () => { throw notFound('Route'); };

function normalise(err) {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: [err.requestPart, ...i.path].filter(Boolean).join('.'), message: i.message }));
    return new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', details);
  }
  if (err.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  if (err.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  if (err.code === 11000) return new AppError(409, 'DUPLICATE_KEY', 'A record with these values already exists');
  if (err.name === 'MongooseServerSelectionError' || err.name === 'MongoNetworkError') {
    return new AppError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');
}

/** The single JSON error format of the whole API. */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const error = normalise(err);
  if (error.status >= 500) req.log.error({ err }, 'request failed');
  return res.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details && { details: error.details }),
      correlationId: req.id,
    },
  });
}
