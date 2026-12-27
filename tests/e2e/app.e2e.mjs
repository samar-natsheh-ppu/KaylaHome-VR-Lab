// System tests (KVR-21): the whole application from the user's side, following the SRS use cases, in desktop
// Chrome and in an emulated Meta Quest 2 (Meta IWER, hands only). The emulator is not a headset: it proves
// nothing about real hand tracking, physical scale or performance on a Quest 2.
//
// Needs Google Chrome and a throw-away PostgreSQL database whose name ends with _e2e_test:
//   E2E_DATABASE_URL=postgres://user:password@127.0.0.1:55432/kaylahome_lab_e2e_test npm run test:e2e
// The test starts the application itself on free ports and WIPES the project tables of that database.
//
// Every scenario is reported as PASS or FAIL. A feature that is missing makes its scenario FAIL.
import { randomBytes, randomUUID } from 'node:crypto';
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
  return { server, config, url: `http://127.0.0.1:${server.address().port}` };
}
// Stops a server and starts it again on the same port, with a new database connection. The token secret is the
// same, as it is for a real restart with the same settings, so open pages stay signed in.
const connections = [];
async function restartApp(running) {
  const { port } = running.server.address();
  running.server.closeAllConnections();
  await new Promise((resolve) => running.server.close(resolve));
  const connection = createDatabase(databaseUrl);
  connections.push(connection);
  const server = createApp(connection, running.config).listen(port, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  servers.push(server);
  running.server = server;
  // The test's own HTTP client may still hold a connection to the old server; let it notice that it was closed.
  await new Promise((resolve) => setTimeout(resolve, 500));
  return running;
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
// ---------- Browser ----------
// Direct3D exists only on Windows; elsewhere Chrome picks its own graphics backend.
const software = process.platform !== 'win32';
const graphics = software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11'];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...graphics, '--enable-webgl', '--ignore-gpu-blocklist'] });
const pageErrors = [];
async function openPage(url, { headset = false } = {}) {
  // Without a graphics card (Linux, CI) the processor draws every frame, and the page becomes too slow to answer.
  // Fewer pixels and no edge smoothing fix that. Clicks are in CSS pixels and pinches in metres, so they do not change.
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: software ? 0.25 : 1 });
  if (software) {
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, options) {
        return getContext.call(this, kind, kind.startsWith('webgl') ? { ...options, antialias: false } : options);
      };
    });
  }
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
// A pause, then a few drawn frames: the page reads hand input and shows answers only when it draws, and a computer
// without a graphics card draws slowly, so there the pause is also longer.
async function wait(page, ms = 600) {
  await page.waitForTimeout(software ? ms * 2 : ms);
  await page.evaluate(() => new Promise((done) => {
    let left = 3;
    const next = () => (left-- ? requestAnimationFrame(next) : done());
    requestAnimationFrame(next);
  }));
}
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
// The room as a set of lines: a saved design lists its pieces by ID, not in the order they were placed.
const room = async (page) => (await pieces(page)).map(plain).sort().join(' | ');
const designRow = (page, designName) => page.locator('#designs li').filter({ has: page.getByText(designName, { exact: true }) });
const listed = async (page) => (await page.locator('#designs li strong').allTextContents()).sort();
async function refreshDesigns(page) { await button(page, 'Refresh designs').click(); await wait(page, 900); }
async function openDesign(page, designName) {
  await designRow(page, designName).getByRole('button', { name: 'Open', exact: true }).click();
  await wait(page, 1500);
}
// "Delete" and, after the pause that guards against a double click, "Cancel" or "Confirm delete".
async function deleteDesign(page, designName, answer) {
  await designRow(page, designName).getByRole('button', { name: 'Delete', exact: true }).click();
  await wait(page, 900);
  const asked = await designRow(page, designName).textContent();
  await designRow(page, designName).getByRole('button', { name: answer, exact: true }).click();
  await wait(page, 1500);
  return asked.includes('Delete it for good?');
}
async function saveAs(page, designName) {
  await page.locator('#save input').fill(designName);
  await page.locator('#save button').click();
  await wait(page, 1500);
}
async function updateAs(page, designName) {
  await page.locator('#save input').fill(designName);
  await button(page, 'Update design').click();
  await wait(page, 1500);
}
const editing = (page) => page.locator('#editing').isVisible();
// Everything stored about some designs, to prove that they did not change.
const stored = async (where = 'true', values = []) => JSON.stringify(await sql(
  `SELECT d.design_id, d.user_id, d.name, d.updated_at, i.item_id, i.furniture_id, i.pos_x, i.pos_z, i.yaw_deg
     FROM designs d LEFT JOIN design_items i USING (design_id) WHERE ${where} ORDER BY d.design_id, i.item_id`, values));
