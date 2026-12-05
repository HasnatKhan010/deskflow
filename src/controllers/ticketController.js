import * as tickets from '../services/ticketService.js';

export const loadList = (req) => tickets.listTickets(req.valid.query, req.auth);
export const loadStats = async (req) => ({ data: await tickets.getStats(req.auth) });

export async function show(req, res) {
  res.json({ data: await tickets.getTicket(req.valid.params.id, req.auth) });
}
export async function create(req, res) {
  const ticket = await tickets.createTicket(req.valid.body, req.auth);
  res.status(201).location(`/api/v1/tickets/${ticket._id}`).json({ data: ticket });
}
export async function update(req, res) {
  res.json({ data: await tickets.updateTicket(req.valid.params.id, req.valid.body, req.auth) });
}
export async function changeStatus(req, res) {
  res.json({ data: await tickets.changeStatus(req.valid.params.id, req.valid.body.status, req.auth) });
}
export async function remove(req, res) {
  await tickets.deleteTicket(req.valid.params.id, req.auth);
  res.status(204).end();
}
export async function listComments(req, res) {
  res.json(await tickets.listComments(req.valid.params.id, req.valid.query, req.auth));
}
export async function addComment(req, res) {
  const comment = await tickets.addComment(req.valid.params.id, req.valid.body, req.auth);
  res.status(201).location(`/api/v1/comments/${comment._id}`).json({ data: comment });
}
export async function showComment(req, res) {
  res.json({ data: await tickets.getComment(req.valid.params.id, req.auth) });
}
export async function updateComment(req, res) {
  res.json({ data: await tickets.updateComment(req.valid.params.id, req.valid.body, req.auth) });
}
export async function removeComment(req, res) {
  await tickets.deleteComment(req.valid.params.id, req.auth);
  res.status(204).end();
}
