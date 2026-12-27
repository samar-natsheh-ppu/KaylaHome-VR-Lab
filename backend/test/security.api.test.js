// Security through the running API (NFR-01, NFR-02, BR-02): tokens, roles, ownership, hostile input and
// what leaves the server in answers and logs.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createToken } from '../src/security/jwt.js';
import { startTestApp, testConfig } from './helpers.js';

const PASSWORD = 'long enough 12';
const NOBODY = '00000000-0000-4000-8000-000000000000';
let app;
let ann;
let ben;
let admin;
let annId;
let benDesign;

before(async () => {
  app = await startTestApp({ ...testConfig(), authLimits: { loginLimit: 1000, loginIpLimit: 1000 } });
  ann = await app.signIn('ann@example.test');
  ben = await app.signIn('ben@example.test');
  admin = await app.signInAdmin();
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  annId = rows[0].user_id;
  const sofa = (await app.request('GET', '/api/furniture', { token: ann })).body.find((f) => f.modelKey === 'sofa_01');
  benDesign = await app.useInDesign(sofa.furnitureId);
  await app.pool.query("UPDATE designs SET user_id = (SELECT user_id FROM users WHERE email = 'ben@example.test') WHERE design_id = $1", [benDesign]);
});
after(() => app.stop());

const PROTECTED = [
  ['GET', '/api/furniture'], ['POST', '/api/furniture'], ['PUT', `/api/furniture/${NOBODY}`], ['DELETE', `/api/furniture/${NOBODY}`],
  ['GET', '/api/designs'], ['POST', '/api/designs'], ['GET', `/api/designs/${NOBODY}`],
  ['PUT', `/api/designs/${NOBODY}`], ['DELETE', `/api/designs/${NOBODY}`],
];
const catalogSize = async () => (await app.pool.query('SELECT count(*)::int AS n FROM furniture')).rows[0].n;

test('NT-01: expired, forged, unsigned and badly sent tokens are 401 on every protected route', async () => {
  const secret = app.config.jwtSecret;
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  const claims = { sub: annId, role: 'Administrator' };
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const [head, , signature] = ann.split('.');
  const bad = {
    expired: `Bearer ${createToken(claims, secret, 60, hourAgo)}`,
    'signed with another secret': `Bearer ${createToken(claims, 'f'.repeat(16) + '0123456789abcdef', 60)}`,
    unsigned: `Bearer ${part({ alg: 'none', typ: 'JWT' })}.${part({ ...claims, exp: 9999999999 })}.`,
    'role changed after signing': `Bearer ${head}.${part({ ...claims, exp: 9999999999 })}.${signature}`,
    'without the Bearer word': admin,
    'another scheme': `Basic ${admin}`,
  };
  for (const [method, url] of PROTECTED) {
    for (const [name, authorization] of Object.entries(bad)) {
      const res = await app.request(method, url, { headers: { Authorization: authorization } });
      assert.equal(res.status, 401, `${method} ${url} with a token ${name}`);
      assert.deepEqual(res.body, { error: 'sign in required' });
    }
  }
});

test('NT-02: each route answers by role: no token 401, the wrong role 403, and nothing changes', async () => {
  const before = await catalogSize();
  const entry = { name: 'Mine', category: 'Seating', modelKey: 'armchair_01' };
  const sofa = (await app.request('GET', '/api/furniture', { token: admin })).body.find((f) => f.modelKey === 'sofa_01');
  const matrix = [
    // method, url, body, customer, administrator
    ['POST', '/api/furniture', entry, 403, null],
    ['PUT', `/api/furniture/${sofa.furnitureId}`, entry, 403, null],
    ['DELETE', `/api/furniture/${sofa.furnitureId}`, undefined, 403, null],
    ['GET', '/api/furniture', undefined, 200, 200],
    ['GET', '/api/designs', undefined, 200, 403],
    ['POST', '/api/designs', { name: 'x', items: 'none' }, 400, 403], // the customer gets as far as the input check
    ['GET', `/api/designs/${benDesign}`, undefined, 404, 403],
    ['PUT', `/api/designs/${benDesign}`, { name: 'taken', items: [] }, 404, 403],
    ['DELETE', `/api/designs/${benDesign}`, undefined, 404, 403],
  ];
  for (const [method, url, body, customer, administrator] of matrix) {
    assert.equal((await app.request(method, url, { body })).status, 401, `${method} ${url} signed out`);
    assert.equal((await app.request(method, url, { body, token: ann })).status, customer, `${method} ${url} as customer`);
    if (administrator) assert.equal((await app.request(method, url, { body, token: admin })).status, administrator, `${method} ${url} as administrator`);
  }
  assert.equal(await catalogSize(), before);
  assert.equal((await app.request('GET', `/api/designs/${benDesign}`, { token: ben })).status, 200); // the owner still reads it
});

