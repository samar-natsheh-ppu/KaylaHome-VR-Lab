// Answers that arrive after the session changed must not reach the new session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, session, signIn, signOut } from '../public/api.js';
import { createBusy } from '../public/busy.js';
import { roleViews } from '../public/auth-ui.js';

const waiting = [];
globalThis.fetch = (url, options) => new Promise((resolve) => waiting.push({ url, options, resolve }));
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
const next = () => waiting.shift();
async function signInAs(email) {
  const done = signIn(email, 'long enough');
  next().resolve(answer(200, { accessToken: `token-${email}`, expiresIn: 1800, role: 'Customer' }));
  await done;
}

test('a late answer of the previous user is marked stale and delivers no data', async () => {
  await signInAs('a@example.test');
  const late = api('GET', '/api/designs');
  const request = next();
  signOut();
  await signInAs('b@example.test');
  request.resolve(answer(200, [{ name: 'design of A' }]));
  await assert.rejects(late, { stale: true });
  signOut();
});

test('a late 401 for an old token does not sign the new user out', async () => {
  await signInAs('a@example.test');
  const late = api('GET', '/api/designs');
  const request = next();
  signOut();
  await signInAs('b@example.test');
  request.resolve(answer(401, { error: 'sign in required' }));
  await assert.rejects(late, { stale: true });
  assert.equal(session.email, 'b@example.test');
  signOut();
});

test('a 401 for the current token still ends the session', async () => {
  await signInAs('a@example.test');
  const call = api('GET', '/api/designs');
  next().resolve(answer(401, { error: 'sign in required' }));
  await assert.rejects(call, { status: 401, stale: false });
  assert.equal(session.role, null);
});

test('TC-02: signing out clears the session, and later requests carry no token', async () => {
  await signInAs('a@example.test');
  signOut();
  assert.deepEqual(session, { role: null, email: null });
  const call = api('GET', '/api/health');
  const request = next();
  assert.equal(request.options.headers.Authorization, undefined);
  request.resolve(answer(200, {}));
  await call;
});

test('TC-02: each role has its own interface', () => {
  assert.deepEqual(Object.keys(roleViews), ['Customer', 'Administrator']);
  assert.notEqual(roleViews.Customer.title, roleViews.Administrator.title);
});

test('one request at a time: a second click while busy does nothing', async () => {
  const states = [];
  const busy = createBusy((on) => states.push(on));
  let release;
  let calls = 0;
  const work = () => new Promise((resolve) => { calls += 1; release = resolve; });
  const first = busy(work);
  await busy(work);
  assert.equal(calls, 1);
  release();
  await first;
  assert.deepEqual(states, [true, false]);
});
