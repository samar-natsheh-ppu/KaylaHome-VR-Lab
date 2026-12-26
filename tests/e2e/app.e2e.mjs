// System tests (KVR-21): the whole application from the user's side, following the SRS use cases, in desktop
// Chrome and in an emulated Meta Quest 2 (Meta IWER, hands only). The emulator is not a headset: it proves
// nothing about real hand tracking, physical scale or performance on a Quest 2.
//
// Needs Google Chrome and a throw-away PostgreSQL database whose name ends with _e2e_test:
//   E2E_DATABASE_URL=postgres://user:password@127.0.0.1:55432/kaylahome_lab_e2e_test npm run test:e2e
// The test starts the application itself on free ports and WIPES the project tables of that database.
//
// A scenario that needs a task which is not merged yet is reported as BLOCKED, never as passed.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import pg from '../../backend/node_modules/pg/lib/index.js';
import { PerspectiveCamera, Quaternion, Vector3 } from '../../frontend/node_modules/three/build/three.module.js';
import { createDatabase } from '../../backend/src/db.js';
import { migrate } from '../../backend/src/migrate.js';
import { createApp } from '../../backend/src/app.js';
import { createAuthService } from '../../backend/src/services/auth.service.js';
import { createUserRepository } from '../../backend/src/repositories/user.repository.js';
import { checkTestDatabaseUrl, assertSafeToReset, resetProjectTables } from '../../backend/test/safe-test-db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const databaseUrl = process.env.E2E_DATABASE_URL;
if (!databaseUrl) throw new Error('E2E_DATABASE_URL is not set');
const name = checkTestDatabaseUrl(databaseUrl, process.env.DATABASE_URL);
if (!name.endsWith('_e2e_test')) throw new Error(`refusing to run: database name "${name}" must end with "_e2e_test"`);

// ---------- Results ----------
const results = [];
function record(status, id, title, detail = '') {
  results.push(status);
  console.log(`${status.padEnd(7)} ${id.padEnd(7)} ${title}${detail ? `  [${detail}]` : ''}`);
}
// Runs one scenario. It returns true, or a string that says what was wrong.
async function scenario(id, title, run) {
  try {
    const answer = await run();
    if (answer === true) record('PASS', id, title);
    else record('FAIL', id, title, String(answer));
  } catch (err) {
    record('FAIL', id, title, err.message.split('\n')[0]);
  }
}
const blocked = (id, title, by) => record('BLOCKED', id, title, by);
const expect = (condition, detail) => (condition ? true : detail);

// ---------- Database and application ----------
const db = createDatabase(databaseUrl);
const pool = new pg.Pool({ connectionString: databaseUrl }); // plain SQL for the test's own checks and set-up
const sql = async (text, values) => (await pool.query(text, values)).rows;
await assertSafeToReset(pool, name, { developmentUrl: process.env.DATABASE_URL });
await resetProjectTables(pool);
await migrate(db.sequelize, path.join(here, '..', '..', 'database'));

// Passwords are made anew for every run; nothing secret is written in the file.
const password = `pw-${randomBytes(9).toString('base64url')}`;
const adminEmail = 'admin@example.test';
await createAuthService(createUserRepository(db), {}).ensureAdmin({ email: adminEmail, password });