test('BR-02: an owner named by the client is ignored; only the token decides', async () => {
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ben@example.test'");
  const benId = rows[0].user_id;
  for (const url of [`/api/designs?userId=${benId}`, `/api/designs?user_id=${benId}&owner=${benId}`]) {
    const res = await app.request('GET', url, { token: ann, headers: { 'X-User-Id': benId } });
    assert.deepEqual([res.status, res.body], [200, []], url);
  }
  const one = await app.request('GET', `/api/designs/${benDesign}?userId=${benId}`, { token: ann });
  assert.deepEqual([one.status, one.body], [404, { error: 'design not found' }]);
});

test('SQL text in any input stays plain data: nothing is bypassed or destroyed', async () => {
  const attacks = ["' OR '1'='1", "'; DROP TABLE users; --", "x' UNION SELECT password_hash FROM users --"];
  for (const attack of attacks) {
    const login = await app.request('POST', '/api/auth/login', { body: { email: 'ann@example.test', password: `${attack} padding` } });
    assert.equal(login.status, 401, attack);
    const byEmail = await app.request('POST', '/api/auth/login', { body: { email: attack, password: PASSWORD } });
    assert.equal(byEmail.status, 401, attack);
    for (const url of [`/api/designs/${encodeURIComponent(attack)}`, `/api/designs/${benDesign}${encodeURIComponent("' OR '1'='1")}`]) {
      assert.equal((await app.request('GET', url, { token: ann })).status, 404, url);
      assert.equal((await app.request('PUT', url, { token: ann, body: { name: attack, items: [] } })).status, 404, url);
      assert.equal((await app.request('DELETE', url, { token: ann })).status, 404, url);
    }
    assert.equal((await app.request('DELETE', `/api/furniture/${encodeURIComponent(attack)}`, { token: admin })).status, 404);
  }
  const name = "Chair'; DROP TABLE furniture; --";
  const added = await app.request('POST', '/api/furniture', { token: admin, body: { name, category: "O'Brien", modelKey: 'armchair_01' } });
  assert.equal(added.status, 201);
  const listed = (await app.request('GET', '/api/furniture', { token: ann })).body;
  assert.deepEqual(listed.filter((f) => f.furnitureId === added.body.furnitureId).map((f) => [f.name, f.category]), [[name, "O'Brien"]]);
  const { rows } = await app.pool.query('SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM furniture)::int AS furniture');
  assert.ok(rows[0].users >= 3 && rows[0].furniture === 6, JSON.stringify(rows[0]));
  await app.request('DELETE', `/api/furniture/${added.body.furnitureId}`, { token: admin });
});

test('a design name with SQL or markup is stored as plain text, for its owner only', async () => {
  const names = ["Room'; DROP TABLE designs; --", '<img src=x onerror="alert(1)">'];
  for (const name of names) {
    const saved = await app.request('POST', '/api/designs', { token: ann, body: { name, items: [] } });
    assert.equal(saved.status, 201, name);
    assert.equal((await app.request('GET', `/api/designs/${saved.body.designId}`, { token: ann })).body.name, name);
    assert.equal((await app.request('GET', `/api/designs/${saved.body.designId}`, { token: ben })).status, 404);
  }
  const listed = (await app.request('GET', '/api/designs', { token: ann })).body.map((d) => d.name);
  assert.deepEqual(listed.sort(), [...names].sort());
});

