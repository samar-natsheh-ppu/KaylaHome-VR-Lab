// Saving a design (KVR-17, FR-11, BR-06, TC-11) through the real API and PostgreSQL.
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

const piece = (changes = {}) => ({ itemId: randomUUID(), furnitureId: furniture.armchair_01, posX: 0, posZ: 0, yawDeg: 0, ...changes });
const save = (body, token = ann) => app.request('POST', '/api/designs', { body, token });
const rows = async (sql, values) => (await app.pool.query(sql, values)).rows;
const counts = async () => (await rows('SELECT (SELECT count(*) FROM designs)::int AS designs, (SELECT count(*) FROM design_items)::int AS items'))[0];

// The answer is a 400 with this message, and not one row was written.
async function refused(body, message) {
  const before = await counts();
  const res = await save(body);
  assert.equal(res.status, 400, JSON.stringify(res.body));
  assert.match(res.body.error, message);
  assert.deepEqual(await counts(), before);
}

test('a design with several pieces is saved for its owner and read back from PostgreSQL', async () => {
  const items = [
    piece({ furnitureId: furniture.sofa_01, posX: 0, posZ: -1.4, yawDeg: 0 }),
    piece({ posX: -1.5, posZ: 0.75, yawDeg: 345 }),
    piece({ furnitureId: furniture.floor_lamp_01, posX: 2.025, posZ: 1.675, yawDeg: 90 }),
  ];
  const res = await save({ name: '  My living room  ', items });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const { designId, name, createdAt, updatedAt } = res.body;
  assert.equal(name, 'My living room');
  assert.ok(createdAt && updatedAt);
  const sorted = (list) => [...list].sort((a, b) => a.itemId.localeCompare(b.itemId));
  assert.deepEqual(sorted(res.body.items), sorted(items)); // same instance IDs, positions and rotations (NFR-05)

  const stored = await rows(
    `SELECT u.email, d.name, i.item_id, i.furniture_id, i.pos_x, i.pos_z, i.yaw_deg
     FROM designs d JOIN users u USING (user_id) JOIN design_items i USING (design_id) WHERE d.design_id = $1 ORDER BY i.pos_x`, [designId]);
  assert.deepEqual(stored.map((r) => [r.email, r.name, r.item_id, r.furniture_id, r.pos_x, r.pos_z, r.yaw_deg]), [
    ['ann@example.test', 'My living room', items[1].itemId, furniture.armchair_01, '-1.500', '0.750', 345],
    ['ann@example.test', 'My living room', items[0].itemId, furniture.sofa_01, '0.000', '-1.400', 0],
    ['ann@example.test', 'My living room', items[2].itemId, furniture.floor_lamp_01, '2.025', '1.675', 90],
  ]);

  const read = await app.request('GET', `/api/designs/${designId}`, { token: ann });
  assert.deepEqual(read.body, res.body);
  assert.equal((await app.request('GET', '/api/designs', { token: ann })).body[0].designId, designId);
});

test('the answer names the new design in a Location header', async () => {
  const res = await fetch(`${app.base}/api/designs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ann}` },
    body: JSON.stringify({ name: 'Headers', items: [] }),
  });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), `/api/designs/${(await res.json()).designId}`);
});

test('an empty design and a 100-character name are allowed (BR-06, VARCHAR(100))', async () => {
  assert.equal((await save({ name: 'Empty', items: [] })).status, 201);
  const res = await save({ name: 'x'.repeat(100), items: [piece()] });
  assert.equal(res.status, 201);
  assert.equal(res.body.name.length, 100);
});

test('the owner comes from the token: a userId or designId in the request is ignored', async () => {
  const [{ user_id: benId }] = await rows("SELECT user_id FROM users WHERE email = 'ben@example.test'");
  const res = await save({ name: 'Mine', items: [piece()], userId: benId, user_id: benId, designId: randomUUID() });
  assert.equal(res.status, 201);
  const { designId } = res.body;
  const [owner] = await rows('SELECT u.email FROM designs d JOIN users u USING (user_id) WHERE design_id = $1', [designId]);
  assert.equal(owner.email, 'ann@example.test');
  assert.equal((await app.request('GET', `/api/designs/${designId}`, { token: ben })).status, 404);
});

test('a missing, blank, too long or unprintable name is refused', async () => {
  await refused({ items: [] }, /name is required/);
  await refused({ name: '   ', items: [] }, /name is required/);
  await refused({ name: 7, items: [] }, /name is required/);
  await refused({ name: 'x'.repeat(101), items: [] }, /name is too long/);
  await refused({ name: 'a\u0000b', items: [] }, /not allowed/);
});

test('items must be a list of pieces with UUIDs, numbers and a 15-degree rotation', async () => {
  await refused({ name: 'r' }, /items must be a list/);
  await refused({ name: 'r', items: {} }, /items must be a list/);
  await refused({ name: 'r', items: [null] }, /item 1: .*UUID/);
  await refused({ name: 'r', items: [piece({ itemId: 'item-1' })] }, /UUID/);
  await refused({ name: 'r', items: [piece({ furnitureId: undefined })] }, /UUID/);
  const twice = piece();
  await refused({ name: 'r', items: [twice, { ...twice, itemId: twice.itemId.toUpperCase() }] }, /item 2: itemId is used twice/);
  await refused({ name: 'r', items: [piece({ posX: '0' })] }, /must be numbers/);
  await refused({ name: 'r', items: [piece({ posZ: undefined })] }, /must be numbers/);
  for (const yawDeg of [10, 15.5, 360, -15, '15', undefined]) {
    await refused({ name: 'r', items: [piece({ yawDeg })] }, /steps of 15/);
  }
});