const servers = [];
async function startApp(tokenTtlSeconds = 1800) {
  const config = { jwtSecret: randomBytes(32).toString('hex'), tokenTtlSeconds, admin: null };
  const server = createApp(db, config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  servers.push(server);
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}
const app = await startApp();
// The five entries of a new database. A scenario that fails half-way must not leave its own entries behind for
// the next one, so they are removed again here (with any design that uses them).
const seeded = (await sql('SELECT furniture_id FROM furniture')).map((row) => row.furniture_id);
async function restoreCatalog() {
  await sql(`DELETE FROM designs WHERE design_id IN
             (SELECT design_id FROM design_items WHERE NOT furniture_id = ANY($1::uuid[]))`, [seeded]);
  await sql('DELETE FROM furniture WHERE NOT furniture_id = ANY($1::uuid[])', [seeded]);
}

async function call(method, url, { token, body } = {}) {
  const res = await fetch(app.url + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const tokenFor = async (email) => (await call('POST', '/api/auth/login', { body: { email, password } })).body.accessToken;
const adminToken = await tokenFor(adminEmail);
await call('POST', '/api/auth/register', { body: { email: 'probe@example.test', password } });
// Is saving a design (KVR-17) part of this version? Without it the route does not exist.
const canSave = (await call('POST', '/api/designs', { token: await tokenFor('probe@example.test'), body: {} })).status !== 404;

// ---------- Browser ----------
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist'] });
const pageErrors = [];
async function openPage(url, { headset = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(err.message));
  // Answers such as 401 or 409 are part of the scenarios, so failed requests are not counted as errors.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pageErrors.push(m.text()); });
  if (headset) {
    await page.addInitScript({ path: path.join(here, '..', '..', 'node_modules', 'iwer', 'build', 'iwer.js') });
    await page.addInitScript(() => {
      const device = new window.IWER.XRDevice(window.IWER.metaQuest2);
      device.installRuntime({ forceInstall: true });
      window.__device = device;
      const request = navigator.xr.requestSession.bind(navigator.xr);
      navigator.xr.requestSession = async (...args) => { window.__session = await request(...args); return window.__session; };
    });
  }
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#account form');
  return page;
}
const wait = (page, ms = 600) => page.waitForTimeout(ms);
const account = (page) => page.locator('#account');
async function fillAccount(page, email, secret, button) {
  await account(page).locator('input[name=email]').fill(email);
  await account(page).locator('input[name=password]').fill(secret);
  await account(page).getByRole('button', { name: button }).click();
  await wait(page, 1200);
}
const signIn = (page, email) => fillAccount(page, email, password, 'Sign in');
const signOut = async (page) => { await account(page).getByRole('button', { name: 'Sign out' }).click(); await wait(page); };
const accountMessage = (page) => account(page).locator('p.msg').textContent();
const storage = (page) => page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie.length]);

// ---------- The planner on the desktop ----------
// The same camera as main.js, to find where a floor position appears on screen. The room sits 1.2 m back.
const camera = new PerspectiveCamera(60, 1280 / 720, 0.05, 50);
camera.position.set(2.6, 3.4, 2.4);
camera.lookAt(0.3, 0, -1.3);
camera.updateMatrixWorld();
async function click(page, x, z, y = 0) {
  const p = new Vector3(x, y, z - 1.2).project(camera);
  await page.mouse.click(((p.x + 1) / 2) * 1280, ((1 - p.y) / 2) * 720);
  await wait(page);
}
const pieces = (page) => page.locator('#layout li').allTextContents();
const info = (page) => page.locator('#info').textContent();
const catalogRows = (page) => page.locator('#catalog li');
async function choose(page, entry) {
  await catalogRows(page).filter({ hasText: entry }).getByRole('button', { name: 'Place' }).click();
  await wait(page, 300);
}
async function place(page, entry, x, z) { await choose(page, entry); await click(page, x, z); }
const button = (page, label) => page.getByRole('button', { name: label, exact: true });
const plain = (line) => line.replace(/^\d+\. /, '').replace(' (selected)', '');

// ======================================================================================================
console.log(`\nCustomer, desktop browser (saving a design: ${canSave ? 'available' : 'not merged'})`);
const email = `customer-${Date.now()}@example.test`;
const page = await openPage(app.url);
// The panel is hidden before sign-in, so the element is looked for directly, not by what is visible.
const canRemove = (await page.locator('#layout button').filter({ hasText: /^Remove$/ }).count()) > 0; // KVR-14

await scenario('TC-01', 'register, and a second account with the same address is refused', async () => {
  await fillAccount(page, email, password, 'Register');
  const first = await accountMessage(page);
  await fillAccount(page, email.toUpperCase(), password, 'Register');
  const second = await accountMessage(page);
  const rows = await sql('SELECT count(*)::int AS n FROM users WHERE email = $1', [email]);
  return expect(first === 'Account created. You can sign in now.' && second === 'this email is already registered' && rows[0].n === 1,
    `${first} | ${second} | ${rows[0].n}`);
});
await scenario('TC-02', 'wrong password refused; sign in opens the customer view; sign out clears it', async () => {
  await fillAccount(page, email, `${password}x`, 'Sign in');
  const wrong = await accountMessage(page);
  await signIn(page, email);
  const inside = await account(page).locator('h3').textContent();
  const planner = await page.locator('#layout').isVisible();
  await signOut(page);
  const out = (await account(page).locator('form').isVisible()) && !(await page.locator('#layout').isVisible()) && (await catalogRows(page).count()) === 0;
  return expect(wrong === 'wrong email or password' && inside === 'Customer area' && planner && out, `${wrong} | ${inside} | ${planner} | ${out}`);
});
await signIn(page, email);
await scenario('NT-01', 'signed in: nothing in localStorage, sessionStorage, cookies or the address bar', async () => {
  const kept = await storage(page);
  return expect(kept.join() === '0,0,0' && !page.url().includes('eyJ'), `${kept} ${page.url()}`);
});
await scenario('TC-03', 'the catalog comes from the database: a new entry appears after Refresh', async () => {
  const before = await catalogRows(page).count();
  const added = await call('POST', '/api/furniture', { token: adminToken, body: { name: 'Window seat', category: 'Seating', modelKey: 'armchair_01' } });
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  const after = await catalogRows(page).filter({ hasText: 'Window seat' }).count();
  await call('DELETE', `/api/furniture/${added.body.furnitureId}`, { token: adminToken });
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  return expect(before === 5 && after === 1 && (await catalogRows(page).count()) === 5, `${before} ${after}`);
});
await scenario('BR-07', 'a network failure is reported and the list on screen stays', async () => {
  await page.route('**/api/furniture', (route) => route.abort());
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  const said = await page.locator('#catalog p.msg').textContent();
  const rows = await catalogRows(page).count();
  await page.unroute('**/api/furniture');
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  return expect(said === 'cannot reach the server' && rows === 5 && (await page.locator('#catalog p.msg').textContent()) === '', `${said} ${rows}`);
});
await scenario('BR-07', 'an entry whose 3D model is missing is shown as unavailable, without "Place"', async () => {
  await sql(`INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m)
             VALUES ('Old sideboard', 'Storage', 'sideboard_99', 1, 0.4, 0.8)`);
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  const row = catalogRows(page).filter({ hasText: 'Old sideboard' });
  const ok = /unavailable/.test(await row.textContent()) && (await row.locator('button').count()) === 0;
  await sql("DELETE FROM furniture WHERE model_key = 'sideboard_99'");
  await button(page, 'Refresh catalog').click();
  await wait(page, 900);
  return expect(ok, 'not shown as unavailable');
});
await scenario('TC-07', 'place two chairs of one model and a sofa; a place through a wall is refused', async () => {
  await place(page, 'Armchair', -1.3, 0.5);
  await place(page, 'Armchair', 0.1, 0.5);
  await place(page, 'Three-seat sofa', 0.4, -0.9);
  const three = await pieces(page);
  await place(page, 'Three-seat sofa', -0.5, -1.75);
  const refused = await info(page);
  return expect(three.length === 3 && (await pieces(page)).length === 3 && refused === 'Not placed: it would go through a wall.', `${three} | ${refused}`);
});
await scenario('TC-08', 'move only the selected piece; a move through a wall keeps the old position', async () => {
  await choose(page, 'Armchair'); // ends the refused choice above by placing it
  await click(page, -1.3, -0.3);
  const before = await pieces(page);
  await click(page, 0.1, 0.5, 0.3);
  await click(page, -0.5, 0.9);
  const moved = await pieces(page);
  await click(page, -0.5, 0.9, 0.3);
  await click(page, -1.6, -1.7);
  const refused = await info(page);
  const kept = await pieces(page);
  const onlyOne = moved.filter((line, i) => plain(line) !== plain(before[i])).length === 1 && moved[1].includes('x -0.5');
  return expect(onlyOne && /^Not moved/.test(refused) && plain(kept[1]) === plain(moved[1]), `${moved} | ${refused}`);
});
await scenario('TC-09', 'Rotate turns only the selected piece by 15 degrees; without a selection it is disabled', async () => {
  const before = await pieces(page);
  const enabled = await button(page, 'Rotate 15°').isEnabled(); // the piece is still selected
  await button(page, 'Rotate 15°').click();
  await wait(page);
  const after = await pieces(page);
  await click(page, -1.2, 1.2); // moving ends the selection
  const disabled = await button(page, 'Rotate 15°').isDisabled();
  const changed = after.filter((line, i) => plain(line) !== plain(before[i])).length;
  return expect(enabled && changed === 1 && after[1].includes('turned 15°') && disabled, `${after} ${enabled} ${disabled}`);
});
if (canRemove) {
  await scenario('TC-10', 'Remove takes away only the selected one of two chairs; without a selection it is disabled', async () => {
    const before = await pieces(page);
    const off = await button(page, 'Remove').isDisabled();
    await click(page, -1.3, 0.5, 0.3);
    const marked = await pieces(page);
    const chosen = marked.findIndex((line) => line.endsWith('(selected)')); // whichever chair the click reached
    await button(page, 'Remove').click();
    await wait(page);
    const after = await pieces(page);
    const others = before.filter((_, i) => i !== chosen).map(plain).join('|');
    return expect(off && chosen >= 0 && /Armchair/.test(marked[chosen]) && after.map(plain).join('|') === others
      && (await button(page, 'Remove').isDisabled()), `selected ${chosen + 1}: ${before} -> ${after}`);
  });
} else {
  blocked('TC-10', 'Remove the selected piece', 'KVR-14 is not merged');
}
let saved = null;
if (canSave) {
  await scenario('TC-11', 'save the named room: the design and its pieces are stored; a blank name stores nothing', async () => {
    const count = async () => (await sql('SELECT count(*)::int AS n FROM designs JOIN users USING (user_id) WHERE email = $1', [email]))[0].n;
    await page.locator('#save input').fill('   ');
    await page.locator('#save button').click();
    await wait(page, 1500);
    const none = await count();
    const shown = await pieces(page);
    await page.locator('#save input').fill('System test room');
    await page.locator('#save button').click();
    await wait(page, 1500);
    const token = await tokenFor(email);
    const list = (await call('GET', '/api/designs', { token })).body;
    saved = list[0] && (await call('GET', `/api/designs/${list[0].designId}`, { token })).body;
    return expect(none === 0 && (await count()) === 1 && saved?.items.length === shown.length && shown.length > 0,
      `${none} ${list.length} ${saved?.items.length}/${shown.length}`);
  });
  await scenario('NT-05', 'after a restart of the server the saved IDs, positions and rotations are the same', async () => {
    const restarted = await startApp();
    const token = (await (await fetch(`${restarted.url}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    })).json()).accessToken;
    const again = await (await fetch(`${restarted.url}/api/designs/${saved.designId}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    return expect(JSON.stringify(again.items) === JSON.stringify(saved.items), 'items differ');
  });
  await scenario('XSS', 'markup in a design name is shown as text and never runs', async () => {
    const markup = '<img src=x onerror="window.__xss=1">';
    await page.locator('#save input').fill(markup);
    await page.locator('#save button').click();
    await wait(page, 1500);
    const said = await page.locator('#save').textContent();
    const ran = await page.evaluate(() => window.__xss);
    return expect(said.includes(markup) && (await page.locator('#side img').count()) === 0 && ran === undefined, `${said} ${ran}`);
  });
} else {
  blocked('TC-11', 'Save a new named design', 'KVR-17 is not merged');
  blocked('NT-05', 'Saved layout is the same after a restart', 'KVR-17 is not merged');
}
blocked('TC-12', 'List saved designs and open one in the room', 'KVR-18: no scenario yet, the screen did not exist (the read API is tested in backend/test)');
blocked('TC-13', 'Update a saved design', 'KVR-19: no scenario yet, the feature did not exist');
blocked('TC-14', 'Delete a saved design', 'KVR-20: no scenario yet, the feature did not exist');
await scenario('BR-02', 'after sign out another customer on the same page sees an empty room', async () => {
  await signOut(page);
  const other = `other-${Date.now()}@example.test`;
  await fillAccount(page, other, password, 'Register');
  await signIn(page, other);
  return expect((await pieces(page)).length === 0, `${await pieces(page)}`);
});

// ======================================================================================================
console.log('\nAdministrator, desktop browser');
const admin = await openPage(`${app.url}/admin.html`);
const row = (text) => admin.locator('#admin tbody tr').filter({ hasText: text });
const formWith = (label) => admin.locator('#admin form').filter({ has: admin.getByRole('button', { name: label }) });
async function addEntry(entryName) {
  const form = formWith('Add furniture');
  await form.locator('input[name=name]').fill(entryName);
  await form.locator('input[name=category]').fill('Seating');
  await form.locator('select[name=modelKey]').selectOption('armchair_01');
  await form.getByRole('button', { name: 'Add furniture' }).click();
  await wait(admin, 1200);
}
async function pressDelete(entryName, confirm) {
  admin.once('dialog', (dialog) => (confirm ? dialog.accept() : dialog.dismiss()));
  await row(entryName).getByRole('button', { name: 'Delete' }).click();
  await wait(admin, 1200);
}

await scenario('NT-02', 'a customer who opens the administrator page gets no catalog tools', async () => {
  await signIn(admin, email);
  const title = await account(admin).locator('h3').textContent();
  const hidden = !(await admin.locator('#admin table').isVisible());
  await signOut(admin);
  return expect(title === 'No access' && hidden, `${title} ${hidden}`);
});
await scenario('TC-02', 'the administrator signs in and sees the catalog; nothing is kept in the browser', async () => {
  await signIn(admin, adminEmail);
  return expect((await admin.locator('#admin tbody tr').count()) === 5 && (await storage(admin)).join() === '0,0,0', 'no table');
});
await scenario('TC-04', 'add an entry with an approved model', async () => {
  await addEntry('Reading chair');
  return expect((await row('Reading chair').count()) === 1, await formWith('Add furniture').locator('..').textContent());
});
await scenario('TC-05', 'edit the name of an entry', async () => {
  await row('Reading chair').getByRole('button', { name: 'Edit' }).click();
  const form = formWith('Save changes');
  await form.locator('input[name=name]').fill('Window chair');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await wait(admin, 1200);
  return expect((await row('Window chair').count()) === 1 && (await row('Reading chair').count()) === 0, 'name not changed');
});
await scenario('TC-06', 'delete an unused entry only after confirming', async () => {
  await pressDelete('Window chair', false);
  const stayed = (await row('Window chair').count()) === 1;
  await pressDelete('Window chair', true);
  return expect(stayed && (await row('Window chair').count()) === 0, `stayed after cancel: ${stayed}`);
});
await scenario('TC-06', 'an entry used in a saved design cannot be deleted, and its model cannot change (TC-05)', async () => {
  await addEntry('Used chair');
  const [used] = await sql("SELECT furniture_id FROM furniture WHERE name = 'Used chair'");
  const [design] = await sql(`INSERT INTO designs (user_id, name) SELECT user_id, 'uses it' FROM users WHERE email = $1
                              RETURNING design_id`, [email]);
  await sql('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)',
    [design.design_id, used.furniture_id]);
  await pressDelete('Used chair', true);
  const refusedDelete = await admin.locator('#admin').textContent();
  await row('Used chair').getByRole('button', { name: 'Edit' }).click();
  const form = formWith('Save changes');
  await form.locator('select[name=modelKey]').selectOption('tv_unit_01');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await wait(admin, 1200);
  const refusedModel = await admin.locator('#admin').textContent();
  const [after] = await sql('SELECT model_key FROM furniture WHERE furniture_id = $1', [used.furniture_id]);
  await sql('DELETE FROM designs WHERE design_id = $1', [design.design_id]);
  await sql('DELETE FROM furniture WHERE furniture_id = $1', [used.furniture_id]);
  return expect(refusedDelete.includes('this entry is used in a saved design and cannot be deleted')
    && refusedModel.includes('its model cannot change') && after?.model_key === 'armchair_01', `${after?.model_key}`);
});
await scenario('XSS', 'markup in a furniture name is shown as text on both pages and never runs', async () => {
  const markup = '<img src=x onerror="window.__xss=1">';
  await addEntry(markup);
  const onAdmin = (await row(markup).count()) === 1 && (await admin.locator('#admin img').count()) === 0;
  const viewer = await openPage(app.url);
  await signIn(viewer, email);
  const onPlanner = (await catalogRows(viewer).filter({ hasText: markup }).count()) === 1 && (await viewer.locator('#side img').count()) === 0;
  await place(viewer, markup, 0, 0.3);
  const inLayout = (await pieces(viewer)).some((line) => line.includes(markup));
  const ran = (await admin.evaluate(() => window.__xss)) ?? (await viewer.evaluate(() => window.__xss));
  await viewer.context().close();
  return expect(onAdmin && onPlanner && inLayout && ran === undefined, `${onAdmin} ${onPlanner} ${inLayout} ${ran}`);
});
await scenario('NT-02', 'the administrator has no planner tools and no saved designs', async () => {
  const viewer = await openPage(app.url);
  await signIn(viewer, adminEmail);
  const noTools = !(await viewer.locator('#layout').isVisible()) && (await viewer.getByRole('button', { name: 'Place' }).count()) === 0;
  await viewer.context().close();
  const api = await call('GET', '/api/designs', { token: adminToken });
  return expect(noTools && api.status === 403, `${noTools} ${api.status}`);
});

// ======================================================================================================
await restoreCatalog();
console.log('\nExpired session');
await scenario('TC-02', 'after the token expires the next request asks to sign in again', async () => {
  const short = await startApp(5);
  const tab = await openPage(short.url);
  await signIn(tab, email);
  await place(tab, 'Armchair', -1.3, 0.5);
  await wait(tab, 5500);
  await button(tab, 'Refresh catalog').click();
  await wait(tab, 1200);
  const asked = (await account(tab).locator('form').isVisible()) && (await catalogRows(tab).count()) === 0;
  const someoneElse = `after-expiry-${Date.now()}@example.test`;
  await fillAccount(tab, someoneElse, password, 'Register');
  await signIn(tab, someoneElse);
  const empty = (await pieces(tab)).length === 0;
  await tab.context().close();
  return expect(asked && empty, `asked: ${asked}, empty for another account: ${empty}`);
});
if (canSave) {
  await scenario('BR-07', 'a save with an expired token fails, and signing in again brings the same room back', async () => {
    const short = await startApp(5);
    const tab = await openPage(short.url);
    await signIn(tab, email);
    await place(tab, 'Armchair', -1.3, 0.5);
    await wait(tab, 5500);
    await tab.locator('#save input').fill('Expired');
    await tab.locator('#save button').click();
    await wait(tab, 1500);
    const asked = await account(tab).locator('form').isVisible();
    await signIn(tab, email);
    const kept = (await pieces(tab)).length;
    await tab.context().close();
    return expect(asked && kept === 1, `asked: ${asked}, pieces kept: ${kept}`);
  });
} else {
  blocked('BR-07', 'Keep the room when a save meets an expired token', 'KVR-17 is not merged');
}

// ======================================================================================================
console.log('\nEmulated Meta Quest 2 (IWER, hands only): not headset evidence');
const vr = await openPage(app.url, { headset: true });
const vrEmail = `vr-${Date.now()}@example.test`;
await fillAccount(vr, vrEmail, password, 'Register');
await signIn(vr, vrEmail);
const names = await catalogRows(vr).filter({ has: vr.locator('button') }).locator('strong').allTextContents();
await vr.evaluate(() => {
  const device = window.__device;
  device.primaryInputMode = 'hand';
  for (const side of ['left', 'right']) {
    if (device.hands[side]) device.hands[side].connected = true;
    if (device.controllers[side]) device.controllers[side].connected = false;
  }
});
async function enterVr() {
  await vr.getByRole('button', { name: 'ENTER VR' }).click();
  await wait(vr, 1500);
}
// Points a hand at a place in the scene (the hand starts in front of the user's chest).
async function aim(to, side = 'right') {
  const from = new Vector3(side === 'right' ? 0.2 : -0.2, 1.1, -0.2);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), new Vector3(...to).sub(from).normalize());
  await vr.evaluate(({ position, rotation, hand }) => {
    window.__device.hands[hand].position.set(...position);
    window.__device.hands[hand].quaternion.set(...rotation);
  }, { position: from.toArray(), rotation: [turn.x, turn.y, turn.z, turn.w], hand: side });
  await wait(vr, 300);
}
async function pinch(side = 'right') {
  await vr.evaluate((hand) => window.__device.hands[hand].setPinchValueImmediate(1), side);
  await wait(vr, 400);
  await vr.evaluate((hand) => window.__device.hands[hand].setPinchValueImmediate(0), side);
  await wait(vr, 700);
}
const act = async (to, side) => { await aim(to, side); await pinch(side); };
// The VR menu stands at (1.1, 1.45, -0.9), turned by -0.7 rad (xr-menu.js).
const menuPoint = (x, y) => new Vector3(x, y, 0).applyAxisAngle(new Vector3(0, 1, 0), -0.7).add(new Vector3(1.1, 1.45, -0.9)).toArray();
const catalogButton = (entry) => menuPoint(-0.18, -names.indexOf(entry) * 0.095);
const ROTATE = menuPoint(-0.18, 0.31);
const REMOVE = menuPoint(-0.18, 0.405);
const SAVE = menuPoint(0.18, 0.31);
const floor = (x, z) => [x, 0, z - 1.2];

await scenario('VR', 'an immersive session starts with hands', async () => {
  await enterVr();
  return expect(names.length === 5 && (await vr.evaluate(() => Boolean(window.__session))), `${names}`);
});
await scenario('TC-07', 'pinch: choose in the VR menu, then pinch the floor; two chairs', async () => {
  await act(catalogButton('Armchair'));
  await act(floor(-1.3, 0.5));
  await act(catalogButton('Armchair'));
  await act(floor(0.2, 0.5));
  return expect((await pieces(vr)).length === 2, `${await pieces(vr)}`);
});
await scenario('VR', 'a pinch on the grey Rotate button never reaches the floor behind it', async () => {
  await act(catalogButton('Coffee table'));
  const before = await pieces(vr);
  await act(ROTATE);
  const nothing = (await pieces(vr)).join() === before.join() && /^Not rotated/.test(await info(vr));
  await act(floor(-1, 1.2)); // the choice was kept
  return expect(nothing && (await pieces(vr)).length === 3, `${await info(vr)} ${await pieces(vr)}`);
});
await scenario('TC-08', 'pinch a piece, then pinch its new spot', async () => {
  await act([0.2, 0.25, -0.7]);
  const selected = (await pieces(vr))[1].endsWith('(selected)');
  await act(floor(0.9, 0.8));
  return expect(selected && (await info(vr)) === 'Moved.' && (await pieces(vr))[1].includes('x 0.9'), `${await pieces(vr)}`);
});
await scenario('TC-09', 'pinch a piece, then the Rotate button', async () => {
  await act([0.9, 0.25, -0.4]);
  await act(ROTATE, 'left');
  return expect((await pieces(vr))[1].includes('turned 15°'), `${await pieces(vr)}`);
});
if (canRemove) {
  await scenario('TC-10', 'pinch Remove: only the selected piece goes; the grey button does nothing afterwards', async () => {
    const before = await pieces(vr);
    await act(REMOVE);
    const after = await pieces(vr);
    await act(REMOVE);
    return expect(after.length === before.length - 1 && (await pieces(vr)).join() === after.join(), `${before} -> ${after}`);
  });
} else {
  blocked('TC-10', 'Remove in VR', 'KVR-14 is not merged');
}
await scenario('VR', 'a hand that is not tracked cannot act; the same pinch works when it is tracked again', async () => {
  await act(catalogButton('Floor lamp')); // something is waiting for a floor pinch
  const before = (await pieces(vr)).length;
  await aim(floor(0, 0.9));
  await vr.evaluate(() => { window.__device.hands.right.connected = false; });
  await wait(vr, 400);
  await pinch('right');
  const ignored = (await pieces(vr)).length === before;
  await vr.evaluate(() => { window.__device.hands.right.connected = true; });
  await wait(vr, 600);
  await act(floor(0, 0.9));
  return expect(ignored && (await pieces(vr)).length === before + 1, `ignored: ${ignored}, ${await pieces(vr)}`);
});
if (canSave) {
  await scenario('TC-11', 'pinch Save in VR: the room is stored under the customer', async () => {
    const shown = (await pieces(vr)).length;
    await act(SAVE);
    await wait(vr, 1000);
    const token = await tokenFor(vrEmail);
    const [latest] = (await call('GET', '/api/designs', { token })).body;
    const design = latest && (await call('GET', `/api/designs/${latest.designId}`, { token })).body;
    return expect(design?.items.length === shown, `${design?.items.length}/${shown}`);
  });
} else {
  blocked('TC-11', 'Save in VR', 'KVR-17 is not merged');
}
await scenario('VR', 'leaving VR keeps the room; VR can be entered again; sign out clears the room', async () => {
  const before = await pieces(vr);
  await vr.evaluate(() => window.__session.end());
  await wait(vr, 900);
  const kept = (await pieces(vr)).length === before.length;
  await vr.evaluate(() => { window.__ended = window.__session; });
  await enterVr();
  const again = await vr.evaluate(() => window.__session !== window.__ended);
  await vr.evaluate(() => window.__session.end());
  await wait(vr, 900);
  await signOut(vr);
  return expect(kept && again && (await pieces(vr)).length === 0, `${kept} ${again}`);
});

// ======================================================================================================
console.log('\nNFR-03 read times on THIS computer only (not the demo network or a cloud deployment)');
await scenario('NT-03', '10 catalog entries and a 20-piece design: at least 19 of 20 reads within 2 s', async () => {
  for (let i = 1; i <= 5; i++) {
    await call('POST', '/api/furniture', { token: adminToken, body: { name: `Extra ${i}`, category: 'Seating', modelKey: 'armchair_01' } });
  }
  const token = await tokenFor(email);
  const [design] = await sql(`INSERT INTO designs (user_id, name) SELECT user_id, 'twenty pieces' FROM users WHERE email = $1
                              RETURNING design_id`, [email]);
  const [chair] = await sql("SELECT furniture_id FROM furniture WHERE name = 'Extra 1'");
  for (let i = 0; i < 20; i++) {
    await sql('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)',
      [design.design_id, chair.furniture_id]);
  }
  let ok = (await call('GET', '/api/furniture', { token })).body.length === 10;
  for (const url of ['/api/furniture', '/api/designs', `/api/designs/${design.design_id}`]) {
    const times = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      const res = await fetch(app.url + url, { headers: { Authorization: `Bearer ${token}` } });
      await res.text();
      ok &&= res.status === 200;
      times.push(performance.now() - start);
    }
    const within = times.filter((t) => t <= 2000).length;
    const sorted = [...times].sort((a, b) => a - b);
    console.log(`        ${url.replace(design.design_id, '{id}')}: ${within}/20 within 2 s, median ${sorted[10].toFixed(1)} ms, max ${sorted[19].toFixed(1)} ms`);
    ok &&= within >= 19;
  }
  return expect(ok, 'too slow or wrong answer');
});

await scenario('PAGES', 'no script error on any page', async () => expect(pageErrors.length === 0, pageErrors.slice(0, 3).join(' | ')));

await browser.close();
for (const server of servers) { server.closeAllConnections(); server.close(); }
await db.close();
await pool.end();
const count = (status) => results.filter((r) => r === status).length;
console.log(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('BLOCKED')} blocked`);
process.exitCode = count('FAIL') ? 1 : 0;
