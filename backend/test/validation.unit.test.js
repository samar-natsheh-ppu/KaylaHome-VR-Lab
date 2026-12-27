// The input rules on their own, at their limits (FR-01, FR-04, FR-05).
import test from 'node:test';
import assert from 'node:assert/strict';
import { requireText, normalizeEmail, requirePassword, isUuid } from '../src/validation.js';

const bad = (fn) => assert.throws(fn, (e) => e.status === 400);

test('text: trimmed, not blank, within the limit, no control characters', () => {
  assert.equal(requireText('  Sofa  ', 'name'), 'Sofa');
  assert.equal(requireText('x'.repeat(100), 'name'), 'x'.repeat(100));
  assert.equal(requireText(` ${'x'.repeat(100)} `, 'name').length, 100); // counted after trimming
  assert.equal(requireText('أريكة كبيرة', 'name'), 'أريكة كبيرة');
  for (const value of ['', '   ', 'x'.repeat(101), 'a\nb', 'a\u0000', 7, null, undefined, ['a']]) bad(() => requireText(value, 'name'));
});

test('email: normalized to lower case; one @ with a dot after it; at most 254 characters', () => {
  assert.equal(normalizeEmail('  Sara@Example.TEST '), 'sara@example.test');
  assert.equal(normalizeEmail(`${'a'.repeat(241)}@example.test`).length, 254);
  for (const value of [`${'a'.repeat(242)}@example.test`, 'sara', 'sara@', '@example.test', 'sara@example', 'a b@example.test', 'a@@example.test', 5]) {
    bad(() => normalizeEmail(value));
  }
});

test('password: 12 to 128 characters, kept exactly as typed', () => {
  assert.equal(requirePassword(' spaces count '), ' spaces count ');
  assert.equal(requirePassword('p'.repeat(12)).length, 12);
  assert.equal(requirePassword('p'.repeat(128)).length, 128);
  for (const value of ['p'.repeat(11), 'p'.repeat(129), '', undefined, 123456789012, ['p'.repeat(12)]]) bad(() => requirePassword(value));
});

test('only a complete UUID is accepted as an ID', () => {
  assert.equal(isUuid('00000000-0000-4000-8000-000000000001'), true);
  assert.equal(isUuid('00000000-0000-4000-8000-00000000000A'), true);
  for (const value of ['', 'abc', '00000000-0000-4000-8000-00000000000', "00000000-0000-4000-8000-000000000001' --", 1, null]) {
    assert.equal(isUuid(value), false, String(value));
  }
});
