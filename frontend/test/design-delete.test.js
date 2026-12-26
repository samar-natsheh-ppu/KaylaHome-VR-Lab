// Deleting a saved design after a confirmation, on the page and in VR (KVR-20, FR-14, UC-14, TC-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, signOut } from '../public/api.js';
import { createLayout } from '../public/layout.js';
import { createXrMenu } from '../public/xr-menu.js';
import { mountDesignList } from '../public/design-list.js';
import { mountDesignSave } from '../public/design-save.js';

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
async function answer(url, method, status, body) {
  const i = waiting.findIndex((r) => r.url === url && r.options.method === method);
  assert.notEqual(i, -1, `no ${method} ${url}: ${waiting.map((r) => `${r.options.method} ${r.url}`)}`);
  waiting.splice(i, 1)[0].resolve(reply(status, body));
  await settle();
}
const sent = (method) => waiting.filter((r) => r.options.method === method).map((r) => r.url);

async function signInAs(email, role = 'Customer') {
  const done = signIn(email, 'long enough 12');
  await answer('/api/auth/login', 'POST', 200, { accessToken: 't', expiresIn: 1800, role });
  await done;
}

const SUMMARIES = [
  { designId: 'd1', name: 'Lounge', updatedAt: '2026-12-26T10:00:00Z' },
  { designId: 'd2', name: 'Office', updatedAt: '2026-12-25T10:00:00Z' },
];
const sofa = { itemId: 'p1', furnitureId: 'sofa', posX: 0, posZ: 0, yawDeg: 0 };

let clock = 100_000;
async function setUp({ knows } = {}) {
  const catalog = new Set(['sofa']);
  signOut();
  waiting = [];
  const layout = createLayout({ specFor: () => ({ widthM: 0.5, depthM: 0.5 }) });
  const menu = createXrMenu();
  menu.group.visible = true;
  const root = element('section');
  const editRoot = element('section');
  const said = [];
  const deleted = [];
  const saver = mountDesignSave(element('section'), { layout, menu, editRoot, say: () => {}, onSaved: () => {}, now: () => clock });
  const designs = mountDesignList(root, {
    layout, menu, say: (text) => said.push(text), knows: knows ? (id) => catalog.has(id) : () => true, onCatalog: () => {},
    onOpened: (design) => saver.setCurrent(design),
    onDeleted: (id) => { deleted.push(id); saver.forget(id); },
    now: () => clock,
  });
  await signInAs(`u${clock += 1}@example.test`);
  // Pages of earlier tests still listen to the session; the newest page asked last, so all are answered.
  while (sent('GET').includes('/api/designs')) await answer('/api/designs', 'GET', 200, SUMMARIES);
  const [, , , list, status] = root.children;
  const row = (name) => list.children.find((li) => li.children[0].children[0] === name);
  const click = async (name, label) => {
    const node = row(name).children.find((c) => c.tag === 'button' && c.children[0] === label);
    assert.ok(node, `no "${label}" button for ${name}`);
    node.listeners.click();
    await settle();
  };
  const names = () => list.children.map((li) => li.children[0].children[0]);
  const later = () => { clock += 1000; };
  // VR: pinch the button that shows this text, or has this action.
  const vr = (match) => designs.vrButtons().find((b) => b.userData.target.action === match
    || (b.material.map && textOf(b)?.startsWith(match)));
  const pinch = async (match) => {
    const button = vr(match);
    assert.ok(button, `no VR button ${match}`);
    assert.equal(designs.handle(button.userData.target), true);
    await settle();
  };
  return { catalog, layout, menu, editRoot, said, deleted, saver, designs, status, row, click, names, later, vr, pinch };
}
const open = async (page, name, id) => {
  await page.click(name, 'Open');
  await answer(`/api/designs/${id}`, 'GET', 200, { designId: id, name, items: [sofa] });
};

test('"Delete" asks first; nothing is sent until "Confirm delete", and Cancel keeps the design', async () => {
  const page = await setUp();
  await page.click('Lounge', 'Delete');
  assert.deepEqual(sent('DELETE'), []);
  assert.ok(page.row('Lounge').children.includes('Delete it for good? '));
  await page.click('Lounge', 'Confirm delete'); // a double click: too soon to be meant
  assert.deepEqual(sent('DELETE'), []);
  await page.click('Lounge', 'Cancel');
  assert.deepEqual([sent('DELETE'), page.names(), page.deleted], [[], ['Lounge', 'Office'], []]);
  page.later();
  await page.click('Lounge', 'Delete'); // and it can be asked again
  assert.ok(page.row('Lounge').children.includes('Delete it for good? '));
});

