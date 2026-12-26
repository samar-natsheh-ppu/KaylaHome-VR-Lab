import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
let customer;
before(async () => { app = await startTestApp(); customer = await app.signIn('c@example.test'); });
after(() => app.stop());

test('TC-03: a signed-in user reads the current catalog from the database', async () => {
  const res = await app.request('GET', '/api/furniture', { token: customer });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 5);
  const sofa = res.body.find((f) => f.modelKey === 'sofa_01');
  assert.deepEqual([sofa.widthM, sofa.depthM, sofa.heightM], [2, 0.9, 0.85]);
  assert.match(sofa.furnitureId, /^[0-9a-f-]{36}$/);

  // Changes made in the database after the first read appear on the next read.
  await app.pool.query("UPDATE furniture SET name = 'Renamed sofa' WHERE model_key = 'sofa_01'");
  await app.pool.query(`INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m)
    VALUES ('Second armchair', 'Seating', 'armchair_01', 0.85, 0.85, 0.9)`);
  const again = await app.request('GET', '/api/furniture', { token: customer });
  assert.equal(again.body.length, 6);
  assert.ok(again.body.some((f) => f.name === 'Renamed sofa'));
  assert.ok(again.body.some((f) => f.name === 'Second armchair'));
});

test('the administrator can browse too', async () => {
  const admin = await app.signInAdmin();
  assert.equal((await app.request('GET', '/api/furniture', { token: admin })).status, 200);
});

test('without a valid token the catalog is 401', async () => {
  assert.equal((await app.request('GET', '/api/furniture')).status, 401);
  assert.equal((await app.request('GET', '/api/furniture', { token: 'bad.token.here' })).status, 401);
});
