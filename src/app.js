import express from 'express';
import { fileURLToPath } from 'node:url';
import v1 from './routes/v1.js';
import * as health from './controllers/healthController.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler, routeNotFound } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogger);
  app.use(express.json({ limit: '100kb' }));
  app.get('/health/live', health.live);
  app.get('/health/ready', health.ready);
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use('/api/v1', v1);
  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
