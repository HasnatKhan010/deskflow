import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../lib/logger.js';
import { sleep, withTimeout } from '../lib/timeout.js';

export async function connectMongo() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 3000 });
      logger.info('mongodb connected');
      return;
    } catch (err) {
      if (attempt >= 20) throw err;
      logger.warn({ attempt, err: err.message }, 'mongodb not ready, retrying');
      await sleep(2000);
    }
  }
}

export async function pingMongo() {
  if (mongoose.connection.readyState !== 1) throw new Error('not connected');
  await withTimeout(mongoose.connection.db.admin().ping(), 1500, 'mongodb ping');
}

export const disconnectMongo = () => mongoose.disconnect();
