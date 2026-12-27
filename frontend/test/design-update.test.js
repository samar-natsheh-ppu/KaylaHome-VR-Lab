// Updating the saved design that is being edited (KVR-19, FR-13, UC-13, TC-13, BR-07).
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, signOut } from '../public/api.js';
import { createLayout } from '../public/layout.js';
import { createXrMenu } from '../public/xr-menu.js';
import { mountDesignSave } from '../public/design-save.js';

// Just enough of the page: elements keep their children and listeners, a canvas accepts text.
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
globalThis.document = { createElement: element };

// Requests wait until the test answers them.
const waiting = [];
globalThis.fetch = (url, options) => new Promise((resolve, reject) => waiting.push({ url, options, resolve, reject }));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const settle = () => new Promise((resolve) => setImmediate(resolve));
const take = () => waiting.shift();
async function answer(status, body) {
  take().resolve(reply(status, body));
  await settle();
}
async function signInAs(email, role = 'Customer') {
  waiting.length = 0;
  const done = signIn(email, 'long enough 12');
  take().resolve(reply(200, { accessToken: 't', expiresIn: 1800, role }));
  await done;
}

let clock = 10_000;
function setUp() {
  waiting.length = 0;
  let n = 0;
  const layout = createLayout({ specFor: () => ({ widthM: 0.5, depthM: 0.5 }), newId: () => `local-${++n}` });
  const root = element();
  const editRoot = element();
  const menu = createXrMenu();
  const events = [];
  let ids = 0;
  const saver = mountDesignSave(root, {
    layout, menu, editRoot, say: () => {},
    onSaved: (map) => layout.adoptIds(map),
    onUpdated: () => events.push('updated'), onMissing: () => events.push('missing'),
    newId: () => `saved-${++ids}`, now: () => clock,
  });
  const [, form, status] = root.children;
  const [label, saveButton] = form.children;
  const name = label.children[1];
  const [editing, updateButton] = editRoot.children;
  const save = () => { clock += 2000; form.listeners.submit({ preventDefault() {} }); };
  const update = () => updateButton.listeners.click();
  const vr = (action) => menu.group.children.find((child) => child.userData.target?.action === action);
  return { layout, saver, root, editRoot, menu, events, status, name, saveButton, editing, updateButton, save, update, vr };
}
// The room as it looks after opening design `id` (design-list.js does this).
function open(page, designId, name, pieces) {
  page.layout.replace(pieces);
  page.saver.setCurrent({ designId, name });
}
const sofa = { itemId: 'p1', furnitureId: 'sofa', posX: 0, posZ: 0, yawDeg: 0 };
const lamp = { itemId: 'p2', furnitureId: 'lamp', posX: 1, posZ: 1, yawDeg: 90 };
const body = () => JSON.parse(waiting[0].options.body);
const stored = (designId, name, items) => ({ designId, name, items });

test('"Update design" appears only while a saved design is being edited', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  page.menu.group.visible = true;
  assert.equal(page.editRoot.hidden, true);
  assert.equal(page.vr('update').visible, false);
  assert.ok(!page.saver.vrButtons().includes(page.vr('update'))); // a hidden button cannot be pinched
  page.update();
  assert.equal(waiting.length, 0);

  open(page, 'd1', 'Lounge', [sofa]);
  assert.equal(page.editRoot.hidden, false);
  assert.equal(page.name.value, 'Lounge');
  assert.match(page.editing.textContent, /^Editing "Lounge"/);
  assert.ok(page.saver.vrButtons().includes(page.vr('update')));
  signOut();
});

