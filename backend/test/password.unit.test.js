import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/security/password.js';
import { createAuthService } from '../src/services/auth.service.js';

test('a password is stored as a salted hash, never as text', async () => {
  const a = await hashPassword('correct horse 1');
  const b = await hashPassword('correct horse 1');
  assert.match(a, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(a, b); // different salts
  assert.ok(!a.includes('correct horse'));
  assert.equal(await verifyPassword('correct horse 1', a), true);
  assert.equal(await verifyPassword('wrong password', a), false);
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
});

test('register: normalizes the email and always creates a Customer (fake repository)', async () => {
  let saved;
  const fake = { create: async (u) => { saved = u; return { userId: 'id', email: u.email, role: u.role }; } };
  const result = await createAuthService(fake).register({ email: '  Sara@Example.TEST ', password: 'p'.repeat(12), role: 'Administrator' });
  assert.equal(result.email, 'sara@example.test');
  assert.equal(saved.role, 'Customer');
  assert.ok(saved.passwordHash.startsWith('scrypt$'));
});

test('register: invalid input is rejected before the database is used', async () => {
  const fake = { create: async () => assert.fail('must not be called') };
  const service = createAuthService(fake);
  for (const input of [{}, { email: 'x', password: 'long enough 12' }, { email: 'a@b.co', password: 'p'.repeat(11) },
    { email: 5, password: 'long enough 12' }, { email: 'a@b.co', password: 'p'.repeat(129) }]) {
    await assert.rejects(service.register(input), (e) => e.status === 400);
  }
});