test('markup in a name is returned unchanged, as JSON data only', async () => {
  const name = '<img src=x onerror="alert(1)">';
  const added = await app.request('POST', '/api/furniture', { token: admin, body: { name, category: '<b>', modelKey: 'armchair_01' } });
  assert.equal(added.status, 201);
  const res = await fetch(`${app.base}/api/furniture`, { headers: { Authorization: `Bearer ${ann}` } });
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.ok((await res.json()).some((f) => f.name === name));
  await app.request('DELETE', `/api/furniture/${added.body.furnitureId}`, { token: admin });
});

test('bodies of the wrong kind or too large are refused without creating anything', async () => {
  const users = async () => (await app.pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
  const before = await users();
  const text = await app.request('POST', '/api/auth/register', {
    raw: JSON.stringify({ email: 'text@example.test', password: PASSWORD }), headers: { 'Content-Type': 'text/plain' } });
  assert.equal(text.status, 400);
  const huge = await app.request('POST', '/api/auth/register', {
    body: { email: 'huge@example.test', password: PASSWORD, padding: 'x'.repeat(120_000) } });
  assert.deepEqual([huge.status, huge.body], [413, { error: 'invalid request body' }]);
  for (const body of [[], { email: ['a@example.test'], password: PASSWORD }, { email: 'o@example.test', password: { length: 20 } }]) {
    assert.equal((await app.request('POST', '/api/auth/register', { body })).status, 400, JSON.stringify(body));
  }
  assert.equal(await users(), before);
});

test('an unexpected failure is a plain 500: no internal message, stack or header about the server', async () => {
  const boom = async () => { throw new Error('secret internal detail: table furniture at 10.0.0.5'); };
  const db = { sequelize: { authenticate: boom }, models: { Furniture: { findAll: boom }, Design: {}, DesignItem: {}, User: {} } };
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  const server = createApp(db, app.config).listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/furniture`, { headers: { Authorization: `Bearer ${ann}` } });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'server error' });
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(logged.some((line) => line.includes('unexpected error'))); // the team can still see what happened
    assert.ok(!logged.join(' ').includes(ann)); // and the token is not in the log
  } finally {
    console.error = original;
    server.close();
  }
});

test('NT-01: passwords, hashes and tokens never appear in logs or in answers that do not need them', async () => {
  const secrets = ['register-secret-pw-77', 'wrong-secret-pw-88', 'broken-secret-pw-99'];
  const logged = [];
  const originals = {};
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    originals[level] = console[level];
    console[level] = (...args) => logged.push(args.map(String).join(' '));
  }
  let answers;
  let token;
  let withoutToken; // every answer except the sign-in, which must hand out the token
  try {
    const email = 'logs@example.test';
    const register = await app.request('POST', '/api/auth/register', { body: { email, password: secrets[0] } });
    const login = await app.request('POST', '/api/auth/login', { body: { email, password: secrets[0] } });
    token = login.body.accessToken;
    const wrong = await app.request('POST', '/api/auth/login', { body: { email, password: secrets[1] } });
    const broken = await app.request('POST', '/api/auth/login', { raw: `{"password":"${secrets[2]}",` });
    const again = await app.request('POST', '/api/auth/register', { body: { email, password: secrets[1] } });
    answers = JSON.stringify([register, login, wrong, broken, again]);
    withoutToken = JSON.stringify([register, wrong, broken, again]);
  } finally {
    Object.assign(console, originals);
  }
  const { rows } = await app.pool.query("SELECT password_hash FROM users WHERE email = 'logs@example.test'");
  for (const secret of [...secrets, rows[0].password_hash]) {
    assert.ok(!logged.join('\n').includes(secret), 'found in the log');
    assert.ok(!answers.includes(secret), 'found in an answer');
  }
  assert.ok(!logged.join('\n').includes(token));
  assert.ok(!withoutToken.includes(token), 'the token is in an answer that does not need it');
});
