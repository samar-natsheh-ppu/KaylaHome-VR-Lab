import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
let ann;
let ben;
let furniture;
const ids = {};
before(async () => {
  app = await startTestApp();
  ann = await app.signIn('ann@example.test');
  ben = await app.signIn('ben@example.test');
  furniture = (await app.request('GET', '/api/furniture', { token: ann })).body[0].furnitureId;
  // Saving a design comes later (KVR-17), so the rows are written directly.
  for (const [key, email, name, day] of [['old', 'ann@example.test', 'Old room', 1], ['new', 'ann@example.test', 'New room', 2],
    ['bens', 'ben@example.test', "Ben's room", 3]]) {
    const { rows } = await app.pool.query(
      `INSERT INTO designs (user_id, name, updated_at) SELECT user_id, $2, make_timestamptz(2026, 12, $3, 12, 0, 0, 'UTC')
       FROM users WHERE email = $1 RETURNING design_id`, [email, name, day]);
    ids[key] = rows[0].design_id;
  }
  await app.pool.query('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0.5, -0.25, 15)',
    [ids.new, furniture]);
});
after(() => app.stop());

const get = (path, token) => app.request('GET', `/api/designs${path}`, { token });

test('a customer lists only their own designs, the newest first', async () => {
  const res = await get('', ann);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { designId: ids.new, name: 'New room', updatedAt: '2026-12-02T12:00:00.000Z' },
    { designId: ids.old, name: 'Old room', updatedAt: '2026-12-01T12:00:00.000Z' },
  ]);
  assert.deepEqual((await get('', ben)).body.map((d) => d.name), ["Ben's room"]);
  assert.deepEqual((await get('', await app.signIn('new@example.test'))).body, []);
});

test('a customer reads one of their designs with its pieces', async () => {
  const res = await get(`/${ids.new}`, ann);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['designId', 'name', 'createdAt', 'updatedAt', 'items']);
  assert.equal(res.body.name, 'New room');
  const [{ itemId, ...item }] = res.body.items;
  assert.match(itemId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(item, { furnitureId: furniture, posX: 0.5, posZ: -0.25, yawDeg: 15 });
});

test("another customer's design, an unknown one and a bad ID are the same 404", async () => {
  const answers = [await get(`/${ids.bens}`, ann), await get('/00000000-0000-0000-0000-000000000000', ann), await get('/abc', ann)];
  for (const res of answers) assert.deepEqual([res.status, res.body], [404, { error: 'design not found' }]);
});

test('designs need a signed-in customer: no token is 401, the administrator is 403', async () => {
  const admin = await app.signInAdmin();
  for (const path of ['', `/${ids.new}`]) {
    assert.equal((await app.request('GET', `/api/designs${path}`)).status, 401);
    assert.equal((await get(path, admin)).status, 403);
  }
});
