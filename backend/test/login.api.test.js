import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';
import { verifyToken } from '../src/security/jwt.js';

let app;
before(async () => { app = await startTestApp(); });
after(() => app.stop());

test('TC-02: valid credentials return a token and the role', async () => {
  await app.request('POST', '/api/auth/register', { body: { email: 'c@example.test', password: 'long enough 12' } });
  const res = await app.request('POST', '/api/auth/login', { body: { email: ' C@Example.test ', password: 'long enough 12' } });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['accessToken', 'expiresIn', 'role']);
  assert.equal(res.body.expiresIn, app.config.tokenTtlSeconds);
  assert.equal(res.body.role, 'Customer');
  assert.equal(verifyToken(res.body.accessToken, app.config.jwtSecret).role, 'Customer');
});

test('TC-02: a wrong password and an unknown email give the same 401; missing fields give 400', async () => {
  const wrong = await app.request('POST', '/api/auth/login', { body: { email: 'c@example.test', password: 'wrong password' } });
  const unknown = await app.request('POST', '/api/auth/login', { body: { email: 'nobody@example.test', password: 'long enough 12' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal((await app.request('POST', '/api/auth/login', { body: {} })).status, 400);
});

test('the administrator is created once from private settings and can sign in', async () => {
  const token = await app.signInAdmin();
  assert.equal(verifyToken(token, app.config.jwtSecret).role, 'Administrator');
  await app.signInAdmin(); // running it again creates nothing
  const { rows } = await app.pool.query("SELECT count(*)::int AS n FROM users WHERE role = 'Administrator'");
  assert.equal(rows[0].n, 1);
});
