// Listing and opening saved designs (KVR-18, FR-12, UC-12, TC-12, BR-07).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { signIn, signOut, onSessionChange } from '../public/api.js';
import { createLayout } from '../public/layout.js';
import { createLayoutOwner } from '../public/layout-owner.js';
import { createSelection } from '../public/selection.js';
import { createRegistry } from '../public/models.js';
import { createLayoutView } from '../public/layout-view.js';
import { createXrMenu } from '../public/xr-menu.js';
import { mountDesignList } from '../public/design-list.js';
import { mountDesignSave } from '../public/design-save.js';
import { pickTarget } from '../public/picking.js';

// Just enough of the page: elements keep their children and listeners; the texts drawn on VR panels are kept.
function element(tag) {
  const node = { tag, children: [], listeners: {}, value: '', textContent: '' };
  node.append = (...items) => node.children.push(...items);
  node.replaceChildren = (...items) => { node.children = items; };
  node.addEventListener = (type, listener) => { node.listeners[type] = listener; };
  if (tag === 'canvas') node.getContext = () => ({ fillRect() {}, fillText: (text) => { node.text = text; } });
  return node;
}
globalThis.document = { createElement: element };
const textOf = (mesh) => mesh.material.map.image.text;

// Requests wait until the test answers them.
let waiting = [];
globalThis.fetch = (url, options) => new Promise((resolve, reject) => waiting.push({ url, options, resolve, reject }));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const settle = () => new Promise((resolve) => setImmediate(resolve));
// Answers the oldest waiting request for this address.
async function answer(url, status, body) {
  const i = waiting.findIndex((request) => request.url === url);
  assert.notEqual(i, -1, `no request for ${url}: ${waiting.map((r) => r.url)}`);
  const [request] = waiting.splice(i, 1);
  request.resolve(reply(status, body));
  await settle();
  return request;
}
async function fail(url) {
  const [request] = waiting.splice(waiting.findIndex((r) => r.url === url), 1);
  request.reject(new TypeError('network'));
  await settle();
}
const asked = () => waiting.map((request) => request.url);

async function signInAs(email, role = 'Customer') {
  const done = signIn(email, 'long enough 12');
  await answer('/api/auth/login', 200, { accessToken: `token-of-${email}`, expiresIn: 1800, role });
  await done;
}

// One planner page for the whole file, wired as main.js wires it.
const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const registry = createRegistry(models);
const CATALOG = new Map([['sofa', 'sofa_01'], ['chair', 'armchair_01'], ['lamp', 'floor_lamp_01']]);
let catalog = new Map(CATALOG); // furnitureId -> modelKey, as the page has read it
const seen = []; // what the selection observer was told
const selection = createSelection();
let next = 0;
const layout = createLayout({ specFor: (id) => registry.spec(catalog.get(id)), newId: () => `local-${++next}`, selection });
const world = new Group();
const view = createLayoutView({ parent: world, registry, modelKeyFor: (id) => catalog.get(id) });
selection.subscribe((id) => view.setSelected(id));
selection.subscribe((id) => seen.push(id));
const menu = createXrMenu();
const root = element('section');
const said = [];
const opened = [];
const catalogs = [];
let clock = 100_000;
const page = mountDesignList(root, {
  now: () => clock,
  layout,
  menu,
  say: (text, isError) => said.push([text, Boolean(isError)]),
  knows: (id) => catalog.has(id),
  onCatalog(entries) {
    catalogs.push(entries);
    catalog = new Map(entries.map((e) => [e.furnitureId, e.modelKey]));
  },
  onOpened(design) {
    opened.push(design);
    view.sync([]);
    view.sync(layout.items());
  },
});
const keepOrDiscard = createLayoutOwner(() => layout.clear());
onSessionChange((session, options) => keepOrDiscard(session, options));
const [, , refresh, list, status] = root.children;
const rows = () => list.children.map((li) => ({ name: li.children[0].children[0], text: li.children[1], open: li.children[2] }));
const click = async (button) => { button.listeners.click(); await settle(); };
const lastSaid = () => said.at(-1);

const summary = (designId, name, day = 26) => ({ designId, name, updatedAt: `2026-12-${day}T10:30:00.000Z` });
const item = (itemId, furnitureId, posX = 0, posZ = 0, yawDeg = 0) => ({ itemId, furnitureId, posX, posZ, yawDeg });
const design = (designId, name, items) => ({ designId, name, createdAt: 'x', updatedAt: 'x', items });
const ROOM_A = design('a', 'Room A', [item('a1', 'chair', -1.5, 0.75, 345), item('a2', 'chair', 1.5, 0.75, 15),
  item('a3', 'sofa', 0, -1.4, 0)]);
