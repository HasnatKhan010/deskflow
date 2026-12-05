import { z } from 'zod';
import { PRIORITIES, STATUSES } from '../models/Ticket.js';
import { ROLES } from '../models/User.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'must be a 24-character id');
const email = z.string().trim().toLowerCase().pipe(z.email().max(120));
const password = z.string().min(8, 'must have at least 8 characters').max(72);
const name = z.string().trim().min(2).max(80);
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, 'use 2-40 letters, digits or hyphens');
const page = z.coerce.number().int().min(1).max(100000).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(10);
const atLeastOne = (obj) => Object.keys(obj).length > 0;
const EMPTY = 'Provide at least one field';

// strictObject rejects unknown keys, so a "tenantId" smuggled into a body is a 400, never trusted.
export const registerTenant = z.strictObject({ companyName: name, slug, admin: z.strictObject({ name, email, password }) });
export const login = z.strictObject({ tenantSlug: slug, email, password: z.string().min(1).max(72) });
export const refresh = z.strictObject({ refreshToken: z.string().min(20).max(200) });
export const updateTenant = z.strictObject({ name });

export const createUser = z.strictObject({ name, email, password, role: z.enum(ROLES) });
export const updateUser = z.strictObject({ name, password, role: z.enum(ROLES) }).partial().refine(atLeastOne, EMPTY);
export const userQuery = z.strictObject({ role: z.enum(ROLES).optional(), page, limit });

const title = z.string().trim().min(3).max(150);
const description = z.string().trim().min(1).max(4000);
const priority = z.enum(PRIORITIES);
export const createTicket = z.strictObject({
  title, description, priority: priority.default('medium'), assignee: objectId.nullable().optional(),
});
export const updateTicket = z
  .strictObject({
    title: title.optional(), description: description.optional(), priority: priority.optional(),
    assignee: objectId.nullable().optional(),
  })
  .refine(atLeastOne, EMPTY);
export const changeStatus = z.strictObject({ status: z.enum(STATUSES) });
export const ticketQuery = z.strictObject({
  status: z.enum(STATUSES).optional(),
  priority: priority.optional(),
  assignee: z.union([objectId, z.literal('unassigned')]).optional(),
  page, limit,
});
export const comment = z.strictObject({ body: z.string().trim().min(1).max(2000) });
export const pageQuery = z.strictObject({ page, limit });
export const auditQuery = z.strictObject({
  type: z.enum(['ticket.created', 'ticket.status_changed', 'comment.added']).optional(),
  ticketId: objectId.optional(),
  page, limit,
});
export const idParam = z.object({ id: objectId });
