import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
let admin;
let customer;
let entries;
before(async () => {
  app = await startTestApp();
  admin = await app.signInAdmin();
  customer = await app.signIn('c@example.test');
  entries = (await app.request('GET', '/api/furniture', { token: admin })).body;
});
after(() => app.stop());

const del = (id, token = admin) => app.request('DELETE', `/api/furniture/${id}`, { token });
const byModel = (modelKey) => entries.find((f) => f.modelKey === modelKey).furnitureId;
const listed = async (id) => (await app.request('GET', '/api/furniture', { token: customer })).body.some((f) => f.furnitureId === id);
const itemsUsing = async (id) => (await app.pool.query('SELECT 1 FROM design_items WHERE furniture_id = $1', [id])).rowCount;

test('TC-06: an unused entry is deleted (204) and is gone for everybody; a second delete is 404', async () => {
  const added = await app.request('POST', '/api/furniture', {
    token: admin, body: { name: 'Stool', category: 'Seating', modelKey: 'armchair_01' },
  });
  const id = added.body.furnitureId;
  const res = await del(id);
  assert.equal(res.status, 204);
  assert.equal(res.body, '');
  assert.equal(await listed(id), false);
  assert.equal((await del(id)).status, 404);
  assert.equal(await listed(byModel('armchair_01')), true); // another entry with the same model stays
});

test('TC-06: an entry used in a saved design is 409 and stays, with the design', async () => {
  const id = byModel('coffee_table_01');
  await app.useInDesign(id);
  const res = await del(id);
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'this entry is used in a saved design and cannot be deleted');
  assert.equal(await listed(id), true);
  assert.equal(await itemsUsing(id), 1);
});

test('only the administrator deletes: a customer is 403, no or a wrong token is 401, a bad ID is 404', async () => {
  const id = byModel('tv_unit_01');
  assert.equal((await del(id, customer)).status, 403);
  assert.equal((await app.request('DELETE', `/api/furniture/${id}`)).status, 401);
  assert.equal((await del(id, `${admin}x`)).status, 401);
  assert.equal((await del('not-an-id')).status, 404);
  assert.equal((await del('00000000-0000-0000-0000-000000000000')).status, 404);
  assert.equal(await listed(id), true);
});

test('a delete waits for a design that is being saved with the entry, then answers 409', async () => {
  const id = byModel('floor_lamp_01');
  const holder = await app.pool.connect();
  try {
    await holder.query('BEGIN');
    const { rows } = await holder.query(
      `INSERT INTO designs (user_id, name) SELECT user_id, 'saving' FROM users WHERE email = 'c@example.test' RETURNING design_id`);
    await holder.query('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)',
      [rows[0].design_id, id]);
    let done = false;
    const removal = del(id).then((res) => { done = true; return res; });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(done, false); // the delete waits for the other transaction
    await holder.query('COMMIT');
    assert.equal((await removal).status, 409);
    assert.equal(await listed(id), true);
  } finally {
    holder.release();
  }
});