const ROOM_B = design('b', 'Room B', [item('b1', 'lamp', 1.9, 1.6, 90)]);
const LIST = [summary('a', 'Room A'), summary('b', 'Room B', 25)];

// A signed-in customer with two saved designs, and a room with one selected piece of their own.
beforeEach(async () => {
  signOut();
  waiting = [];
  catalog = new Map(CATALOG);
  await signInAs('a@example.test');
  await answer('/api/designs', 200, LIST);
  layout.place('lamp', -1, -1);
  layout.select(layout.items()[0].itemId);
  view.sync(layout.items());
  menu.group.visible = false;
  said.length = opened.length = catalogs.length = seen.length = 0;
});

// Nothing about the room, the selection or the objects on screen changed.
function roomIsUntouched(before) {
  assert.deepEqual(layout.items(), before.items);
  assert.equal(layout.selectedId(), before.selected);
  assert.deepEqual(view.root.children, before.objects);
  assert.equal(opened.length, 0);
}
const room = () => ({ items: layout.items(), selected: layout.selectedId(), objects: [...view.root.children] });

test('loading, then the designs of this customer with their names and times', async () => {
  signOut();
  assert.equal(root.hidden, true);
  assert.equal(list.children.length, 0);
  await signInAs('a@example.test');
  assert.equal(root.hidden, false);
  assert.equal(status.textContent, 'Loading your designs…');
  assert.equal(refresh.disabled, true);
  const request = await answer('/api/designs', 200, [summary('1', 'Twin'), summary('2', 'Twin'), summary('3', '<b>x</b>')]);
  assert.equal(request.options.headers.Authorization, 'Bearer token-of-a@example.test');
  assert.equal(request.url, '/api/designs'); // no owner is sent: the server takes it from the token
  assert.deepEqual(rows().map((r) => r.name), ['Twin', 'Twin', '<b>x</b>']); // a name is text, never markup
  assert.match(rows()[0].text, /saved 26 Dec/);
  assert.equal(status.textContent, '');
  assert.equal(refresh.disabled, false);
  // Two designs with the same name stay two designs: each button asks for its own ID.
  await click(rows()[1].open);
  assert.deepEqual(asked(), ['/api/designs/2']);
});

test('a customer without designs is told so', async () => {
  await click(refresh);
  await answer('/api/designs', 200, []);
  assert.equal(list.children.length, 0);
  assert.equal(status.textContent, 'You have no saved designs yet.');
});

test('a failed list shows the reason, keeps what is on screen, and can be retried', async () => {
  for (const failure of [
    () => fail('/api/designs'),
    () => answer('/api/designs', 500, { error: 'server error' }),
    () => answer('/api/designs', 200, null), // not JSON
  ]) {
    await click(refresh);
    await failure();
    assert.match(status.textContent, /^Could not load your designs: .*Press "Refresh designs" to try again\.$/);
    assert.equal(status.className, 'msg error');
    assert.equal(rows().length, 2);
    assert.equal(refresh.disabled, false);
  }
  await click(refresh);
  await answer('/api/designs', 200, [summary('c', 'Back again')]);
  assert.deepEqual(rows().map((r) => r.name), ['Back again']);
  assert.equal(status.textContent, '');
});

test('an older list answer does not replace a newer one', async () => {
  page.reload();
  page.reload();
  const [older, newer] = waiting.splice(0);
  newer.resolve(reply(200, [summary('new', 'Newer')]));
  await settle();
  older.resolve(reply(200, [summary('old', 'Older')]));
  await settle();
  assert.deepEqual(rows().map((r) => r.name), ['Newer']);
});

test('opening replaces the whole room with the saved pieces, IDs, positions and rotations', async () => {
  const [oldObject] = view.root.children;
  await click(rows()[0].open);
  assert.deepEqual(asked(), ['/api/designs/a']);
  assert.deepEqual(lastSaid(), ['Opening "Room A"…', false]);
  assert.equal(layout.items().length, 1); // nothing changes before the answer
  await answer('/api/designs/a', 200, ROOM_A);
  assert.deepEqual(layout.items(), ROOM_A.items); // no piece of the old room is mixed in
  assert.deepEqual([layout.selectedId(), seen], [null, [null]]); // the observers heard that nothing is selected
  assert.deepEqual(view.root.children.map((o) => [o.userData.itemId, o.name, o.position.x, o.position.z,
    Math.round((o.rotation.y * 180) / Math.PI)]), [['a1', 'armchair_01', -1.5, 0.75, 345],
    ['a2', 'armchair_01', 1.5, 0.75, 15], ['a3', 'sofa_01', 0, -1.4, 0]]);
  assert.equal(view.root.children.includes(oldObject), false);
  assert.notEqual(view.root.children[0], view.root.children[1]); // two chairs, two objects
  assert.deepEqual(lastSaid(), ['Opened "Room A" with 3 piece(s).', false]);
  assert.equal(catalogs.length, 0); // every piece was already in the catalog

  // A second design replaces the first one; an empty design empties the room.
  await click(rows()[1].open);
  await answer('/api/designs/b', 200, ROOM_B);
  assert.deepEqual(layout.items(), ROOM_B.items);
  assert.equal(view.root.children.length, 1);
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, design('a', 'Room A', []));
  assert.deepEqual([layout.items(), view.root.children.length], [[], 0]);
});

