// The administrator's edit form (TC-05), with a few lines of fake DOM instead of a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, signOut, catalogChanged } from '../public/api.js';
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

let role = 'Customer';
let answer; // what the fake server answers to the next PUT
let catalog = [{ furnitureId: 'f1', name: 'Coffee table', category: 'Tables', modelKey: 'coffee_table_01' }];
const sent = [];
let reads = 0;
globalThis.fetch = async (url, options = {}) => {
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (url === '/api/auth/login') return reply(200, { accessToken: 't', role });
  if (url === '/shared/approved-models.json') {
    return reply(200, { models: [{ modelKey: 'coffee_table_01', name: 'Coffee table', widthM: 1.1, depthM: 0.6, heightM: 0.45 }] });
  }
  if (options.method === 'GET') { reads += 1; return reply(200, catalog); }
  sent.push({ url, method: options.method, body: JSON.parse(options.body) });
  return reply(...answer);
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

const root = createEditFurnitureForm();
const [, form, status] = root.children;
const [choiceLabel, nameLabel, categoryLabel, , save] = form.children;
const choice = choiceLabel.children[1];
const name = nameLabel.children[1];
const category = categoryLabel.children[1];
const model = form.children[3].children[1];
const submit = () => form.listeners.submit({ preventDefault() {} });
const enter = async (as) => { role = as; await signIn('a@example.test', 'long enough 12'); await settle(); await settle(); };
const pick = (id) => { choice.value = id; choice.listeners.change(); };

test('only the administrator sees the form; choosing an entry fills its current values', async () => {
  assert.equal(root.hidden, true);
  await enter('Customer');
  assert.equal(root.hidden, true);
  assert.equal(reads, 0);
  signOut();
  await enter('Administrator');
  assert.equal(root.hidden, false);
  assert.deepEqual(choice.children.map((o) => o.value), ['', 'f1']);
  pick('f1');
  assert.deepEqual([name.value, category.value, model.value], ['Coffee table', 'Tables', 'coffee_table_01']);
});

test('TC-05: saving sends the change once and reads the catalog again', async () => {
  name.value = 'Oak table';
  answer = [200, { furnitureId: 'f1', name: 'Oak table', category: 'Tables' }];
  catalog = [{ ...catalog[0], name: 'Oak table' }];
  const before = reads;
  submit();
  submit(); // a double click
  assert.equal(save.disabled, true);
  await settle();
  await settle();
  assert.deepEqual(sent, [{ url: '/api/furniture/f1', method: 'PUT', body: { name: 'Oak table', category: 'Tables', modelKey: 'coffee_table_01' } }]);
  assert.equal(status.textContent, 'Saved "Oak table".');
  assert.equal(choice.value, 'f1');
  assert.equal(reads, before + 1);
  assert.equal(save.disabled, false);
});

test('TC-05: a refused model change shows the server message and keeps what was typed', async () => {
  name.value = 'Another name';
  answer = [409, { error: 'this entry is used in a saved design, so its model cannot change' }];
  submit();
  await settle();
  assert.equal(status.textContent, 'this entry is used in a saved design, so its model cannot change');
  assert.equal(status.className, 'msg error');
  assert.equal(name.value, 'Another name');
});

test('a catalog change made elsewhere keeps the typed text; a removed entry empties the form', async () => {
  catalog = [...catalog, { furnitureId: 'f2', name: 'Armchair', category: 'Seating', modelKey: 'armchair_01' }];
  catalogChanged();
  await settle();
  assert.deepEqual(choice.children.map((o) => o.value), ['', 'f1', 'f2']);
  assert.equal(name.value, 'Another name');
  catalog = [catalog[1]];
  catalogChanged();
  await settle();
  assert.deepEqual([choice.value, name.value], ['', '']);
});

test('signing out hides and empties the form', () => {
  pick('f2');
  signOut();
  assert.equal(root.hidden, true);
  assert.deepEqual([choice.children.length, name.value, status.textContent], [0, '', '']);
});
