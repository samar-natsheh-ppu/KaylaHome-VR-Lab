// The catalog list (TC-03), with a few lines of fake DOM instead of a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, signOut } from '../public/api.js';
import { mountCatalog } from '../public/catalog-ui.js';

function element() {
  const node = {
    children: [],
    listeners: {},
    append(...items) { node.children.push(...items); },
    replaceChildren(...items) { node.children = items; },
    addEventListener(type, listener) { node.listeners[type] = listener; },
  };
  return node;
}
globalThis.document = { createElement: element };
const textOf = (node) => (typeof node === 'string' ? node : (node.textContent ?? node.children.map(textOf).join('')));

let catalog; // what the fake server answers to the next catalog read
let role = 'Customer';
globalThis.fetch = async (url) => {
  if (url === '/api/auth/login') return { ok: true, status: 200, json: async () => ({ accessToken: 't', role }) };
  if (catalog === 'offline') throw new TypeError('network');
  return { ok: true, status: 200, json: async () => catalog };
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

const root = element();
mountCatalog(root, { registry: { spec: (key) => (key === 'sofa_01' ? {} : null) } });
const [, refresh, list, status] = root.children;
const sofa = { name: 'Three-seat sofa', category: 'Seating', modelKey: 'sofa_01', widthM: 2, depthM: 0.9, heightM: 0.85 };

test('TC-03: the catalog is read after sign-in and again on Refresh', async () => {
  assert.equal(root.hidden, true); // nothing is shown before signing in
  catalog = [sofa];
  await signIn('a@example.test', 'long enough 12');
  await settle();
  assert.equal(root.hidden, false);
  assert.deepEqual(list.children.map(textOf), ['Three-seat sofa (Seating) — 2 × 0.9 × 0.85 m']);

  catalog = [sofa, { ...sofa, name: 'Sideboard', category: 'Storage', modelKey: 'sideboard_99' }];
  refresh.listeners.click();
  assert.equal(status.textContent, 'Loading the catalog…');
  assert.equal(refresh.disabled, true);
  await settle();
  assert.equal(refresh.disabled, false);
  assert.equal(textOf(list.children[1]), 'Sideboard (Storage) — unavailable: unknown 3D model');
});

test('an empty catalog says so; a network error is shown and Refresh can be used again', async () => {
  catalog = [];
  refresh.listeners.click();
  await settle();
  assert.equal(list.children.length, 0);
  assert.equal(status.textContent, 'The catalog is empty.');

  catalog = 'offline';
  refresh.listeners.click();
  await settle();
  assert.equal(status.textContent, 'cannot reach the server');
  assert.equal(refresh.disabled, false);
});

test('signing out hides the catalog and clears the list', () => {
  signOut();
  assert.equal(root.hidden, true);
  assert.equal(list.children.length, 0);
});

test('FR-07: a customer gets "Place" on available entries; the administrator does not', async () => {
  const placed = [];
  const loaded = [];
  const planner = element();
  mountCatalog(planner, {
    registry: { spec: (key) => (key === 'sofa_01' ? {} : null) },
    onPlace: (entry) => placed.push(entry.name),
    onLoad: (entries) => loaded.push(entries.length),
  });
  const rows = () => planner.children[2].children;
  const button = (row) => row.children.find((child) => child.listeners?.click);
  catalog = [sofa, { ...sofa, name: 'Sideboard', modelKey: 'sideboard_99' }];
  await signIn('a@example.test', 'long enough 12');
  await settle();
  button(rows()[0]).listeners.click();
  assert.deepEqual(placed, ['Three-seat sofa']);
  assert.equal(button(rows()[1]), undefined);

  signOut();
  role = 'Administrator';
  await signIn('admin@example.test', 'long enough 12');
  await settle();
  assert.equal(button(rows()[0]), undefined);
  assert.deepEqual(loaded, [0, 2, 0, 2]); // empty at mount and at sign-out, so nothing old stays in VR
  signOut();
});