test('restored pieces can be selected, moved and turned like placed ones', async () => {
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, ROOM_A);
  layout.select('a2');
  assert.equal(seen.at(-1), 'a2');
  assert.equal(layout.rotate().item.yawDeg, 30);
  assert.equal(layout.move(1, 0.5).ok, true);
  assert.deepEqual(layout.items()[1], item('a2', 'chair', 1, 0.5, 30));
  assert.deepEqual(layout.items()[0], ROOM_A.items[0]);
  assert.deepEqual(ROOM_A.items[1], item('a2', 'chair', 1.5, 0.75, 15)); // the answer itself is not edited
});

test('restored pieces can be removed, and opening again brings the saved ones back (KVR-14)', {
  skip: !layout.remove && 'KVR-14 (remove) is not merged yet',
}, async () => {
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, ROOM_A);
  layout.select('a2');
  assert.equal(layout.remove().ok, true);
  view.sync(layout.items());
  assert.deepEqual(layout.items().map((i) => i.itemId), ['a1', 'a3']);
  assert.deepEqual(view.root.children.map((o) => o.userData.itemId), ['a1', 'a3']);
  assert.equal(seen.at(-1), null);
  assert.equal(waiting.length, 0); // nothing is sent to the server: the saved design is not changed
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, ROOM_A);
  assert.deepEqual(layout.items(), ROOM_A.items);
});

test('a failed or unreadable opening leaves the room, the selection and the objects as they were', async () => {
  const before = room();
  const failures = [
    ['cannot reach the server', () => fail('/api/designs/a')],
    ['server error', () => answer('/api/designs/a', 500, { error: 'server error' })],
    ['your role does not allow this', () => answer('/api/designs/a', 403, { error: 'your role does not allow this' })],
    ['the server sent an unreadable design', () => answer('/api/designs/a', 200, null)],
    ['the server sent an unreadable design', () => answer('/api/designs/a', 200, ROOM_B)], // another ID
    ['the server sent an unreadable design', () => answer('/api/designs/a', 200, { designId: 'a', name: 'x' })],
  ];
  for (const [reason, failure] of failures) {
    await click(rows()[0].open);
    await failure();
    assert.deepEqual(lastSaid(), [`Not opened: ${reason}. Your room is unchanged.`, true]);
    roomIsUntouched(before);
  }
});

test('one bad piece refuses the whole design: nothing is replaced in part', async () => {
  const before = room();
  const good = item('g', 'chair', 0, 0, 0);
  for (const [reason, bad] of [
    ['the saved data is not valid', item('x', 'chair', 0, 0, 10)],
    ['the saved data is not valid', item('x', 'chair', 0, 0, 360)],
    ['the saved data is not valid', item('x', 'chair', '1', 0, 0)],
    ['the saved data is not valid', { itemId: 'x', furnitureId: 'chair', posX: 0, posZ: 0 }], // no yawDeg
    ['the saved data is not valid', item('g', 'chair', 1, 1, 0)], // the same ID twice
    ['a piece would go through a wall', item('x', 'sofa', 1.5, 0, 0)],
  ]) {
    await click(rows()[0].open);
    await answer('/api/designs/a', 200, design('a', 'Room A', [good, bad]));
    assert.deepEqual(lastSaid(), [`Not opened: ${reason}. Your room is unchanged.`, true]);
    roomIsUntouched(before);
  }
});

test('a design that is gone says so, and the list is read again', async () => {
  const before = room();
  await click(rows()[0].open);
  await answer('/api/designs/a', 404, { error: 'design not found' });
  assert.deepEqual(lastSaid(), ['Not opened: design not found. Your room is unchanged.', true]);
  roomIsUntouched(before);
  await answer('/api/designs', 200, [LIST[1]]);
  assert.deepEqual(rows().map((r) => r.name), ['Room B']);
});