test('a confirmed delete sends one request for that design and removes only it', async () => {
  const page = await setUp();
  await open(page, 'Office', 'd2');
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  assert.deepEqual(sent('DELETE'), ['/api/designs/d1']);
  assert.deepEqual(page.names(), ['Lounge', 'Office']); // still listed until the server agrees
  await page.click('Lounge', 'Delete'); // disabled while it runs
  assert.equal(sent('DELETE').length, 1);
  await answer('/api/designs/d1', 'DELETE', 204, null);
  assert.deepEqual(page.names(), ['Office']);
  assert.deepEqual(page.deleted, ['d1']);
  assert.equal(page.said.at(-1), 'Deleted "Lounge". The room on screen is unchanged.');
  assert.equal(page.saver.vrButtons().length, 2); // Office is still being edited: Save and Update
});

test('deleting the design that is being edited ends editing and keeps the room', async () => {
  const page = await setUp();
  await open(page, 'Lounge', 'd1');
  assert.equal(page.editRoot.hidden, false);
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  await answer('/api/designs/d1', 'DELETE', 204, null);
  assert.equal(page.editRoot.hidden, true);
  assert.equal(page.layout.items().length, 1);
  page.saver.updateFromVR();
  assert.deepEqual(sent('PUT'), []);
});

test('a failed delete keeps the design in the list; 404 removes it and says it was already gone', async () => {
  const page = await setUp();
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  waiting.splice(waiting.findIndex((r) => r.options.method === 'DELETE'), 1)[0].reject(new TypeError('network'));
  await settle();
  assert.deepEqual([page.names(), page.deleted], [['Lounge', 'Office'], []]);
  assert.equal(page.said.at(-1), 'Not deleted: cannot reach the server. "Lounge" stays in the list.');
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  await answer('/api/designs/d1', 'DELETE', 404, { error: 'design not found' });
  assert.deepEqual([page.names(), page.deleted], [['Office'], ['d1']]);
  assert.equal(page.said.at(-1), '"Lounge" was already deleted.');
});

test('an opening that answers after the delete does not bring the design back into the room', async () => {
  const page = await setUp();
  await page.click('Lounge', 'Open');
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  await answer('/api/designs/d1', 'DELETE', 204, null);
  await answer('/api/designs/d1', 'GET', 200, { designId: 'd1', name: 'Lounge', items: [sofa] });
  assert.equal(page.layout.items().length, 0);
  assert.equal(page.editRoot.hidden, true);
});

test('the same is true when the design is deleted while the catalog is read again for that opening', async () => {
  const page = await setUp({ knows: true });
  await page.click('Lounge', 'Open');
  await answer('/api/designs/d1', 'GET', 200, { designId: 'd1', name: 'Lounge', items: [{ ...sofa, furnitureId: 'new' }] });
  assert.deepEqual(sent('GET'), ['/api/furniture']); // the opening waits for the catalog
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  await answer('/api/designs/d1', 'DELETE', 204, null);
  page.catalog.add('new');
  await answer('/api/furniture', 'GET', 200, []);
  assert.equal(page.layout.items().length, 0);
  assert.equal(page.editRoot.hidden, true);
});

test('signing out while the delete runs says nothing to the next customer', async () => {
  const page = await setUp();
  await page.click('Lounge', 'Delete');
  page.later();
  await page.click('Lounge', 'Confirm delete');
  const pending = waiting.find((r) => r.options.method === 'DELETE');
  signOut();
  const said = page.said.length;
  pending.resolve(reply(204, null));
  await settle();
  assert.deepEqual([page.said.length, page.deleted], [said, []]);
});

test('in VR: delete mode, a confirmation with Cancel, then the delete', async () => {
  const page = await setUp();
  await page.pinch('designs'); // "My designs"
  await answer('/api/designs', 'GET', 200, SUMMARIES);
  await page.pinch('delete-mode');
  await page.pinch('Lounge');
  assert.deepEqual(sent('GET'), []); // in delete mode a design is not opened
  assert.ok(page.vr('confirm-delete') && page.vr('cancel-delete'));
  assert.ok(!page.vr('Office')); // no other design can be hit while the question is open
  await page.pinch('confirm-delete'); // a second quick pinch does not confirm
  assert.deepEqual(sent('DELETE'), []);
  await page.pinch('cancel-delete');
  assert.deepEqual(sent('DELETE'), []);
  assert.equal(page.designs.handle({ type: 'floor' }), true); // the quick pinch after Cancel reaches nothing

  page.later();
  await page.pinch('delete-mode');
  await page.pinch('Lounge');
  page.later();
  await page.pinch('confirm-delete');
  assert.deepEqual(sent('DELETE'), ['/api/designs/d1']);
  await answer('/api/designs/d1', 'DELETE', 204, null);
  await answer('/api/designs', 'GET', 200, [SUMMARIES[1]]);
  assert.deepEqual(page.names(), ['Office']);
  page.later();
  await page.pinch('Office'); // out of delete mode: a pinch opens again
  assert.deepEqual(sent('GET'), ['/api/designs/d2']);
});
