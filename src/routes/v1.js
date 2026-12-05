import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { loginRateLimit } from '../middleware/loginRateLimit.js';
import { cached } from '../middleware/cache.js';
import * as s from '../validators/schemas.js';
import * as auth from '../controllers/authController.js';
import * as tenants from '../controllers/tenantController.js';
import * as users from '../controllers/userController.js';
import * as tickets from '../controllers/ticketController.js';
import * as audit from '../controllers/auditController.js';

const router = Router();
const admin = requireRole('admin');
const staff = requireRole('admin', 'agent');
const id = validate({ params: s.idParam });

// Public
router.post('/tenants', validate({ body: s.registerTenant }), auth.register);
router.post('/auth/login', validate({ body: s.login }), loginRateLimit, auth.login);
router.post('/auth/refresh', validate({ body: s.refresh }), auth.refresh);
router.post('/auth/logout', validate({ body: s.refresh }), auth.logout);

// Everything below needs a valid access token and runs inside that token's tenant.
router.use(authenticate);

router.get('/auth/me', auth.me);

router.get('/tenants/me', tenants.current);
router.get('/tenants/:id', id, tenants.show);
router.patch('/tenants/:id', admin, validate({ params: s.idParam, body: s.updateTenant }), tenants.update);

router.get('/users', admin, validate({ query: s.userQuery }), users.list);
router.post('/users', admin, validate({ body: s.createUser }), users.create);
router.get('/users/:id', admin, id, users.show);
router.patch('/users/:id', admin, validate({ params: s.idParam, body: s.updateUser }), users.update);
router.delete('/users/:id', admin, id, users.remove);

router.get('/tickets', validate({ query: s.ticketQuery }), cached('tickets', tickets.loadList));
router.post('/tickets', validate({ body: s.createTicket }), tickets.create);
router.get('/tickets/:id', id, tickets.show);
router.patch('/tickets/:id', validate({ params: s.idParam, body: s.updateTicket }), tickets.update);
router.patch('/tickets/:id/status', staff, validate({ params: s.idParam, body: s.changeStatus }), tickets.changeStatus);
router.delete('/tickets/:id', admin, id, tickets.remove);

router.get('/tickets/:id/comments', validate({ params: s.idParam, query: s.pageQuery }), tickets.listComments);
router.post('/tickets/:id/comments', validate({ params: s.idParam, body: s.comment }), tickets.addComment);
router.get('/comments/:id', id, tickets.showComment);
router.patch('/comments/:id', validate({ params: s.idParam, body: s.comment }), tickets.updateComment);
router.delete('/comments/:id', id, tickets.removeComment);

router.get('/stats', cached('stats', tickets.loadStats));
router.get('/audit', admin, validate({ query: s.auditQuery }), audit.list);

export default router;