test('Update sends the whole room to the same design, once, and never creates another', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa, lamp]);
  page.layout.select('p1');
  page.layout.move(-1, 0.5);
  page.layout.rotate();
  page.layout.select('p2');
  assert.equal(page.layout.remove().ok, true); // KVR-14
  page.layout.place('chair', 0.5, -0.5);
  page.name.value = 'Lounge 2';
  page.update();
  assert.equal(page.updateButton.disabled, true);
  assert.equal(page.saveButton.disabled, true);
  page.update();
  page.save(); // nothing else is sent while the update runs
  assert.equal(waiting.length, 1);
  const [{ url, options }] = waiting;
  assert.deepEqual([url, options.method], ['/api/designs/d1', 'PUT']);
  assert.deepEqual(Object.keys(body()), ['name', 'items']);
  assert.equal(body().name, 'Lounge 2');
  assert.deepEqual(body().items, page.layout.items()); // the opened pieces keep their IDs
  assert.equal(body().items[0].itemId, 'p1');
  assert.equal(body().items.some((item) => item.itemId === 'p2'), false); // the removed piece is not sent
  await answer(200, stored('d1', 'Lounge 2', body().items));
  assert.equal(page.status.textContent, `Updated "Lounge 2" with ${page.layout.items().length} piece(s).`);
  assert.deepEqual(page.events, ['updated']);
  assert.equal(page.updateButton.disabled, false);
  assert.match(page.editing.textContent, /"Lounge 2"/);
  signOut();
});

test('after saving a new design, Update changes that new design with the stored piece IDs', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  page.name.value = 'Copy';
  page.save();
  assert.equal(waiting[0].options.method, 'POST');
  await answer(201, stored('d2', 'Copy', body().items));
  page.update();
  assert.equal(waiting[0].url, '/api/designs/d2');
  assert.deepEqual(body().items.map((i) => i.itemId), ['saved-1']);
  signOut();
});

test('a refused update or an unreachable server leaves the room as it is and can be tried again', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  const room = page.layout.items();
  page.name.value = '';
  page.update();
  await answer(400, { error: 'name is required' });
  assert.equal(page.status.textContent, 'Not updated: name is required. Your room is unchanged.');
  assert.equal(page.status.className, 'msg error');
  page.update();
  take().reject(new TypeError('network'));
  await settle();
  assert.equal(page.status.textContent, 'Not updated: cannot reach the server. Your room is unchanged.');
  assert.deepEqual(page.layout.items(), room);
  assert.deepEqual([page.events.length, page.editRoot.hidden, page.updateButton.disabled], [0, false, false]);
  signOut();
});

test('a design that is gone (404) is not edited any more, and the list is told', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  page.update();
  await answer(404, { error: 'design not found' });
  assert.match(page.status.textContent, /no longer saved/);
  assert.equal(page.editRoot.hidden, true);
  assert.deepEqual(page.events, ['missing']);
  assert.equal(page.layout.items().length, 1);
  page.update();
  assert.equal(waiting.length, 0);
  signOut();
});

test('an expired session keeps what was being edited for the same customer', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  page.update();
  await answer(401, { error: 'sign in required' });
  assert.equal(page.editRoot.hidden, true); // signed out: nothing is shown
  assert.deepEqual(page.events, []);
  await signInAs('a@example.test');
  assert.equal(page.editRoot.hidden, false);
  page.update();
  assert.equal(waiting[0].url, '/api/designs/d1');
  signOut();
});

test('when the room is thrown away, nothing is being edited', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  page.saver.clearName(); // main.js calls this when the room is discarded
  assert.equal(page.editRoot.hidden, true);
  page.update();
  assert.equal(waiting.length, 0);
  signOut();
});

test('a late answer does not switch editing back to an earlier design', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'First', [sofa]);
  page.update();
  const slow = take();
  open(page, 'd2', 'Second', [lamp]);
  slow.resolve(reply(200, stored('d1', 'First', [sofa])));
  await settle();
  assert.match(page.editing.textContent, /"Second"/);

  page.save(); // a save that answers after another design was opened
  const save = take();
  open(page, 'd3', 'Third', [sofa]);
  save.resolve(reply(201, stored('d4', 'Second', [lamp])));
  await settle();
  assert.match(page.editing.textContent, /"Third"/);
  page.update();
  assert.equal(waiting[0].url, '/api/designs/d3');
  signOut();
});

test('in VR the update keeps the name of the design when no name is typed', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  open(page, 'd1', 'Lounge', [sofa]);
  page.name.value = '  ';
  page.saver.updateFromVR();
  assert.equal(body().name, 'Lounge');
  assert.equal(waiting[0].options.method, 'PUT');
  signOut();
});
