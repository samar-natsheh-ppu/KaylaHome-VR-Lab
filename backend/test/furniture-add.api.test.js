import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
let admin;
let customer;
before(async () => {
  app = await startTestApp();
  admin = await app.signInAdmin();
  customer = await app.signIn('c@example.test');
});
after(() => app.stop());

const count = async () => (await app.pool.query('SELECT count(*)::int AS n FROM furniture')).rows[0].n;
const entry = { name: 'Corner armchair', category: 'Seating', modelKey: 'armchair_01' };
const post = (body, token = admin) => app.request('POST', '/api/furniture', { token, body });

test('TC-04: the administrator adds an entry and every signed-in user reads it in the catalog', async () => {
  const res = await post({ ...entry, name: '  Corner armchair  ', widthM: 99, furnitureId: 'mine' });
  assert.equal(res.status, 201);
  assert.equal(res.body.name, 'Corner armchair');
  assert.deepEqual([res.body.widthM, res.body.depthM, res.body.heightM], [0.85, 0.85, 0.9]); // from the model
  assert.match(res.body.furnitureId, /^[0-9a-f-]{36}$/); // chosen by the server
  assert.equal(await count(), 6);
  const catalog = await app.request('GET', '/api/furniture', { token: customer });
  assert.deepEqual(catalog.body.find((f) => f.furnitureId === res.body.furnitureId), res.body);
});

test('the answer names the new entry in the Location header', async () => {
  const res = await fetch(`${app.base}/api/furniture`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: JSON.stringify(entry),
  });
  const { furnitureId } = await res.json();
  assert.equal(res.headers.get('location'), `/api/furniture/${furnitureId}`);
});

test('two entries may share one model but have different IDs', async () => {
  const a = await post(entry);
  const b = await post(entry);
  assert.notEqual(a.body.furnitureId, b.body.furnitureId);
});

test('TC-04: invalid information is 400 and stores nothing', async () => {
  const before = await count();
  const invalid = [
    { ...entry, modelKey: 'sideboard_99' }, { ...entry, modelKey: undefined }, { ...entry, modelKey: ['armchair_01'] },
    { ...entry, name: ' ' }, { ...entry, name: 7 }, { ...entry, name: 'x'.repeat(101) }, { ...entry, name: 'a\u0000b' },
    { ...entry, category: undefined }, { ...entry, category: 'x'.repeat(51) }, {}, [],
  ];
  for (const body of invalid) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof res.body.error, 'string');
  }
  for (const raw of ['null', '"text"', '{broken']) {
    assert.equal((await app.request('POST', '/api/furniture', { token: admin, raw })).status, 400, raw);
  }
  assert.equal(await count(), before);
});

test('the longest allowed name and category are stored', async () => {
  const res = await post({ ...entry, name: 'n'.repeat(100), category: 'c'.repeat(50) });
  assert.equal(res.status, 201);
});

test('a customer gets 403, and a missing or bad token gets 401', async () => {
  const before = await count();
  assert.equal((await post(entry, customer)).status, 403);
  assert.equal((await app.request('POST', '/api/furniture', { body: entry })).status, 401);
  assert.equal((await post(entry, 'bad.token.here')).status, 401);
  assert.equal(await count(), before);
});
