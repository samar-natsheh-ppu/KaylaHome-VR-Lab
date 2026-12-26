// Saving from the page and from VR (KVR-17), and keeping the room when the session expires (BR-07).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, signIn, signOut, onSessionChange } from '../public/api.js';
import { createLayout } from '../public/layout.js';
import { createLayoutOwner } from '../public/layout-owner.js';
import { createRegistry } from '../public/models.js';
import { createLayoutView } from '../public/layout-view.js';
import { createXrMenu } from '../public/xr-menu.js';
import { mountDesignSave, automaticName } from '../public/design-save.js';
import { Group } from 'three';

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
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
const settle = () => new Promise((resolve) => setImmediate(resolve));
async function signInAs(email, role = 'Customer') {
  waiting.length = 0; // requests of an earlier test that were never answered
  const done = signIn(email, 'long enough 12');
  waiting.shift().resolve(answer(200, { accessToken: 't', expiresIn: 1800, role }));
  await done;
}

let clock = 10_000;
function setUp() {
  waiting.length = 0;
  let n = 0;
  const layout = createLayout({ specFor: () => ({ widthM: 0.5, depthM: 0.5 }), newId: () => `old-${++n}` });
  const root = element();
  const menu = createXrMenu();
  const said = [];
  const saved = [];
  let ids = 0;
  const saver = mountDesignSave(root, {
    layout, menu, say: (text, isError) => said.push([text, Boolean(isError)]),
    onSaved: (map) => { saved.push(map); layout.adoptIds(map); },
    newId: () => `new-${++ids}`, now: () => clock,
  });
  const [, form, status] = root.children;
  const [label, button] = form.children;
  const name = label.children[1];
  const submit = () => { clock += 2000; form.listeners.submit({ preventDefault() {} }); };
  return { layout, root, menu, said, saved, saver, form, status, name, button, submit };
}
const sent = () => JSON.parse(waiting[0].options.body);
const ok = (body) => answer(201, { designId: 'd', name: body.name, items: body.items });

test('Save sends the name and every piece once, and takes over the stored IDs', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  page.layout.place('sofa', 0, 0);
  page.layout.place('lamp', 1, 1);
  page.name.value = 'My room';
  page.submit();
  assert.equal(page.button.disabled, true);
  assert.equal(page.status.textContent, 'Saving…');
  page.submit(); // a second click while the request runs
  assert.equal(waiting.length, 1);
  const [{ url, options }] = waiting;
  assert.deepEqual([url, options.method, options.headers.Authorization], ['/api/designs', 'POST', 'Bearer t']);
  const body = sent();
  assert.deepEqual(Object.keys(body), ['name', 'items']); // no user ID is sent
  assert.equal(body.name, 'My room');
  assert.deepEqual(body.items.map((i) => [i.itemId, i.furnitureId, i.posX]), [['new-1', 'sofa', 0], ['new-2', 'lamp', 1]]);
  assert.deepEqual(page.layout.items().map((i) => i.itemId), ['old-1', 'old-2']); // nothing changes before the answer
  waiting.shift().resolve(ok(body));
  await settle();
  assert.equal(page.button.disabled, false);
  assert.equal(page.status.textContent, 'Saved "My room" with 2 piece(s).');
  assert.deepEqual(page.layout.items().map((i) => i.itemId), ['new-1', 'new-2']);
  assert.equal(page.name.value, 'My room');
  signOut();
});

test('a click right after the answer (double click) does not save a second copy', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  page.name.value = 'Once';
  page.submit();
  waiting.shift().resolve(ok({ name: 'Once', items: [] }));
  await settle();
  page.form.listeners.submit({ preventDefault() {} }); // no time has passed
  assert.equal(waiting.length, 0);
  page.submit(); // a later, deliberate save is a new design
  assert.equal(waiting.length, 1);
  signOut();
});

test('a refused save or an unreachable server leaves the room and the name as they were', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  page.layout.place('sofa', 0.5, 0);
  const before = page.layout.items();
  page.name.value = 'Keep me';
  page.submit();
  waiting.shift().resolve(answer(400, { error: 'item 1: it would go through a wall' }));
  await settle();
  assert.equal(page.status.textContent, 'Not saved: item 1: it would go through a wall. Your room is unchanged.');
  assert.equal(page.status.className, 'msg error');
  page.submit();
  waiting.shift().reject(new TypeError('network'));
  await settle();
  assert.equal(page.status.textContent, 'Not saved: cannot reach the server. Your room is unchanged.');
  assert.deepEqual(page.layout.items(), before);
  assert.deepEqual([page.saved.length, page.name.value, page.button.disabled], [0, 'Keep me', false]);
  signOut();
});

