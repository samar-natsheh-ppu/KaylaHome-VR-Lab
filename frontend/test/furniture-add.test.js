// The administrator's add form (TC-04), with a few lines of fake DOM instead of a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, signOut, onCatalogChange } from '../public/api.js';
import { createAddFurnitureForm } from '../public/furniture-add-ui.js';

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
let answer; // what the fake server answers to the next POST
const sent = [];
globalThis.fetch = async (url, options = {}) => {
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (url === '/api/auth/login') return reply(200, { accessToken: 't', role });
  if (url === '/shared/approved-models.json') {
    return reply(200, { models: [{ modelKey: 'armchair_01', name: 'Armchair', widthM: 0.85, depthM: 0.85, heightM: 0.9 }] });
  }
  sent.push({ url, method: options.method, body: JSON.parse(options.body) });
  return reply(...answer);
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

let changes = 0;
onCatalogChange(() => { changes += 1; });
const root = createAddFurnitureForm();
const [, form, status] = root.children;
const [nameLabel, categoryLabel, modelLabel, add] = form.children;
const name = nameLabel.children[1];
const category = categoryLabel.children[1];
const model = modelLabel.children[1];
const submit = () => form.listeners.submit({ preventDefault() {} });
const fill = () => { name.value = 'Reading chair'; category.value = 'Seating'; model.value = 'armchair_01'; };
const enter = async (as) => { role = as; await signIn('a@example.test', 'long enough 12'); await settle(); };

test('only the administrator sees the form, with the approved models to choose from', async () => {
  assert.equal(root.hidden, true);
  await enter('Customer');
  assert.equal(root.hidden, true);
  signOut();
  await enter('Administrator');
  assert.equal(root.hidden, false);
  assert.deepEqual(model.children.map((o) => o.value), ['', 'armchair_01']);
});

test('TC-04: submitting sends the entry once, confirms it and asks for a new catalog read', async () => {
  fill();
  answer = [201, { name: 'Reading chair' }];
  submit();
  submit(); // a double click
  assert.equal(add.disabled, true);
  await settle();
  assert.deepEqual(sent, [{ url: '/api/furniture', method: 'POST', body: { name: 'Reading chair', category: 'Seating', modelKey: 'armchair_01' } }]);
  assert.equal(status.textContent, 'Added "Reading chair".');
  assert.equal(name.value, '');
  assert.equal(changes, 1);
  assert.equal(add.disabled, false);
});

test('a rejected entry shows the server message and keeps what was typed', async () => {
  fill();
  answer = [400, { error: 'name is required' }];
  submit();
  await settle();
  assert.equal(status.textContent, 'name is required');
  assert.equal(status.className, 'msg error');
  assert.equal(name.value, 'Reading chair');
  assert.equal(changes, 1);
});

test('signing out hides and empties the form', () => {
  signOut();
  assert.equal(root.hidden, true);
  assert.equal(name.value, '');
  assert.equal(status.textContent, '');
});