test('furniture that the page has not read yet is looked up; unknown furniture refuses the design', async () => {
  const entries = [...CATALOG, ['new-entry', 'coffee_table_01']].map(([furnitureId, modelKey]) => ({ furnitureId, modelKey }));
  const before = room();
  const newer = design('a', 'Room A', [item('n', 'new-entry')]);

  await click(rows()[0].open);
  await answer('/api/designs/a', 200, newer);
  await answer('/api/furniture', 200, [entries[0]]); // still not there
  assert.deepEqual(lastSaid(), ['Not opened: it uses furniture that is not in the catalog. Your room is unchanged.', true]);
  roomIsUntouched(before);

  catalog = new Map(CATALOG);
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, newer);
  await fail('/api/furniture');
  assert.equal(lastSaid()[0], 'Not opened: cannot reach the server. Your room is unchanged.');
  roomIsUntouched(before);

  catalog = new Map(CATALOG);
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, newer);
  await answer('/api/furniture', 200, entries);
  assert.deepEqual(layout.items(), newer.items);
  assert.equal(view.root.children[0].name, 'coffee_table_01');
});

test('a model this version does not have is shown as unavailable, not dropped (BR-07)', async () => {
  catalog.set('future', 'sideboard_99');
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, design('a', 'Room A', [item('f', 'future', 0.5, 0.5, 45), item('c', 'chair')]));
  assert.equal(layout.items().length, 2);
  assert.equal(view.root.children.length, 2);
  assert.equal(lastSaid()[0], 'Opened "Room A" with 2 piece(s). 1 of them cannot be shown: unknown 3D model.');
});

test('the newest choice wins, whatever order the answers arrive in', async () => {
  for (const order of [['b', 'a'], ['a', 'b']]) {
    layout.clear();
    await click(rows()[0].open); // first A
    await click(rows()[1].open); // then B
    for (const id of order) await answer(`/api/designs/${id}`, 200, id === 'a' ? ROOM_A : ROOM_B);
    assert.deepEqual(layout.items(), ROOM_B.items);
    assert.equal(lastSaid()[0], 'Opened "Room B" with 1 piece(s).');
  }
  // An older failure does not speak over the newer choice either.
  await click(rows()[0].open);
  await click(rows()[1].open);
  await fail('/api/designs/a');
  assert.equal(lastSaid()[0], 'Opening "Room B"…');
});

test('signing out while a design is opening drops the answer, and the next customer sees nothing of it', async () => {
  await click(rows()[0].open);
  signOut();
  assert.equal(list.children.length, 0);
  assert.equal(root.hidden, true);
  await answer('/api/designs/a', 200, ROOM_A);
  assert.deepEqual([layout.items(), opened.length], [[], 0]);
  await signInAs('b@example.test');
  assert.equal(list.children.length, 0); // nothing of the earlier account while this list loads
  await answer('/api/designs', 200, []);
  assert.equal(status.textContent, 'You have no saved designs yet.');
});

test('an expired session while opening keeps the room for its owner and shows no error', async () => {
  const before = layout.items();
  await click(rows()[0].open);
  await answer('/api/designs/a', 401, { error: 'sign in required' });
  assert.deepEqual(layout.items(), before);
  assert.equal(said.some(([text]) => text.startsWith('Not opened')), false);
  assert.equal(list.children.length, 0);
  await signInAs('a@example.test');
  assert.deepEqual(layout.items(), before);
});

test('an expired session while listing shows no list and no error of its own', async () => {
  await click(refresh);
  await answer('/api/designs', 401, { error: 'sign in required' });
  assert.equal(root.hidden, true);
  assert.equal(status.textContent, '');
});

test('the administrator has no design list and sends no design request', async () => {
  signOut();
  await signInAs('admin@example.test', 'Administrator');
  menu.group.visible = true;
  assert.equal(root.hidden, true);
  assert.deepEqual(page.vrButtons(), []);
  page.reload();
  page.handle({ type: 'button', action: 'open-design', design: LIST[0] });
  assert.equal(waiting.length, 0);
});

test('a design opened while a save is running keeps its own IDs', async () => {
  const saveRoot = element('section');
  const saver = mountDesignSave(saveRoot, {
    layout, menu, say: () => {}, newId: () => 'copy-1',
    onSaved: (ids) => { view.rename(ids); layout.adoptIds(ids); },
  });
  await click(rows()[0].open);
  await answer('/api/designs/a', 200, design('a', 'Room A', [item('a1', 'chair')]));
  saver.saveFromVR(); // saves the room that holds a1
  await click(rows()[0].open); // and the same design is opened again before the answer
  await answer('/api/designs/a', 200, design('a', 'Room A', [item('a1', 'chair')]));
  await answer('/api/designs', 201, design('copy', 'Living room', [item('copy-1', 'chair')]));
  assert.deepEqual(layout.items().map((i) => i.itemId), ['a1']);
  signOut();
});