const storedDesign = (designId) => stored('d.design_id = $1', [designId]);
const storedOthers = (designId) => stored('d.design_id <> $1', [designId]);
const catalogStored = async () => JSON.stringify(await sql('SELECT * FROM furniture ORDER BY furniture_id'));
const byItemId = (items) => JSON.stringify([...items].sort((a, b) => a.itemId.localeCompare(b.itemId)));
const furnitureId = async (modelKey) => (await sql('SELECT furniture_id FROM furniture WHERE model_key = $1 ORDER BY name LIMIT 1', [modelKey]))[0].furniture_id;
const piece = async (modelKey, posX, posZ, yawDeg = 0) => ({
  itemId: randomUUID(), furnitureId: await furnitureId(modelKey), posX, posZ, yawDeg,
});
async function createDesign(token, designName, items) {
  const made = await call('POST', '/api/designs', { token, body: { name: designName, items } });
  if (made.status !== 201) throw new Error(`could not create "${designName}": ${made.status}`);
  return made.body.designId;
}
async function newCustomer(prefix) {
  const address = `${prefix}-${Date.now()}@example.test`;
  await call('POST', '/api/auth/register', { body: { email: address, password } });
  return { email: address, token: await tokenFor(address) };
}

// ======================================================================================================
console.log(`\nCustomer, desktop browser`);
const email = `customer-${Date.now()}@example.test`;
const page = await openPage(app.url);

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
let saved = null;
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
await scenario('NT-05', 'after the server is stopped and started again the saved IDs, positions and rotations are the same', async () => {
  const restarted = await restartApp(app);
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
// ---------- Saved designs: TC-12, TC-13, TC-14 and the rest of TC-10 ----------
const own = await tokenFor(email);
const stranger = await newCustomer('stranger');
const notYours = await createDesign(stranger.token, 'Not yours', [await piece('armchair_01', 0, 0)]);
await createDesign(own, 'Angles', [await piece('armchair_01', -1, 0.5, 45), await piece('floor_lamp_01', 0.8, 0.3, 90)]);
const ownNames = async () => (await call('GET', '/api/designs', { token: own })).body.map((d) => d.name).sort();

await scenario('TC-12', 'a new customer is told that there are no saved designs', async () => {
  const fresh = await openPage(app.url);
  const address = `empty-${Date.now()}@example.test`;
  await fillAccount(fresh, address, password, 'Register');
  await signIn(fresh, address);
  const text = await fresh.locator('#designs').textContent();
  const rows = await fresh.locator('#designs li').count();
  await fresh.context().close();
  return expect(rows === 0 && text.includes('You have no saved designs yet.'), `${rows} ${text}`);
});
await scenario('TC-12', 'the list shows all of my designs and none of another customer', async () => {
  await refreshDesigns(page);
  const shown = await listed(page);
  const mine = await ownNames();
  return expect(mine.length >= 2 && shown.join('|') === mine.join('|') && !shown.includes('Not yours'), `${shown} / ${mine}`);
});
await scenario('TC-12', 'Open restores the models, positions and rotations in place of the room', async () => {
  const before = await room(page);
  await place(page, 'Floor lamp', -1.6, 1.3); // a change that opening must replace
  const changed = await room(page);
  await openDesign(page, 'System test room');
  const after = await room(page);
  const said = await info(page);
  await openDesign(page, 'Angles'); // saved rotations other than 0°
  const turned = await room(page);
  return expect(changed !== before && after === before && said === `Opened "System test room" with ${saved.items.length} piece(s).`
    && /Armchair[^|]*x -1, z 0\.5, turned 45°/.test(turned) && /Floor lamp[^|]*x 0\.8, z 0\.3, turned 90°/.test(turned)
    && (await pieces(page)).length === 2, `${before} / ${after} / ${said} / ${turned}`);
});
await scenario('TC-12', 'a failed opening keeps the current room', async () => {
  await place(page, 'Floor lamp', -1.6, 1.3);
  const before = await room(page);
  await page.route('**/api/designs/*', (route) => route.abort());
  await openDesign(page, 'System test room');
  await page.unroute('**/api/designs/*');
  const said = await info(page);
  return expect((await room(page)) === before && said === 'Not opened: cannot reach the server. Your room is unchanged.', said);
});
await scenario('TC-12', "another customer's design cannot be opened, even by asking the server for its ID", async () => {
  const before = await room(page);
  // The page asks for its own design; the request is redirected, so the real server answers for the other one.
  await page.route('**/api/designs/*', (route) => route.continue({ url: `${app.url}/api/designs/${notYours}` }));
  await openDesign(page, 'System test room');
  await page.unroute('**/api/designs/*');
  const said = await info(page);
  const api = await call('GET', `/api/designs/${notYours}`, { token: own });
  return expect(api.status === 404 && (await room(page)) === before && said === 'Not opened: design not found. Your room is unchanged.',
    `${api.status} ${said}`);
});
await scenario('TC-10', 'Remove, then Save and Open: the removed piece does not come back', async () => {
  await openDesign(page, 'System test room');
  const lamp = await pieces(page);
  await click(page, saved.items[0].posX, saved.items[0].posZ, 0.3);
  const marked = (await pieces(page)).find((line) => line.endsWith('(selected)'));
  if (!marked) return `no piece was selected: ${await pieces(page)}`;
  await button(page, 'Remove').click();
  await wait(page);
  const without = await room(page);
  await saveAs(page, 'After removal');
  await openDesign(page, 'System test room');
  const full = (await pieces(page)).length;
  await openDesign(page, 'After removal');
  return expect(full === lamp.length && (await pieces(page)).length === lamp.length - 1 && (await room(page)) === without,
    `${lamp.length} ${full} ${await pieces(page)}`);
});
await scenario('NT-05', 'a closed and reopened client restores the same piece IDs, positions and rotations', async () => {
  const reopened = await openPage(app.url);
  await signIn(reopened, email);
  await openDesign(reopened, 'System test room');
  // What the new client holds is what it sends back: its Update request shows the IDs it restored.
  const sent = reopened.waitForRequest((request) => request.method() === 'PUT');
  await button(reopened, 'Update design').click();
  const items = (await sent).postDataJSON().items;
  await wait(reopened, 900);
  await reopened.context().close();
  return expect(byItemId(items) === byItemId(saved.items), `${byItemId(items)} / ${byItemId(saved.items)}`);
});

const editable = await createDesign(own, 'To update', [
  await piece('armchair_01', -1.3, 0.5), await piece('sofa_01', 0.4, -0.9), await piece('coffee_table_01', 0.9, 0.8),
]);
const countDesigns = async () => (await sql('SELECT count(*)::int AS n FROM designs JOIN users USING (user_id) WHERE email = $1', [email]))[0].n;
let updatedRoom = '';
await scenario('TC-13', 'Update changes name, positions, rotations and pieces of the same design; no copy is made', async () => {
  const designs = await countDesigns();
  await refreshDesigns(page);
  await openDesign(page, 'To update');
  await click(page, -1.3, 0.5, 0.3); // the armchair: move it
  await click(page, -1.3, -0.3);
  await click(page, 0.4, -0.9, 0.3); // the sofa: turn it
  await button(page, 'Rotate 15°').click();
  await wait(page);
  await click(page, 0.9, 0.8, 0.2); // the coffee table: take it away
  await button(page, 'Remove').click();
  await wait(page);
  await place(page, 'Floor lamp', -1.6, 1.3);
  updatedRoom = await room(page);
  await updateAs(page, 'Updated room');
  const after = (await call('GET', `/api/designs/${editable}`, { token: own })).body;
  const models = (await sql(`SELECT f.model_key, i.pos_z::float AS z, i.yaw_deg FROM design_items i JOIN furniture f USING (furniture_id)
                              WHERE design_id = $1 ORDER BY f.model_key`, [editable])).map((r) => `${r.model_key} ${r.z} ${r.yaw_deg}`);
  return expect((await countDesigns()) === designs && after.name === 'Updated room' && models.length === 3
    && models[0] === 'armchair_01 -0.3 0' && models[1].startsWith('floor_lamp') && models[2] === 'sofa_01 -0.9 15'
    && (await info(page)) === 'Updated "Updated room" with 3 piece(s).', `${after.name} ${models} ${await info(page)}`);
});
await scenario('TC-13', 'the updated design is the same after it is opened again in a new client', async () => {
  const reopened = await openPage(app.url);
  await signIn(reopened, email);
  await openDesign(reopened, 'Updated room');
  const shown = await room(reopened);
  await reopened.context().close();
  return expect(updatedRoom !== '' && shown === updatedRoom, `${shown} / ${updatedRoom}`);
});
await scenario('TC-13', 'an invalid update is refused and the stored design does not change', async () => {
  const before = await storedDesign(editable);
  const shown = await room(page);
  await updateAs(page, '   ');
  const said = await info(page);
  const outside = await call('PUT', `/api/designs/${editable}`,
    { token: own, body: { name: 'x', items: [await piece('sofa_01', 9, 9)] } });
  return expect(said === 'Not updated: name is required. Your room is unchanged.' && outside.status === 400
    && (await storedDesign(editable)) === before && (await room(page)) === shown, `${said} ${outside.status}`);
});
await scenario('TC-13', 'update without a token is 401, by another customer 404, by the administrator 403', async () => {
  const before = await storedDesign(editable);
  const body = { name: 'taken', items: [] };
  const answers = [];
  for (const token of [undefined, stranger.token, adminToken]) {
    answers.push((await call('PUT', `/api/designs/${editable}`, { token, body })).status);
  }
  return expect(answers.join() === '401,404,403' && (await storedDesign(editable)) === before, `${answers}`);
});

await scenario('TC-14', 'Delete asks first; Cancel sends nothing and keeps the design', async () => {
  await refreshDesigns(page);
  const before = await storedDesign(editable);
  let deletes = 0;
  const count = (request) => { if (request.method() === 'DELETE') deletes += 1; };
  page.on('request', count);
  const asked = await deleteDesign(page, 'Updated room', 'Cancel');
  page.off('request', count);
  return expect(asked && deletes === 0 && (await designRow(page, 'Updated room').count()) === 1
    && (await storedDesign(editable)) === before, `asked ${asked}, requests ${deletes}`);
});
await scenario('TC-14', 'a delete that cannot reach the server keeps the design in the list', async () => {
  const before = await storedDesign(editable);
  await page.route('**/api/designs/*', (route) => route.abort());
  await deleteDesign(page, 'Updated room', 'Confirm delete');
  await page.unroute('**/api/designs/*');
  const said = await info(page);
  return expect(said === 'Not deleted: cannot reach the server. "Updated room" stays in the list.'
    && (await designRow(page, 'Updated room').count()) === 1 && (await storedDesign(editable)) === before, said);
});
await scenario('TC-14', 'delete without a token is 401, by another customer 404, by the administrator 403', async () => {
  const before = await storedDesign(editable);
  const answers = [];
  for (const token of [undefined, stranger.token, adminToken]) {
    answers.push((await call('DELETE', `/api/designs/${editable}`, { token })).status);
  }
  return expect(answers.join() === '401,404,403' && (await storedDesign(editable)) === before, `${answers}`);
});
await scenario('TC-14', 'confirmed delete of the open design: it and its pieces go, the room stays, all else is unchanged', async () => {
  await openDesign(page, 'Updated room');
  const shown = await room(page);
  const others = await storedOthers(editable);
  const catalog = await catalogStored();
  const wasEditing = await editing(page);
  await deleteDesign(page, 'Updated room', 'Confirm delete');
  const said = await info(page);
  const [left] = await sql(`SELECT (SELECT count(*) FROM designs WHERE design_id = $1)::int AS designs,
                                   (SELECT count(*) FROM design_items WHERE design_id = $1)::int AS items`, [editable]);
  return expect(said === 'Deleted "Updated room". The room on screen is unchanged.' && left.designs === 0 && left.items === 0
    && (await designRow(page, 'Updated room').count()) === 0 && (await room(page)) === shown && shown !== ''
    && wasEditing && !(await editing(page)) && (await storedOthers(editable)) === others && (await catalogStored()) === catalog
    && (await listed(page)).join('|') === (await ownNames()).join('|'), `${said} ${JSON.stringify(left)}`);
});
await scenario('BR-02', 'after sign out another customer on the same page sees an empty room', async () => {
  await signOut(page);
  const other = `other-${Date.now()}@example.test`;
  await fillAccount(page, other, password, 'Register');
  await signIn(page, other);
  const rows = await page.locator('#designs li').count();
  return expect((await pieces(page)).length === 0 && rows === 0, `${await pieces(page)} / ${rows} designs listed`);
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
await page.context().close();
await admin.context().close();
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
await scenario('BR-07', 'a save with an expired token fails, and signing in again brings the same room back', async () => {
  const short = await startApp(5);
  const tab = await openPage(short.url);
  await signIn(tab, email);
  await place(tab, 'Armchair', -1.3, 0.5);
  const before = await room(tab);
  await wait(tab, 5500);
  await tab.locator('#save input').fill('Expired');
  await tab.locator('#save button').click();
  await wait(tab, 1500);
  const asked = await account(tab).locator('form').isVisible();
  await signIn(tab, email);
  const kept = await room(tab);
  await tab.context().close();
  const [{ n }] = await sql("SELECT count(*)::int AS n FROM designs WHERE name = 'Expired'");
  return expect(asked && n === 0 && before !== '' && kept === before, `asked: ${asked}, stored: ${n}, ${before} / ${kept}`);
});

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
let vrDesign = null; // the design saved in VR
let vrRoom = ''; // and the room it holds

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
await scenario('TC-10', 'pinch Remove: only the selected piece goes; the grey button does nothing afterwards', async () => {
  const before = await pieces(vr);
  await act(REMOVE);
  const after = await pieces(vr);
  await act(REMOVE);
  const chosen = before.filter((line) => line.endsWith('(selected)'));
  const others = before.filter((line) => !line.endsWith('(selected)')).map(plain).join('|');
  return expect(chosen.length === 1 && after.map(plain).join('|') === others && (await pieces(vr)).join() === after.join(),
    `${before} -> ${after}`);
});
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
await scenario('TC-11', 'pinch Save in VR: the room is stored under the customer', async () => {
  const shown = (await pieces(vr)).length;
  await act(SAVE);
  await wait(vr, 1000);
  const token = await tokenFor(vrEmail);
  const [latest] = (await call('GET', '/api/designs', { token })).body;
  const design = latest && (await call('GET', `/api/designs/${latest.designId}`, { token })).body;
  vrDesign = design?.designId;
  vrRoom = await room(vr);
  return expect(design?.items.length === shown && shown > 0, `${design?.items.length}/${shown}`);
});

// The design list and the buttons beside it (design-list.js): the newest design is the first entry.
const MY_DESIGNS = menuPoint(0.18, 0.405);
const UPDATE = menuPoint(0.18, 0.5);
const FIRST_DESIGN = menuPoint(-0.62, 0.31 - 0.095);
const DELETE_MODE = menuPoint(-0.62, 0.405);
const CONFIRM = menuPoint(-0.62, 0.31 - 2 * 0.095);
const CANCEL = menuPoint(-0.62, 0.31 - 4 * 0.095);
const vrCount = async () => (await sql('SELECT count(*)::int AS n FROM designs JOIN users USING (user_id) WHERE email = $1', [vrEmail]))[0].n;

await scenario('TC-12', 'VR: open from "My designs" brings back the saved pieces (after Remove and Save: TC-10)', async () => {
  await act(catalogButton('Armchair'));
  await act(floor(0.9, 0.2));
  const changed = await room(vr);
  await act(MY_DESIGNS);
  await act(FIRST_DESIGN);
  await wait(vr, 1000);
  return expect(changed !== vrRoom && (await room(vr)) === vrRoom && /^Opened "/.test(await info(vr)),
    `${changed} / ${await room(vr)} / ${await info(vr)}`);
});
await scenario('TC-12', 'VR: a failed opening keeps the current room', async () => {
  const before = await room(vr);
  await vr.route('**/api/designs/*', (route) => route.abort());
  await act(MY_DESIGNS);
  await act(FIRST_DESIGN);
  await wait(vr, 1000);
  const said = await info(vr);
  await vr.unroute('**/api/designs/*');
  await act(MY_DESIGNS); // the list stayed open after the failure: close it
  return expect((await room(vr)) === before && said === 'Not opened: cannot reach the server. Your room is unchanged.', said);
});
await scenario('TC-13', 'VR: move, turn and add, then pinch "Update design": the same design changes', async () => {
  await act([-1.3, 0.25, -0.7]); // the armchair at x -1.3, z 0.5
  await act(floor(-1.3, -0.3));
  await act([-1.3, 0.25, -1.5]); // pick it up again at its new place
  await act(ROTATE, 'left');
  await act(catalogButton('Armchair'));
  await act(floor(0.9, 0.2));
  const shown = await room(vr);
  await act(UPDATE);
  await wait(vr, 1000);
  const items = await sql('SELECT pos_x::float AS x, pos_z::float AS z, yaw_deg FROM design_items WHERE design_id = $1', [vrDesign]);
  const ok = (await vrCount()) === 1 && items.length === (await pieces(vr)).length && shown !== vrRoom
    && items.some((i) => i.x === -1.3 && i.z === -0.3 && i.yaw_deg === 15)
    && items.some((i) => i.x === 0.9 && i.z === 0.2) && /^Updated "/.test(await info(vr));
  vrRoom = shown;
  return expect(ok, `${JSON.stringify(items)} ${await info(vr)}`);
});
await scenario('TC-13', 'VR: an update that cannot reach the server keeps the room and the stored design', async () => {
  await act(catalogButton('Armchair'));
  await act(floor(1.5, -0.4));
  const before = await storedDesign(vrDesign);
  const shown = await room(vr);
  await vr.route('**/api/designs/*', (route) => route.abort());
  await act(UPDATE);
  await wait(vr, 1000);
  await vr.unroute('**/api/designs/*');
  const said = await info(vr);
  return expect(said === 'Not updated: cannot reach the server. Your room is unchanged.'
    && (await storedDesign(vrDesign)) === before && (await room(vr)) === shown, said);
});
await scenario('TC-14', 'VR: "Delete a design" asks first; Cancel keeps it', async () => {
  const before = await storedDesign(vrDesign);
  let deletes = 0;
  const count = (request) => { if (request.method() === 'DELETE') deletes += 1; };
  vr.on('request', count);
  await act(MY_DESIGNS);
  await act(DELETE_MODE);
  await act(FIRST_DESIGN);
  await wait(vr, 900);
  const asking = async () => (await vr.locator('#designs').textContent()).includes('Delete it for good?');
  const asked = await asking();
  await act(CANCEL);
  const still = await asking();
  vr.off('request', count);
  return expect(asked && !still && deletes === 0 && (await storedDesign(vrDesign)) === before,
    `asked ${asked}, still asking ${still}, requests ${deletes}`);
});
await scenario('TC-14', 'VR: confirming deletes the design, keeps the room and ends "Update design"', async () => {
  const shown = await room(vr);
  await act(DELETE_MODE);
  await act(FIRST_DESIGN);
  await wait(vr, 900);
  await act(CONFIRM);
  await wait(vr, 1000);
  const said = await info(vr);
  return expect((await vrCount()) === 0 && /^Deleted ".*"\. The room on screen is unchanged\.$/.test(said)
    && (await room(vr)) === shown && !(await editing(vr)), `${await vrCount()} ${said}`);
});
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
for (const connection of connections) await connection.close();
await pool.end();
const count = (status) => results.filter((r) => r === status).length;
console.log(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('BLOCKED')} blocked`);
process.exitCode = count('FAIL') ? 1 : 0;
