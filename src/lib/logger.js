import { pino } from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.logLevel,
  base: { service: process.env.SERVICE_NAME ?? 'deskflow' },
  timestamp: pino.stdTimeFunctions.isoTime,
});
