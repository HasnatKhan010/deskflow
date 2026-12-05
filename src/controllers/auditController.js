import { listAudit } from '../services/auditService.js';

export async function list(req, res) {
  res.json(await listAudit(req.valid.query));
}
