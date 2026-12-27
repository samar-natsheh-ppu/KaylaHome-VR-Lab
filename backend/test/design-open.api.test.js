// Listing and opening saved designs (KVR-18, FR-12, TC-12, NFR-02, NFR-05) through the real API and PostgreSQL.
// The second half drives the planner's own modules against this server: save, list, sign out, sign in, open.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createToken } from '../src/security/jwt.js';
import { startTestApp } from './helpers.js';
import { signIn, signOut } from '../../frontend/public/api.js';
import { createLayout } from '../../frontend/public/layout.js';
import { createXrMenu } from '../../frontend/public/xr-menu.js';
import { mountDesignSave } from '../../frontend/public/design-save.js';
import { mountDesignList } from '../../frontend/public/design-list.js';

let app;
let ann;
let ben;
let admin;
const furniture = {}; // modelKey -> furnitureId
let annSaved; // the designs ann saved in the first test, newest first

before(async () => {
  app = await startTestApp();
  ann = await app.signIn('ann@example.test');
  ben = await app.signIn('ben@example.test');
  admin = await app.signInAdmin();
  for (const f of (await app.request('GET', '/api/furniture', { token: ann })).body) furniture[f.modelKey] = f.furnitureId;
});
after(() => app.stop());

const piece = (modelKey, posX, posZ, yawDeg) => ({ itemId: randomUUID(), furnitureId: furniture[modelKey], posX, posZ, yawDeg });
const save = async (name, items, token = ann) => {
  const res = await app.request('POST', '/api/designs', { body: { name, items }, token });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.designId;
};
const get = (path, token, options = {}) => app.request('GET', `/api/designs${path}`, { token, ...options });
const byId = (items) => [...items].sort((a, b) => a.itemId.localeCompare(b.itemId));
const snapshot = async () => (await app.pool.query(
  `SELECT d.design_id, d.name, d.updated_at, i.item_id, i.pos_x, i.pos_z, i.yaw_deg
   FROM designs d LEFT JOIN design_items i USING (design_id) ORDER BY d.design_id, i.item_id`)).rows;

test('an empty list, then several designs with the same name stay separate', async () => {
  assert.deepEqual((await get('', ann)).body, []);
  const first = [piece('armchair_01', -1.5, 0.75, 345), piece('armchair_01', 1.5, 0.75, 15), piece('sofa_01', 0, -1.4, 0),
    piece('floor_lamp_01', 2.025, 1.675, 90)];
  const second = [piece('coffee_table_01', -0.125, 0.5, 30)];
  const a = await save('Living room', first);
  const b = await save('Living room', second);
  const c = await save('Empty', []);
  annSaved = [c, b, a];

  const list = (await get('', ann)).body;
  assert.deepEqual(list.map((d) => [d.designId, d.name]), [[c, 'Empty'], [b, 'Living room'], [a, 'Living room']]);
  assert.deepEqual(Object.keys(list[0]), ['designId', 'name', 'updatedAt']); // a summary: no items, no owner

  // TC-12: each one is read back with its own pieces, positions and rotations.
  assert.deepEqual(byId((await get(`/${a}`, ann)).body.items), byId(first));
  assert.deepEqual(byId((await get(`/${b}`, ann)).body.items), byId(second));
  assert.deepEqual((await get(`/${c}`, ann)).body.items, []);
});

test('reading changes nothing that is stored', async () => {
  const before = await snapshot();
  await get('', ann);
  for (const id of annSaved) await get(`/${id}`, ann);
  assert.deepEqual(await snapshot(), before);
});

test("another customer sees and opens none of them, whatever the request says about the owner", async () => {
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  const annId = rows[0].user_id;
  const spoof = { headers: { 'X-User-Id': annId } };
  assert.deepEqual((await get('', ben, spoof)).body, []);
  assert.deepEqual((await get(`?userId=${annId}`, ben, spoof)).body, []);
  const unknown = await get(`/${randomUUID()}`, ben);
  for (const id of annSaved) {
    for (const path of [`/${id}`, `/${id}?userId=${annId}`]) {
      const res = await get(path, ben, spoof);
      assert.deepEqual([res.status, res.body], [404, { error: 'design not found' }]);
      assert.deepEqual(res.body, unknown.body); // nothing tells that the design exists
    }
  }
});

test('no token, an invalid or expired one is 401; the administrator is 403', async () => {
  const { rows } = await app.pool.query("SELECT user_id FROM users WHERE email = 'ann@example.test'");
  const claims = { sub: rows[0].user_id, role: 'Customer' };
  const expired = createToken(claims, app.config.jwtSecret, -60);
  const forged = createToken(claims, 'another secret that is long enough 123456', 600);
  for (const path of ['', `/${annSaved[0]}`]) {
    for (const token of [undefined, 'not-a-token', expired, forged]) {
      const res = await get(path, token);
      assert.deepEqual([res.status, res.body], [401, { error: 'sign in required' }], `${path} ${token}`);
    }
    assert.equal((await get(path, admin)).status, 403);
  }
});

