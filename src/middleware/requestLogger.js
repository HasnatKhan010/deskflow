import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../lib/logger.js';

/** One structured JSON line per request, tagged with a correlation id that is echoed to the client. */
export const requestLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-correlation-id'];
    const id = typeof incoming === 'string' && /^[\w.-]{1,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Correlation-Id', id);
    return id;
  },
  quietReqLogger: true, // puts correlationId on every line written while serving the request
  customAttributeKeys: { reqId: 'correlationId', responseTime: 'durationMs' },
  customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  customProps: (req) => (req.auth ? { tenantId: req.auth.tenantId, userId: req.auth.userId } : {}),
  serializers: {
    req: (req) => ({ method: req.method, url: req.url, ip: req.remoteAddress }),
    res: (res) => ({ status: res.statusCode }),
  },
  autoLogging: { ignore: (req) => req.url === '/health/live' },
});
