// Regression tests for the security corrections: password length, configuration values, the sign-in brake
// and the administrator address.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, testConfig } from './helpers.js';
import { loadConfig } from '../src/config.js';
import { createAuthService } from '../src/services/auth.service.js';
import { createUserRepository } from '../src/repositories/user.repository.js';

let app;
before(async () => { app = await startTestApp({ ...testConfig(), authLimits: { loginLimit: 3 } }); });
after(() => app.stop());

const post = (url, email, password) => app.request('POST', url, { body: { email, password } });

test('a 128-character password works, and the same password with an extra ending is refused', async () => {
  const password = 'p'.repeat(127) + 'q';
  assert.equal((await post('/api/auth/register', 'long@example.test', password)).status, 201);
  assert.equal((await post('/api/auth/login', 'long@example.test', password)).status, 200);
  assert.equal((await post('/api/auth/login', 'long@example.test', `${password}WRONG-ENDING`)).status, 400);
  assert.equal((await post('/api/auth/register', 'longer@example.test', 'p'.repeat(129))).status, 400);
});

test('repeated wrong passwords for one address are stopped with 429; other addresses still work', async () => {
  await post('/api/auth/register', 'target@example.test', 'long enough 12');
  await post('/api/auth/register', 'other@example.test', 'long enough 12');
  for (let i = 0; i < 3; i++) assert.equal((await post('/api/auth/login', 'target@example.test', 'wrong password')).status, 401);
  assert.equal((await post('/api/auth/login', 'target@example.test', 'long enough 12')).status, 429);
  assert.equal((await post('/api/auth/login', 'other@example.test', 'long enough 12')).status, 200);
});

test('an address that already belongs to a customer is never treated as the administrator', async () => {
  await post('/api/auth/register', 'boss@example.test', 'long enough 12');
  const auth = createAuthService(createUserRepository(app.db), app.config);
  await assert.rejects(auth.ensureAdmin({ email: 'Boss@example.test', password: 'admin long enough' }), /customer account/);
  const { rows } = await app.pool.query("SELECT role FROM users WHERE email = 'boss@example.test'");
  assert.equal(rows[0].role, 'Customer');
});

test('the server refuses the example values of .env.example', () => {
  const good = 'a3f1c9d07b52e8416f0a9c3d5e7b1f24a3f1c9d07b52e8416f0a9c3d5e7b1f24';
  assert.throws(() => loadConfig({ JWT_SECRET: 'replace-with-64-random-hex-characters' }), /example value/);
  assert.throws(() => loadConfig({ JWT_SECRET: 'x'.repeat(64) }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ JWT_SECRET: good, ADMIN_EMAIL: 'a@b.test', ADMIN_PASSWORD: 'choose-a-different-long-password' }), /ADMIN_PASSWORD/);
  assert.throws(() => loadConfig({ JWT_SECRET: good, DATABASE_URL: 'postgres://u:choose-a-long-random-password@db/x' }), /database password/);
  assert.throws(() => loadConfig({ JWT_SECRET: good, TOKEN_TTL_SECONDS: '-5' }), /TOKEN_TTL_SECONDS/);
  assert.equal(loadConfig({ JWT_SECRET: good }).tokenTtlSeconds, 1800);
});

test('one address trying many emails is stopped too', async () => {
  const other = await startTestApp({ ...testConfig(), authLimits: { loginIpLimit: 4 } });
  try {
    const attempt = (i) => other.request('POST', '/api/auth/login', { body: { email: `spray${i}@example.test`, password: 'wrong password' } });
    for (let i = 0; i < 4; i++) assert.equal((await attempt(i)).status, 401);
    assert.equal((await attempt(4)).status, 429);
  } finally {
    await other.stop();
  }
});
