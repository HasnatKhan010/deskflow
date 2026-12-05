const int = (name, fallback) => Number.parseInt(process.env[name] ?? '', 10) || fallback;

export const env = Object.freeze({
  port: int('PORT', 3000),
  mongoUri: process.env.MONGO_URI ?? 'mongodb://localhost:27017/deskflow',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:29092').split(','),
  jwtSecret: process.env.JWT_ACCESS_SECRET ?? 'dev-only-change-me-access-secret-32chars',
  accessTtl: int('ACCESS_TOKEN_TTL_SECONDS', 900),
  refreshTtlDays: int('REFRESH_TOKEN_TTL_DAYS', 7),
  cacheTtl: int('CACHE_TTL_SECONDS', 60),
  loginMaxAttempts: int('LOGIN_MAX_ATTEMPTS', 5),
  loginWindow: int('LOGIN_WINDOW_SECONDS', 60),
  seedPassword: process.env.SEED_PASSWORD ?? 'Passw0rd!123',
  failNotify: process.env.FAIL_NOTIFY === 'true',
  logLevel: process.env.LOG_LEVEL ?? 'info',
});
