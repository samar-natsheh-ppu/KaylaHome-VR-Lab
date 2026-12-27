// Updating a saved design (KVR-19, FR-13, TC-13, BR-02, BR-06, BR-07) through the real API and PostgreSQL.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createToken } from '../src/security/jwt.js';
import { startTestApp } from './helpers.js';

let app;
let ann;
let ben;
let admin;
const furniture = {}; // modelKey -> furnitureId

before(async () => {
  app = await startTestApp();
  ann = await app.signIn('ann@example.test');
  ben = await app.signIn('ben@example.test');
  admin = await app.signInAdmin();
  for (const f of (await app.request('GET', '/api/furniture', { token: ann })).body) furniture[f.modelKey] = f.furnitureId;
});
after(() => app.stop());

const piece = (modelKey, posX, posZ, yawDeg) => ({ itemId: randomUUID(), furnitureId: furniture[modelKey], posX, posZ, yawDeg });
const create = async (name, items, token = ann) => {
  const res = await app.request('POST', '/api/designs', { body: { name, items }, token });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
};
const put = (id, body, token = ann, options = {}) => app.request('PUT', `/api/designs/${id}`, { body, token, ...options });
const read = async (id, token = ann) => (await app.request('GET', `/api/designs/${id}`, { token })).body;
const byId = (items) => [...items].sort((a, b) => a.itemId.localeCompare(b.itemId));
// Everything that is stored about designs, to prove that a refused request changed nothing.
const snapshot = async () => (await app.pool.query(
  `SELECT d.design_id, d.user_id, d.name, d.updated_at, i.item_id, i.furniture_id, i.pos_x, i.pos_z, i.yaw_deg
   FROM designs d LEFT JOIN design_items i USING (design_id) ORDER BY d.design_id, i.item_id`)).rows;
const countDesigns = async () => (await app.pool.query('SELECT count(*)::int AS n FROM designs')).rows[0].n;

test('the same design gets the new name, positions, rotations and pieces', async () => {
  const sofa = piece('sofa_01', 0, -1.4, 0);
  const chair = piece('armchair_01', -1.5, 0.75, 15);
  const made = await create('Before', [sofa, chair]);
  const other = await create('Untouched', [piece('floor_lamp_01', 2, 1.6, 0)]);
  const designs = await countDesigns();

  const moved = { ...sofa, posX: 0.5, posZ: -0.6, yawDeg: 30 };
  const added = piece('coffee_table_01', 0, 0.5, 345);
  const res = await put(made.designId, { name: 'After', items: [moved, added] }); // the chair was removed
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.designId, res.body.name, res.body.createdAt], [made.designId, 'After', made.createdAt]);
  assert.ok(new Date(res.body.updatedAt) > new Date(made.updatedAt));
  assert.deepEqual(byId(res.body.items), byId([moved, added]));
  assert.deepEqual(await read(made.designId), res.body);
  assert.equal(await countDesigns(), designs); // no second design appeared
  assert.equal((await read(other.designId)).items.length, 1);
  const list = (await app.request('GET', '/api/designs', { token: ann })).body;
  assert.deepEqual(list.map((d) => d.name), ['After', 'Untouched']); // newest change first
});

