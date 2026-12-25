import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
before(async () => { app = await startTestApp(); });
after(() => app.stop());

test('TC-01: a valid unused email creates a Customer account', async () => {
  const res = await app.request('POST', '/api/auth/register', { body: { email: 'New@Example.test', password: 'long enough 12' } });
  assert.equal(res.status, 201);
  assert.equal(res.body.email, 'new@example.test');
  assert.equal(res.body.role, 'Customer');
  assert.ok(res.body.userId);
  assert.equal(res.body.passwordHash, undefined);
  const { rows } = await app.pool.query('SELECT password_hash FROM users WHERE email = $1', ['new@example.test']);
  assert.ok(!rows[0].password_hash.includes('long enough 12'));
});

test('TC-01: a duplicate email (any letter case) creates no second account', async () => {
  const res = await app.request('POST', '/api/auth/register', { body: { email: 'NEW@example.test', password: 'long enough 12' } });
  assert.equal(res.status, 409);
  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM users');
  assert.equal(rows[0].n, 1);
});

test('TC-01: invalid input and broken JSON give 400 and create nothing', async () => {
  for (const body of [{ email: 'nope', password: 'long enough 12' }, { email: 'a@example.test', password: 'p'.repeat(11) },
    { email: 'a\u0000@example.test', password: 'long enough 12' }, {}]) {
    assert.equal((await app.request('POST', '/api/auth/register', { body })).status, 400);
  }
  const broken = await app.request('POST', '/api/auth/register', { raw: '{"password":SecretPass123}' });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body, { error: 'invalid request body' }); // the password is not echoed back
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 1);
});

test('a client cannot register as Administrator', async () => {
  const res = await app.request('POST', '/api/auth/register', { body: { email: 'boss@example.test', password: 'long enough 12', role: 'Administrator' } });
  assert.equal(res.body.role, 'Customer');
});

test('the same server serves the web page, the shared files and Three.js; unknown paths are 404', async () => {
  for (const url of ['/', '/shared/approved-models.json', '/vendor/three/build/three.module.js']) {
    assert.equal((await app.request('GET', url)).status, 200, url);
  }
  assert.equal((await app.request('GET', '/api/nothing')).status, 404);
  assert.equal((await app.request('GET', '/../backend/package.json')).status, 404);
});
