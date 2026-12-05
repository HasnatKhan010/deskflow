import { readiness } from '../services/healthService.js';

export const live = (_req, res) => res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });

export async function ready(_req, res) {
  const report = await readiness();
  res.status(report.status === 'down' ? 503 : 200).json(report);
}