test('a piece that goes through a wall is refused, and the valid piece before it is not stored either', async () => {
  const sofa = (changes) => piece({ furnitureId: furniture.sofa_01, ...changes });
  await refused({ name: 'r', items: [piece(), sofa({ posX: 1.3 })] }, /item 2: it would go through a wall/);
  await refused({ name: 'r', items: [sofa({ posZ: -1.5 })] }, /wall/);
  await refused({ name: 'r', items: [sofa({ posX: 1.2, yawDeg: 15 })] }, /wall/); // the turned corner sticks out
  await refused({ name: 'r', items: [piece({ posX: 1e308 })] }, /wall/);
  // Turned by 90 degrees the same sofa fits where it did not fit before.
  assert.equal((await save({ name: 'turned', items: [sofa({ posX: 1.3, yawDeg: 90 })] })).status, 201);
});

test('unknown, deleted or unapproved furniture is refused', async () => {
  await refused({ name: 'r', items: [piece(), piece({ furnitureId: randomUUID() })] }, /item 2: this furniture is no longer in the catalog/);

  // Placed while it existed, deleted from the catalog before Save.
  const created = await app.request('POST', '/api/furniture', { token: admin, body: { name: 'Short lived', category: 'Seating', modelKey: 'armchair_01' } });
  const gone = created.body.furnitureId;
  assert.equal((await app.request('DELETE', `/api/furniture/${gone}`, { token: admin })).status, 204);
  await refused({ name: 'r', items: [piece({ furnitureId: gone })] }, /no longer in the catalog/);

  const [{ furniture_id: odd }] = await rows(
    "INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m) VALUES ('Odd', 'Seating', 'nope_01', 1, 1, 1) RETURNING furniture_id");
  await refused({ name: 'r', items: [piece({ furnitureId: odd })] }, /not approved/);
});

test('a failure while storing the pieces rolls the whole design back (409)', async () => {
  const taken = piece();
  assert.equal((await save({ name: 'first', items: [taken] }, ben)).status, 201);
  const before = await counts();
  // The design row is written first, then the insert of the pieces fails on the ID that is already stored.
  const res = await save({ name: 'second', items: [piece(), taken] });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.deepEqual(await counts(), before);
  assert.deepEqual(await rows("SELECT 1 FROM designs WHERE name = 'second'"), []);
});

test('furniture deleted while the save is waiting for it is refused', async () => {
  const created = await app.request('POST', '/api/furniture', { token: admin, body: { name: 'Racing', category: 'Seating', modelKey: 'armchair_01' } });
  const id = created.body.furnitureId;
  const client = await app.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM furniture WHERE furniture_id = $1', [id]); // not committed yet: the row is locked
    const before = await counts();
    const answer = save({ name: 'race', items: [piece({ furnitureId: id })] });
    let waited = false;
    for (let i = 0; i < 200 && !waited; i += 1) {
      waited = (await rows("SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'")).length > 0;
      if (!waited) await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await client.query('COMMIT');
    assert.ok(waited, 'the save never waited for the lock, so this test proved nothing');
    const res = await answer;
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.match(res.body.error, /no longer in the catalog/);
    assert.deepEqual(await counts(), before);
  } finally {
    client.release();
  }
});

test('furniture in a design saved through the API cannot be deleted (FR-06)', async () => {
  const created = await app.request('POST', '/api/furniture', { token: admin, body: { name: 'Kept', category: 'Seating', modelKey: 'armchair_01' } });
  const id = created.body.furnitureId;
  assert.equal((await save({ name: 'keeps it', items: [piece({ furnitureId: id })] })).status, 201);
  assert.equal((await app.request('DELETE', `/api/furniture/${id}`, { token: admin })).status, 409);
});

test('saving needs a signed-in customer: no token or an expired one is 401, the administrator is 403', async () => {
  const before = await counts();
  const body = { name: 'no', items: [piece()] };
  assert.equal((await app.request('POST', '/api/designs', { body })).status, 401);
  const [{ user_id: annId }] = await rows("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  const expired = createToken({ sub: annId, role: 'Customer' }, app.config.jwtSecret, 1800, Math.floor(Date.now() / 1000) - 3600);
  assert.equal((await save(body, expired)).status, 401);
  assert.equal((await save(body, `${ann}x`)).status, 401);
  assert.equal((await save(body, admin)).status, 403);
  assert.deepEqual(await counts(), before);
});

test('a broken request body is refused without details', async () => {
  const res = await app.request('POST', '/api/designs', { token: ann, raw: '{"name":' });
  assert.deepEqual([res.status, res.body], [400, { error: 'invalid request body' }]);
});