test('the pinch on the VR button saves, with a name made of the time when none was typed', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  assert.deepEqual(page.saver.vrButtons(), []); // the menu is hidden outside VR
  page.menu.group.visible = true;
  const [button] = page.saver.vrButtons();
  assert.deepEqual(button.userData.target, { type: 'button', action: 'save' });
  clock += 2000;
  page.saver.saveFromVR();
  assert.equal(sent().name, automaticName(new Date(clock)));
  assert.match(sent().name, /^Living room .*\d{2}:\d{2}:\d{2}/);
  page.saver.saveFromVR(); // a second pinch while saving
  assert.equal(waiting.length, 1);
  waiting.shift().resolve(ok({ name: 'x', items: [] }));
  await settle();
  clock += 2000;
  page.name.value = 'Typed before VR';
  page.saver.saveFromVR();
  assert.equal(sent().name, 'Typed before VR');
  signOut();
});

test('only a signed-in customer has the Save form', async () => {
  const page = setUp();
  page.menu.group.visible = true;
  assert.equal(page.root.hidden, true);
  assert.deepEqual(page.saver.vrButtons(), []);
  page.saver.saveFromVR();
  await signInAs('admin@example.test', 'Administrator');
  assert.equal(page.root.hidden, true);
  page.saver.saveFromVR();
  assert.equal(waiting.length, 0);
  signOut();
  await signInAs('a@example.test');
  assert.equal(page.root.hidden, false);
  assert.equal(page.saver.vrButtons().length, 1);
  signOut();
});

test('an expired session keeps the room for the same account only (BR-07)', async () => {
  let discarded = 0;
  const keepOrDiscard = createLayoutOwner(() => { discarded += 1; });
  onSessionChange(keepOrDiscard);
  const expire = async () => {
    const call = api('POST', '/api/designs', { name: 'x', items: [] });
    waiting.shift().resolve(answer(401, { error: 'sign in required' }));
    await assert.rejects(call, { status: 401 });
  };
  await signInAs('a@example.test');
  discarded = 0;
  await expire();
  await signInAs('a@example.test'); // the same person comes back
  assert.equal(discarded, 0);
  await expire();
  await signInAs('b@example.test'); // somebody else: never gets the room of A
  assert.equal(discarded, 1);
  signOut(); // signing out throws the room away
  assert.equal(discarded, 2);
  await signInAs('a@example.test');
  await expire();
  await signInAs('admin@example.test', 'Administrator');
  assert.equal(discarded, 4);
  signOut();
});

test('an expired session while saving keeps the pieces, and the form says nothing wrong', async () => {
  await signInAs('a@example.test');
  const page = setUp();
  page.layout.place('sofa', 0, 0);
  page.name.value = 'Later';
  page.submit();
  waiting.shift().resolve(answer(401, { error: 'sign in required' }));
  await settle();
  assert.equal(page.layout.items().length, 1);
  assert.equal(page.saved.length, 0);
  assert.equal(page.status.textContent, '');
  assert.equal(page.name.value, 'Later');
  assert.equal(page.button.disabled, false);
  page.saver.clearName(); // done when the room itself is thrown away
  assert.equal(page.name.value, '');
});

test('the selection and the 3D objects follow the pieces to their new IDs', () => {
  const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
  const layout = createLayout({ specFor: () => ({ widthM: 0.5, depthM: 0.5 }), newId: () => 'old' });
  const view = createLayoutView({ parent: new Group(), registry: createRegistry(models), modelKeyFor: () => 'armchair_01' });
  const seen = [];
  layout.place('f', 0, 0);
  view.sync(layout.items());
  const [object] = view.root.children;
  layout.select('old');
  view.setSelected('old');
  const ids = new Map([['old', 'new'], ['gone', 'other']]);
  view.rename(ids);
  layout.adoptIds(ids);
  view.sync(layout.items());
  seen.push(layout.selectedId(), layout.items()[0].itemId, object.userData.itemId, view.root.children.length);
  assert.deepEqual(seen, ['new', 'new', 'new', 1]);
  assert.equal(view.root.children[0], object); // the same object on screen, not a new one
});
