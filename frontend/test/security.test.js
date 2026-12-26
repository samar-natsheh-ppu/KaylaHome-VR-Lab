// The browser side of NFR-01 and NFR-02: the token stays in memory and server text is never run as HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const touched = [];
for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
  Object.defineProperty(globalThis, name, { configurable: true, get() { touched.push(name); throw new Error(`${name} used`); } });
}
globalThis.document = { set cookie(value) { touched.push(`cookie ${value}`); }, get cookie() { touched.push('cookie'); return ''; } };

const sent = [];
globalThis.fetch = async (url, options) => {
  sent.push({ url, ...options });
  const body = url.endsWith('/login') ? { accessToken: 'header.payload.signature', expiresIn: 1800, role: 'Customer' } : [];
  return { ok: true, status: 200, json: async () => body };
};

const { api, session, signIn, signOut } = await import('../public/api.js');

test('the token is kept only in memory and travels only in the Authorization header', async () => {
  await signIn('Sara@Example.test', 'a password of 12+');
  await api('GET', '/api/furniture');
  assert.equal(sent.at(-1).headers.Authorization, 'Bearer header.payload.signature');
  assert.ok(sent.every((request) => !request.url.includes('signature') && !request.url.includes('password')));
  assert.ok(!JSON.stringify(session).includes('signature'));
  signOut();
  await api('GET', '/api/furniture');
  assert.equal(sent.at(-1).headers.Authorization, undefined);
  assert.deepEqual(touched, []);
});

test('no page script writes to browser storage or turns text into HTML or code', () => {
  const folder = new URL('../public/', import.meta.url);
  const files = fs.readdirSync(folder).filter((f) => /\.(js|html)$/.test(f));
  assert.ok(files.length > 10);
  const risky = /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie|\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\b|\beval\(|new Function\b/;
  const found = files.filter((f) => fs.readFileSync(new URL(f, folder), 'utf8').split(/\r?\n/)
    .some((line) => !/^\s*\/\//.test(line) && risky.test(line)));
  assert.deepEqual(found, []);
});
