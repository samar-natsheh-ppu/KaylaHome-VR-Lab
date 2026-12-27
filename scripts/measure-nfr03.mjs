// NFR-03: with 10 catalog entries and 20 placed instances, 19 of 20 catalog and saved-design reads finish
// within 2 seconds. Usage:  node scripts/measure-nfr03.mjs https://your-app.onrender.com
//
// The script registers its own customer, saves one design with 20 pieces and times 20 reads of the catalog,
// the design list and that design. If the catalog has fewer than 10 entries it needs the administrator, in
// NFR03_ADMIN_EMAIL and NFR03_ADMIN_PASSWORD, to add temporary entries (removed again at the end).
// Exit code: 0 target met, 1 target missed, 2 the measurement could not be made.
import { randomBytes, randomUUID } from 'node:crypto';

const LIMIT_MS = 2000;
const READS = 20;
const NEEDED = 19;

class Unmet extends Error {}

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
let origin;
try { origin = new URL(base); } catch {
  console.error('usage: node scripts/measure-nfr03.mjs <base URL>');
  process.exit(2);
}
const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
if (!local && origin.protocol !== 'https:') {
  console.error('refusing to send a password over plain HTTP: use an https:// address');
  process.exit(2);
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(90000), // a sleeping free service needs about a minute to wake
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: json };
}
async function expectStatus(status, method, path, options) {
  const res = await call(method, path, options);
  if (res.status !== status) throw new Unmet(`${method} ${path} answered HTTP ${res.status} (${res.body?.error ?? 'no message'})`);
  return res.body;
}
async function signIn(email, password) {
  return (await expectStatus(200, 'POST', '/api/auth/login', { body: { email, password } })).accessToken;
}

const temporary = [];
let adminToken = null;
let token = null;
let designId = null;
let met = true;

try {
  console.log(`NFR-03 measurement of ${base}, ${new Date().toISOString()}`);
  console.log(local
    ? 'LOCAL ADDRESS: these numbers are NOT evidence for the deployed application or the demo network.'
    : 'Write down the network and the computer you measured from; the numbers are valid only for them.');
  const started = performance.now();
  await expectStatus(200, 'GET', '/api/health');
  console.log(`warm-up (health check, not counted): ${(performance.now() - started).toFixed(0)} ms`);

  const email = `nfr03-${Date.now()}@example.test`;
  const password = `pw-${randomBytes(12).toString('base64url')}`; // used once, never printed
  await expectStatus(201, 'POST', '/api/auth/register', { body: { email, password } });
  token = await signIn(email, password);
  console.log(`test account: ${email}`);

  let catalog = await expectStatus(200, 'GET', '/api/furniture', { token });
  if (!catalog.length) throw new Unmet('the catalog is empty');
  if (catalog.length < 10) {
    const { NFR03_ADMIN_EMAIL: adminEmail, NFR03_ADMIN_PASSWORD: adminPassword } = process.env;
    if (!adminEmail || !adminPassword) {
      throw new Unmet(`the catalog has ${catalog.length} entries, NFR-03 needs 10: set NFR03_ADMIN_EMAIL and NFR03_ADMIN_PASSWORD`);
    }
    adminToken = await signIn(adminEmail, adminPassword);
    for (let i = catalog.length; i < 10; i++) {
      const entry = await expectStatus(201, 'POST', '/api/furniture',
        { token: adminToken, body: { name: `NFR03 temporary ${i + 1}`, category: 'Seating', modelKey: 'armchair_01' } });
      temporary.push(entry.furnitureId);
    }
    catalog = await expectStatus(200, 'GET', '/api/furniture', { token });
  }

  // 20 pieces of the smallest model that is not temporary, on a 5 by 4 grid inside the room.
  const [small] = catalog.filter((e) => !temporary.includes(e.furnitureId))
    .sort((a, b) => a.widthM * a.depthM - b.widthM * b.depthM);
  if (!small) throw new Unmet('there is no catalog entry to place');
  const items = Array.from({ length: 20 }, (_, i) => ({
    itemId: randomUUID(), furnitureId: small.furnitureId,
    posX: -1.6 + (i % 5) * 0.8, posZ: -1.2 + Math.floor(i / 5) * 0.8, yawDeg: 0,
  }));
  designId = (await expectStatus(201, 'POST', '/api/designs', { token, body: { name: 'NFR-03 measurement', items } })).designId;
  console.log(`catalog entries: ${catalog.length}, placed instances in the saved design: ${items.length}\n`);

  const reads = [
    ['GET /api/furniture', '/api/furniture', (body) => body.length >= 10],
    ['GET /api/designs', '/api/designs', (body) => body.length >= 1],
    ['GET /api/designs/{id}', `/api/designs/${designId}`, (body) => body.items.length === 20],
  ];
  for (const [label, path, complete] of reads) {
    const times = [];
    let within = 0;
    for (let i = 0; i < READS; i++) {
      const before = performance.now();
      let ok = false;
      try {
        const res = await call('GET', path, { token });
        ok = res.status === 200 && complete(res.body);
      } catch { /* a read that failed does not count as finished in time */ }
      const time = performance.now() - before;
      times.push(`${time.toFixed(1)}${ok ? '' : ' (failed)'}`);
      if (ok && time <= LIMIT_MS) within += 1;
    }
    console.log(`${label}  [ms] ${times.join(', ')}`);
    console.log(`  ${within}/${READS} within ${LIMIT_MS} ms: ${within >= NEEDED ? 'target met' : 'TARGET MISSED'}`);
    met &&= within >= NEEDED;
  }
  console.log(`\nResult: ${met ? 'NFR-03 read target met' : 'NFR-03 read target NOT met'}${local ? ' (local run only)' : ''}`);
  process.exitCode = met ? 0 : 1;
} catch (err) {
  console.error(`not measured: ${err instanceof Unmet ? err.message : `${err.cause?.code ?? err.name}: ${err.message}`}`);
  process.exitCode = 2;
} finally {
  // Clean up what can be removed. There is no API to delete an account.
  if (designId) {
    const res = await call('DELETE', `/api/designs/${designId}`, { token }).catch(() => ({ status: 0 }));
    if (res.status !== 204) console.log(`the measurement design stays in the database (delete answered HTTP ${res.status})`);
  }
  for (const id of temporary) {
    const res = await call('DELETE', `/api/furniture/${id}`, { token: adminToken }).catch(() => ({ status: 0 }));
    if (res.status !== 204) console.log(`temporary catalog entry ${id} was not removed (HTTP ${res.status})`);
  }
}
