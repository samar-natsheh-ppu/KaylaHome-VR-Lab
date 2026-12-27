// Deleting a saved design (KVR-20, FR-14, TC-14, BR-02, BR-06) through the real API and PostgreSQL.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createToken } from '../src/security/jwt.js';
import { startTestApp } from './helpers.js';

let app;
let ann;
let ben;
let admin;
let sofa; // furnitureId

before(async () => {
  app = await startTestApp();
  ann = await app.signIn('ann@example.test');
  ben = await app.signIn('ben@example.test');
  admin = await app.signInAdmin();
  const catalog = (await app.request('GET', '/api/furniture', { token: ann })).body;
  sofa = catalog.find((f) => f.modelKey === 'sofa_01').furnitureId;
});
after(() => app.stop());

const piece = () => ({ itemId: randomUUID(), furnitureId: sofa, posX: 0, posZ: 0, yawDeg: 0 });
const create = async (name, token = ann, items = [piece(), piece()]) => {
  const res = await app.request('POST', '/api/designs', { body: { name, items }, token });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.designId;
};
const remove = (id, token = ann, options = {}) => app.request('DELETE', `/api/designs/${id}`, { token, ...options });
const count = async (table) => (await app.pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
const snapshot = async () => (await app.pool.query(
  `SELECT d.design_id, d.name, i.item_id FROM designs d LEFT JOIN design_items i USING (design_id)
   ORDER BY d.design_id, i.item_id`)).rows;

test('deletes that design and its items only; catalog and other designs stay', async () => {
  const gone = await create('Same name');
  const mine = await create('Same name');
  const theirs = await create('Same name', ben);
  const furniture = await count('furniture');
  const before = await snapshot();

  const res = await remove(gone);
  assert.deepEqual([res.status, res.body], [204, '']);
  assert.deepEqual(await snapshot(), before.filter((r) => r.design_id !== gone));
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM design_items WHERE design_id = $1', [gone])).rows[0].n, 0);
  assert.equal(await count('furniture'), furniture);
  assert.equal((await app.request('GET', `/api/designs/${gone}`, { token: ann })).status, 404);

  // Sign in again: it is still not there, the others are.
  const again = await app.signIn('ann@example.test');
  const list = (await app.request('GET', '/api/designs', { token: again })).body.map((d) => d.designId);
  assert.deepEqual(list, [mine]);
  assert.equal((await app.request('GET', `/api/designs/${theirs}`, { token: ben })).status, 200);
});

test("another customer's design, an unknown, a malformed and an already deleted ID are 404", async () => {
  const id = await create('Ann only');
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  const before = await snapshot();
  const spoof = { headers: { 'X-User-Id': rows[0].user_id } };
  for (const [target, token, options] of [[id, ben, spoof], [randomUUID(), ann], ["x'%20OR%201=1--", ann]]) {
    const res = await remove(target, token, options);
    assert.deepEqual([res.status, res.body], [404, { error: 'design not found' }], target);
  }
  assert.equal((await remove(`${id}?userId=${rows[0].user_id}`, ben)).status, 404);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await remove(id)).status, 204);
  assert.equal((await remove(id)).status, 404);
});

test('no token, an invalid or expired one is 401; the administrator is 403', async () => {
  const id = await create('Private');
  const before = await snapshot();
  const expired = createToken({ sub: randomUUID(), role: 'Customer' }, app.config.jwtSecret, -10);
  const forged = createToken({ sub: randomUUID(), role: 'Customer' }, 'x'.repeat(64), 1800);
  for (const token of [null, 'not-a-token', expired, forged]) assert.equal((await remove(id, token)).status, 401, String(token));
  assert.equal((await remove(id, admin)).status, 403);
  assert.equal((await app.request('DELETE', '/api/designs', { token: ann })).status, 404); // there is no "delete all"
  assert.deepEqual(await snapshot(), before);
});

test('deletes of one design that arrive together: one succeeds, the rest are 404', async () => {
  const id = await create('Twice');
  const results = await Promise.all(Array.from({ length: 5 }, () => remove(id)));
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 404, 404, 404, 404]);
});

test('an update and a delete of one design at the same moment leave no half design', async () => {
  for (let round = 0; round < 8; round += 1) {
    const id = await create('Contested');
    const [updated, removed] = await Promise.all([
      app.request('PUT', `/api/designs/${id}`, { body: { name: 'New', items: [piece()] }, token: ann }),
      remove(id),
    ]);
    assert.equal(removed.status, 204);
    assert.ok([200, 404].includes(updated.status), String(updated.status));
    assert.equal((await app.pool.query('SELECT 1 FROM designs WHERE design_id = $1', [id])).rowCount, 0);
    assert.equal((await app.pool.query('SELECT 1 FROM design_items WHERE design_id = $1', [id])).rowCount, 0);
  }
});

test('the furniture of a deleted design can be deleted from the catalog again', async () => {
  const entry = (await app.request('POST', '/api/furniture',
    { token: admin, body: { name: 'Borrowed', category: 'Chair', modelKey: 'armchair_01' } })).body;
  const id = await create('Uses it', ann, [{ ...piece(), furnitureId: entry.furnitureId }]);
  assert.equal((await app.request('DELETE', `/api/furniture/${entry.furnitureId}`, { token: admin })).status, 409);
  assert.equal((await remove(id)).status, 204);
  assert.equal((await app.request('DELETE', `/api/furniture/${entry.furnitureId}`, { token: admin })).status, 204);
});