test('a design may become empty, and an update with the same name still moves updatedAt', async () => {
  const made = await create('Room', [piece('sofa_01', 0, 0, 0)]);
  const res = await put(made.designId, { name: 'Room', items: [] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
  assert.ok(new Date(res.body.updatedAt) > new Date(made.updatedAt));
});

test('invalid changes are refused as a whole and the stored layout stays', async () => {
  const sofa = piece('sofa_01', 0, -1.4, 0);
  const made = await create('Keep', [sofa]);
  const good = piece('armchair_01', 1.5, 0.75, 0);
  const before = await snapshot();
  const bad = [
    { name: '', items: [sofa] },
    { name: 'x'.repeat(101), items: [sofa] },
    { name: 'Keep' },
    { name: 'Keep', items: 'all' },
    { name: 'Keep', items: [good, { ...sofa, posX: 9 }] }, // through a wall: the good piece is not stored either
    { name: 'Keep', items: [{ ...sofa, yawDeg: 20 }] },
    { name: 'Keep', items: [{ ...sofa, posX: '0' }] },
    { name: 'Keep', items: [sofa, sofa] },
    { name: 'Keep', items: [{ ...sofa, furnitureId: randomUUID() }] },
    { name: 'Keep', items: [{ ...sofa, itemId: "1' OR '1'='1" }] },
  ];
  for (const body of bad) {
    const res = await put(made.designId, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await app.request('PUT', `/api/designs/${made.designId}`, { raw: '{broken', token: ann })).status, 400);
  assert.deepEqual(await snapshot(), before);
});

test("another customer's design, an unknown one or a malformed ID is 404 and nothing changes", async () => {
  const made = await create('Ann only', [piece('sofa_01', 0, -1.4, 0)]);
  const before = await snapshot();
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  const body = { name: 'Taken', items: [] };
  const spoof = { headers: { 'X-User-Id': rows[0].user_id } };
  for (const [id, token, options] of [[made.designId, ben, spoof], [randomUUID(), ann], ["x'%20OR%201=1--", ann]]) {
    const res = await put(id, body, token, options);
    assert.deepEqual([res.status, res.body], [404, { error: 'design not found' }], id);
  }
  const owner = await put(made.designId, { ...body, userId: randomUUID() }); // an owner in the body is ignored
  assert.equal(owner.status, 200);
  assert.equal((await app.request('GET', `/api/designs/${made.designId}`, { token: ben })).status, 404);
  const after = await snapshot();
  assert.deepEqual(after.filter((r) => r.design_id !== made.designId), before.filter((r) => r.design_id !== made.designId));
  assert.equal(after.find((r) => r.design_id === made.designId).user_id, rows[0].user_id); // still ann's
});

test('no token, an invalid or expired one is 401; the administrator is 403', async () => {
  const made = await create('Private', []);
  const before = await snapshot();
  const expired = createToken({ sub: randomUUID(), role: 'Customer' }, app.config.jwtSecret, -10);
  const forged = createToken({ sub: randomUUID(), role: 'Customer' }, 'x'.repeat(64), 1800);
  for (const token of [undefined, 'not-a-token', expired, forged]) {
    const res = await put(made.designId, { name: 'No', items: [] }, token ?? null);
    assert.equal(res.status, 401, String(token));
  }
  assert.equal((await put(made.designId, { name: 'No', items: [] }, admin)).status, 403);
  assert.deepEqual(await snapshot(), before);
});

test('a piece ID that another design uses is 409 and neither design changes', async () => {
  const theirs = piece('sofa_01', 0, -1.4, 0);
  await create('Of ben', [theirs], ben);
  const made = await create('Of ann', [piece('armchair_01', 1.5, 0.75, 0)]);
  const before = await snapshot();
  const res = await put(made.designId, { name: 'Steal', items: [{ ...theirs }] });
  assert.equal(res.status, 409);
  assert.deepEqual(await snapshot(), before); // the old pieces were deleted inside the transaction, then restored
});

test('a failure in the middle of the transaction keeps the previous version', async () => {
  const made = await create('Safe', [piece('sofa_01', 0, -1.4, 0)]);
  await app.pool.query(`CREATE FUNCTION fail_insert() RETURNS trigger AS $$ BEGIN
    IF NEW.pos_x = 0.123 THEN RAISE EXCEPTION 'simulated failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await app.pool.query('CREATE TRIGGER fail_insert BEFORE INSERT ON design_items FOR EACH ROW EXECUTE FUNCTION fail_insert()');
  const before = await snapshot();
  const logged = console.error;
  console.error = () => {}; // the expected failure is logged by the server
  try {
    const res = await put(made.designId, { name: 'Broken', items: [piece('armchair_01', 0.123, 0, 0)] });
    assert.equal(res.status, 500);
  } finally {
    console.error = logged;
    await app.pool.query('DROP TRIGGER fail_insert ON design_items; DROP FUNCTION fail_insert');
  }
  assert.deepEqual(await snapshot(), before);
});

test('updates of one design that arrive together leave exactly one of them, never a mix', async () => {
  const made = await create('Race', [piece('sofa_01', 0, -1.4, 0)]);
  const versions = Array.from({ length: 6 }, (_, i) => ({
    name: `Version ${i}`, items: [piece('armchair_01', -1.5, 0.75, i * 15), piece('armchair_01', 1.5, 0.75, i * 15)],
  }));
  const results = await Promise.all(versions.map((v) => put(made.designId, v)));
  assert.deepEqual(results.map((r) => r.status), versions.map(() => 200));
  const final = await read(made.designId);
  const winner = versions.find((v) => v.name === final.name);
  assert.deepEqual(byId(final.items), byId(winner.items));
});

test('furniture that left the catalog cannot be stored by an update', async () => {
  const entry = (await app.request('POST', '/api/furniture',
    { token: admin, body: { name: 'Short lived', category: 'Chair', modelKey: 'armchair_01' } })).body;
  const made = await create('Old', []);
  assert.equal((await app.request('DELETE', `/api/furniture/${entry.furnitureId}`, { token: admin })).status, 204);
  const res = await put(made.designId, { name: 'Old', items: [{ ...piece('armchair_01', 0, 0, 0), furnitureId: entry.furnitureId }] });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /no longer in the catalog/);
});
