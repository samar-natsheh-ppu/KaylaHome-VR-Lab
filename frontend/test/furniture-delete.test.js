// Deleting a catalog entry from the administrator's form (TC-06), with a few lines of fake DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, onCatalogChange } from '../public/api.js';
import { createEditFurnitureForm } from '../public/furniture-edit-ui.js';

function element(tag) {
  const node = {
    tag,
    children: [],
    listeners: {},
    append(...items) { node.children.push(...items); },
    replaceChildren(...items) { node.children = items; },
    addEventListener(type, listener) { node.listeners[type] = listener; },
    reset() { for (const child of node.children) if (typeof child !== 'string') { child.value = ''; child.reset(); } },
  };
  return node;
}
globalThis.document = { createElement: element };

const sofa = { furnitureId: 'f1', name: 'Sofa', category: 'Seating', modelKey: 'sofa_01' };
const lamp = { furnitureId: 'f2', name: 'Lamp', category: 'Lighting', modelKey: 'floor_lamp_01' };
let catalog = [sofa, lamp];
let answer; // what the fake server answers to the next DELETE
const deleted = [];
globalThis.fetch = async (url, options = {}) => {
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (url === '/api/auth/login') return reply(200, { accessToken: 't', role: 'Administrator' });
  if (url === '/shared/approved-models.json') return reply(200, { models: [] });
  if (options.method === 'GET') return reply(200, catalog);
  deleted.push({ url, method: options.method });
  return reply(...answer);
};
let confirmed = true;
const questions = [];
globalThis.confirm = (question) => { questions.push(question); return confirmed; };
const settle = async () => { await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); };
let changes = 0;
onCatalogChange(() => { changes += 1; });

const root = createEditFurnitureForm();
const [, form, status] = root.children;
const choice = form.children[0].children[1];
const name = form.children[1].children[1];
const [save, , remove] = form.children.slice(4);
const press = () => remove.listeners.click();
const pick = (id) => { choice.value = id; choice.listeners.change(); };
const values = () => choice.children.map((o) => o.value);

test('nothing is deleted without a chosen entry or without the confirmation', async () => {
  await signIn('a@example.test', 'long enough 12');
  await settle();
  assert.equal(remove.type, 'button'); // pressing Enter in a field saves, it never deletes
  press();
  assert.equal(status.textContent, 'Choose an entry to delete.');
  pick('f1');
  confirmed = false;
  press();
  await settle();
  assert.deepEqual(questions, ['Delete "Sofa" from the catalog? This cannot be undone.']);
  assert.deepEqual([deleted.length, choice.value, name.value], [0, 'f1', 'Sofa']);
});

test('TC-06: a confirmed delete is sent once, the entry leaves the list and the form empties', async () => {
  confirmed = true;
  answer = [204, null];
  catalog = [lamp];
  press();
  press(); // a double click
  assert.deepEqual([save.disabled, remove.disabled], [true, true]);
  await settle();
  assert.deepEqual(deleted, [{ url: '/api/furniture/f1', method: 'DELETE' }]);
  assert.deepEqual(values(), ['', 'f2']);
  assert.deepEqual([choice.value, name.value, status.textContent], ['', '', 'Deleted "Sofa".']);
  assert.deepEqual([save.disabled, remove.disabled, changes], [false, false, 1]);
});

test('TC-06: a used entry shows the server message and stays chosen', async () => {
  pick('f2');
  answer = [409, { error: 'this entry is used in a saved design and cannot be deleted' }];
  press();
  await settle();
  assert.equal(status.textContent, 'this entry is used in a saved design and cannot be deleted');
  assert.equal(status.className, 'msg error');
  assert.deepEqual([choice.value, name.value, changes], ['f2', 'Lamp', 1]);
});

test('an entry that somebody else deleted: the message stays and the list is read again', async () => {
  answer = [404, { error: 'furniture not found' }];
  catalog = [];
  press();
  await settle();
  assert.deepEqual(values(), ['']);
  assert.deepEqual([status.textContent, name.value, changes], ['furniture not found', '', 2]);
});
