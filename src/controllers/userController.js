import * as users from '../services/userService.js';

export async function list(req, res) {
  res.json(await users.listUsers(req.valid.query));
}
export async function show(req, res) {
  res.json({ data: await users.getUser(req.valid.params.id) });
}
export async function create(req, res) {
  const user = await users.createUser(req.valid.body);
  res.status(201).location(`/api/v1/users/${user._id}`).json({ data: user });
}
export async function update(req, res) {
  res.json({ data: await users.updateUser(req.valid.params.id, req.valid.body, req.auth) });
}
export async function remove(req, res) {
  await users.deleteUser(req.valid.params.id, req.auth);
  res.status(204).end();
}
