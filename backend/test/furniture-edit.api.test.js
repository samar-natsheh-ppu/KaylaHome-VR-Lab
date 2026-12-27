import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
let admin;
let customer;
let table;
before(async () => {
  app = await startTestApp();
  admin = await app.signInAdmin();
  customer = await app.signIn('c@example.test');
  table = (await app.request('GET', '/api/furniture', { token: admin })).body.find((f) => f.modelKey === 'coffee_table_01');
});
after(() => app.stop());

const put = (id, body, token = admin) => app.request('PUT', `/api/furniture/${id}`, { token, body });
const edit = (changes) => ({ name: table.name, category: table.category, modelKey: table.modelKey, ...changes });
const stored = async (id = table.furnitureId) => (await app.pool.query(
  'SELECT name, category, model_key, width_m::float AS w, depth_m::float AS d FROM furniture WHERE furniture_id = $1', [id])).rows[0];
const asBefore = { name: 'Coffee table', category: 'Tables', model_key: 'coffee_table_01', w: 1.1, d: 0.6 };

test('TC-05: an edited name and category are saved, and every user reads them', async () => {
  const res = await put(table.furnitureId, edit({ name: '  Oak table  ', category: 'Living room', widthM: 99, furnitureId: 'other' }));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ...table, name: 'Oak table', category: 'Living room' }); // same ID, size from the model
  const catalog = await app.request('GET', '/api/furniture', { token: customer });
  assert.deepEqual(catalog.body.find((f) => f.furnitureId === table.furnitureId), res.body);
  assert.equal(catalog.body.length, 5); // edited, not added
  await put(table.furnitureId, edit({}));
});

test('an unused entry may change its model, and takes the new size', async () => {
  const res = await put(table.furnitureId, edit({ modelKey: 'tv_unit_01' }));
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.widthM, res.body.depthM, res.body.heightM], [1.6, 0.4, 0.5]);
  assert.deepEqual(await stored(), { name: 'Coffee table', category: 'Tables', model_key: 'tv_unit_01', w: 1.6, d: 0.4 });
  await put(table.furnitureId, edit({}));
});

test('invalid information is 400 and the entry is unchanged', async () => {
  for (const body of [edit({ modelKey: 'sideboard_99' }), edit({ name: ' ' }), edit({ name: 'x'.repeat(101) }),
    edit({ category: undefined }), edit({ name: 'a\u0000b' }), {}, []]) {
    assert.equal((await put(table.furnitureId, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await app.request('PUT', `/api/furniture/${table.furnitureId}`, { token: admin, raw: '{broken' })).status, 400);
  assert.deepEqual(await stored(), asBefore);
});

test('an unknown entry is 404; a customer gets 403 and no token gets 401', async () => {
  assert.equal((await put('00000000-0000-0000-0000-000000000000', edit({}))).status, 404);
  assert.equal((await put('not-an-id', edit({}))).status, 404);
  assert.equal((await put(table.furnitureId, edit({ name: 'Mine' }), customer)).status, 403);
  assert.equal((await app.request('PUT', `/api/furniture/${table.furnitureId}`, { body: edit({ name: 'Mine' }) })).status, 401);
  assert.deepEqual(await stored(), asBefore);
});

test('TC-05: a used entry may be renamed, but changing its model is 409 and changes nothing', async () => {
  await app.useInDesign(table.furnitureId);
  assert.equal((await put(table.furnitureId, edit({ name: 'Still a table' }))).status, 200);
  const res = await put(table.furnitureId, edit({ name: 'Other', modelKey: 'tv_unit_01' }));
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'this entry is used in a saved design, so its model cannot change');
  assert.deepEqual(await stored(), { ...asBefore, name: 'Still a table' });
});

test('an edit waits for a design that is being saved with the entry (row lock)', async () => {
  const sofa = (await app.request('GET', '/api/furniture', { token: admin })).body.find((f) => f.modelKey === 'sofa_01');
  const holder = await app.pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM furniture WHERE furniture_id = $1 FOR KEY SHARE', [sofa.furnitureId]); // as a saving design does
    let done = false;
    const change = put(sofa.furnitureId, { name: sofa.name, category: sofa.category, modelKey: 'armchair_01' })
      .then((res) => { done = true; return res; });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(done, false); // the edit waits for the other transaction
    await holder.query('COMMIT');
    assert.equal((await change).status, 200);
  } finally {
    holder.release();
  }
});