// ---------- The planner's modules against this server (nothing is answered from memory) ----------

function element() {
  const node = {
    children: [], listeners: {}, value: '', textContent: '',
    append(...items) { node.children.push(...items); },
    replaceChildren(...items) { node.children = items; },
    addEventListener(type, listener) { node.listeners[type] = listener; },
    getContext: () => ({ fillRect() {}, fillText() {} }),
  };
  return node;
}

test('save, list, sign out, sign in and open: the room comes back from PostgreSQL', async (t) => {
  globalThis.document = { createElement: element };
  const realFetch = globalThis.fetch;
  const pending = new Set();
  globalThis.fetch = (url, options) => {
    const answer = realFetch(url.startsWith('/') ? app.base + url : url, options);
    pending.add(answer);
    return answer.finally(() => pending.delete(answer));
  };
  t.after(() => { signOut(); globalThis.fetch = realFetch; });
  const settle = async () => {
    do {
      await Promise.allSettled([...pending]);
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (pending.size);
  };

  const spec = { [furniture.sofa_01]: { widthM: 2, depthM: 0.9 }, [furniture.armchair_01]: { widthM: 0.85, depthM: 0.85 } };
  const layout = createLayout({ specFor: (id) => spec[id] ?? null });
  const menu = createXrMenu();
  const said = [];
  const say = (text) => said.push(text);
  const listRoot = element();
  const designs = mountDesignList(listRoot, {
    layout, menu, say, knows: (id) => id in spec, onCatalog() {}, onOpened() {},
  });
  const saveRoot = element();
  let clock = 0; // a second apart for every save, as two deliberate presses are
  mountDesignSave(saveRoot, { layout, menu, say, now: () => (clock += 2000), onSaved: (ids) => { layout.adoptIds(ids); designs.reload(); } });
  const [, , , list] = listRoot.children; // h2, hint, Refresh, list, status
  const [, form] = saveRoot.children;
  const name = form.children[0].children[1];
  const openButton = (title) => list.children.find((li) => li.children[0].children[0] === title).children[2];
  const click = async (button) => { button.listeners.click(); await settle(); };

  await app.request('POST', '/api/auth/register', { body: { email: 'cara@example.test', password: 'long enough 12' } });
  await signIn('cara@example.test', 'long enough 12');
  await settle();
  assert.equal(list.children.length, 0);

  layout.place(furniture.sofa_01, 0.25, -1.4);
  layout.place(furniture.armchair_01, -1.5, 0.75);
  layout.place(furniture.armchair_01, 1.5, 0.75);
  const [, chair] = layout.items();
  layout.select(chair.itemId);
  layout.rotate();
  layout.move(-1.25, 0.5);
  name.value = '<img src=x onerror=alert(1)> & "room"';
  form.listeners.submit({ preventDefault() {} });
  await settle();
  const stored = layout.items(); // with the IDs under which they were saved
  assert.equal(list.children.length, 1); // the list follows the save

  layout.clear();
  layout.place(furniture.armchair_01, 0, 0);
  await click(openButton(name.value));
  assert.deepEqual(byId(layout.items()), byId(stored));

  signOut();
  assert.equal(layout.items().length, 3); // this test has no layout owner: the room is emptied by hand
  layout.clear();
  await signIn('cara@example.test', 'long enough 12');
  await settle();
  await click(openButton(name.value));
  assert.deepEqual(byId(layout.items()), byId(stored));

  // The stored row is changed behind the page's back: the next opening shows it.
  await app.pool.query('UPDATE design_items SET yaw_deg = 180 WHERE item_id = $1', [stored[0].itemId]);
  await click(openButton(name.value));
  assert.equal(layout.items().find((i) => i.itemId === stored[0].itemId).yawDeg, 180);

  // Open, then move and rotate the restored pieces; the saved design stays as it was until it is saved.
  const before = await snapshot();
  layout.select(stored[2].itemId);
  assert.equal(layout.rotate().ok, true);
  assert.equal(layout.move(1, 1).ok, true);
  assert.deepEqual(await snapshot(), before);

  // Saving an opened design is "save as new" (UC-11): a second design with its own piece IDs.
  form.listeners.submit({ preventDefault() {} });
  await settle();
  const mine = (await get('', (await app.signIn('cara@example.test')))).body;
  assert.equal(mine.length, 2);
  assert.notEqual(mine[0].designId, mine[1].designId);
  assert.ok(said.every((text) => !text.startsWith('Not ')), said.join(' | '));
});
