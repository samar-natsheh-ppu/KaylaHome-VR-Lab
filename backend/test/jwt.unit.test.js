import test from 'node:test';
import assert from 'node:assert/strict';
import { createToken, verifyToken } from '../src/security/jwt.js';
import { requireAuth, requireRole } from '../src/http/auth-middleware.js';
import { loadConfig } from '../src/config.js';

const SECRET = 'a-test-secret-that-is-long-enough-1234';
const config = { jwtSecret: SECRET };

test('a token verifies with the right secret until it expires', () => {
  const token = createToken({ sub: 'u1', role: 'Customer' }, SECRET, 60, 1000);
  assert.equal(verifyToken(token, SECRET, 1030).sub, 'u1');
  assert.equal(verifyToken(token, SECRET, 1061), null);          // expired
  assert.equal(verifyToken(token, 'another-secret', 1030), null); // wrong secret
});

test('changed, unsigned and malformed tokens are refused', () => {
  const [h, p, s] = createToken({ sub: 'u1', role: 'Customer' }, SECRET, 60).split('.');
  const admin = Buffer.from(JSON.stringify({ sub: 'u1', role: 'Administrator', exp: 9999999999 })).toString('base64url');
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  for (const bad of [`${h}.${admin}.${s}`, `${none}.${admin}.`, `${h}.${p}`, 'abc', '', undefined, `${h}.${p}.${s}x`]) {
    assert.equal(verifyToken(bad, SECRET), null, String(bad));
  }
});

test('middleware: no or bad token is 401; the wrong role is 403', () => {
  const run = (mw, req) => { let result = 'not called'; mw(req, {}, (e) => { result = e?.status ?? 'ok'; }); return result; };
  assert.equal(run(requireAuth(config), { headers: {} }), 401);
  assert.equal(run(requireAuth(config), { headers: { authorization: 'Bearer nonsense' } }), 401);
  const req = { headers: { authorization: `Bearer ${createToken({ sub: 'u1', role: 'Customer' }, SECRET, 60)}` } };
  assert.equal(run(requireAuth(config), req), 'ok');
  assert.deepEqual(req.user, { id: 'u1', role: 'Customer' });
  assert.equal(run(requireRole('Administrator'), req), 403);
  assert.equal(run(requireRole('Customer'), req), 'ok');
});

test('the server refuses to start without a long JWT_SECRET', () => {
  assert.throws(() => loadConfig({}), /JWT_SECRET/);
  assert.throws(() => loadConfig({ JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.equal(loadConfig({ JWT_SECRET: SECRET }).admin, null);
});