test('in VR: "My designs" opens the list, a pinch opens a design, and nothing passes through to the floor', async () => {
  const action = (name) => page.vrButtons().find((b) => b.userData.target.action === name);
  assert.deepEqual(page.vrButtons(), []); // the menu is hidden outside VR
  menu.group.visible = true;
  assert.equal(page.vrButtons().length, 1); // only "My designs" while the list is closed
  const toggle = action('designs');
  assert.equal(textOf(toggle), 'My designs');

  assert.equal(page.handle(toggle.userData.target), true);
  assert.equal(textOf(action('reload-designs')), 'Loading…');
  // Twelve designs: a second column, and every one of them can be reached.
  const many = Array.from({ length: 12 }, (_, i) => summary(`d${i}`, i < 2 ? 'Twin' : `A very long design name ${i}`));
  await answer('/api/designs', 200, many);
  const buttons = page.vrButtons().filter((b) => b.userData.target.action === 'open-design');
  assert.deepEqual(buttons.map((b) => b.userData.target.design.designId), many.map((d) => d.designId));
  assert.equal(new Set(buttons.map((b) => `${b.position.x},${b.position.y}`)).size, 12);
  assert.equal(new Set(buttons.map((b) => b.position.x)).size, 2);
  assert.match(textOf(buttons[2]), /^A very long d… · 26 Dec, /);

  // A ray aimed at each button, and between two buttons, as the hand ray is.
  menu.group.updateMatrixWorld(true);
  const facing = new Vector3(0, 0, 1).applyQuaternion(menu.group.quaternion);
  const pickAt = (x, y) => {
    const point = menu.group.localToWorld(new Vector3(x, y, 0));
    const ray = new Raycaster(point.clone().addScaledVector(facing, 1.5), facing.clone().negate());
    return pickTarget(ray, { menu: [...menu.buttons(), ...page.vrButtons()], world });
  };
  for (const button of buttons) assert.equal(pickAt(button.position.x, button.position.y), button.userData.target);
  const between = pickAt(buttons[0].position.x, (buttons[0].position.y + buttons[1].position.y) / 2);
  assert.deepEqual(between, { type: 'panel' });
  assert.equal(page.handle(between), true); // taken by the list, so nothing is placed or moved

  page.handle(buttons[1].userData.target);
  await answer('/api/designs/d1', 200, design('d1', 'Twin', ROOM_B.items));
  assert.deepEqual(layout.items(), ROOM_B.items);
  assert.equal(page.vrButtons().length, 1); // the list closes after a design is opened
  // A second quick pinch where the list was must not reach the room; other buttons still work.
  clock += 300;
  for (const target of [{ type: 'floor', x: 0, z: 0 }, { type: 'item', itemId: 'b1' }, null]) {
    assert.equal(page.handle(target), true);
  }
  assert.equal(page.handle({ type: 'catalog', furnitureId: 'sofa' }), false);
  clock += 800;
  assert.equal(page.handle({ type: 'floor', x: 0, z: 0 }), false); // later, the room is pointed at as before
});

test('in VR: empty and failed lists say so, and the title retries', async () => {
  menu.group.visible = true;
  const action = (name) => page.vrButtons().find((b) => b.userData.target.action === name);
  page.handle(action('designs').userData.target);
  await fail('/api/designs');
  assert.equal(textOf(action('reload-designs')), 'Not loaded. Pinch to retry');
  page.handle(action('reload-designs').userData.target);
  await answer('/api/designs', 200, []);
  assert.equal(textOf(action('reload-designs')), 'No saved designs yet');
  page.handle(action('designs').userData.target); // closes it
  assert.equal(page.vrButtons().length, 1);
  assert.equal(waiting.length, 0);
});

test('a replaced room is checked by the layout itself and counts as a new room', () => {
  const other = createLayout({ specFor: () => ({ widthM: 0.5, depthM: 0.5 }), newId: () => 'n' });
  other.place('chair', 0, 0);
  const start = other.generation();
  assert.deepEqual(other.replace([null]), { ok: false, reason: 'the saved data is not valid' });
  assert.equal(other.generation(), start);
  assert.equal(other.items().length, 1);
  assert.deepEqual(other.replace([item('z', 'chair', 1, 1, 15)]), { ok: true, unavailable: 0 });
  assert.equal(other.generation(), start + 1);
});
