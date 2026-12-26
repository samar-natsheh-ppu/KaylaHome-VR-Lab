// The administrator page (FR-03 to FR-06), with a few lines of fake DOM instead of a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { signIn, signOut } from '../public/api.js';
import { mountAccount } from '../public/auth-ui.js';
import { adminViews, mountAdmin } from '../public/admin-ui.js';

function element(tag) {
  const node = {
    tag,
    children: [],
    listeners: {},
    textContent: '',
    append(...items) { node.children.push(...items); },
    replaceChildren(...items) { node.children = items; },
    addEventListener(type, listener) { node.listeners[type] = listener; },
    reset() { for (const child of node.children) if (typeof child !== 'string') { child.value = ''; child.reset(); } },
  };
  return node;
}
globalThis.document = { createElement: element };
const all = (node, tag) => (typeof node === 'string' ? [] : [...(node.tag === tag ? [node] : []), ...node.children.flatMap((c) => all(c, tag))]);
const textOf = (node) => (typeof node === 'string' ? node : node.textContent || node.children.map(textOf).join(''));

const models = [{ modelKey: 'coffee_table_01', name: 'Coffee table', widthM: 1.1, depthM: 0.6, heightM: 0.45 }];
const table1 = { furnitureId: 'f1', name: 'Coffee table', category: 'Tables', modelKey: 'coffee_table_01', widthM: 1.1, depthM: 0.6, heightM: 0.45 };
const odd = { ...table1, furnitureId: 'f2', name: '<b>x</b>', modelKey: 'sideboard_99' };
let catalog = [table1, odd];
let role = 'Customer';
let answer; // what the fake server answers to the next DELETE
const calls = [];
globalThis.fetch = async (url, options = {}) => {
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (url === '/api/auth/login') return reply(200, { accessToken: 't', role });
  if (url === '/shared/approved-models.json') return reply(200, { models });
  calls.push(`${options.method} ${url}`);
  return options.method === 'GET' ? reply(200, catalog) : reply(...answer);
};
let confirmed = true;
const questions = [];
globalThis.confirm = (question) => { questions.push(question); return confirmed; };
const settle = async () => { for (let i = 0; i < 3; i += 1) await new Promise((r) => setImmediate(r)); };
const enter = async (as) => { role = as; await signIn('a@example.test', 'long enough 12'); await settle(); };

const account = element('section');
mountAccount(account, { views: adminViews, canRegister: false });
const page = element('section');
mountAdmin(page, { models });
const [dashboard] = page.children;
const rows = () => all(dashboard, 'tbody')[0].children;
const buttons = (row) => all(row, 'button');
const edit = () => dashboard.children[1].children[1];
const outcome = () => dashboard.children[0].children.at(-1);

test('the page signs in only: no "Register", and nothing to manage before signing in', () => {
  assert.deepEqual(all(account, 'button').map(textOf), ['Sign in', 'Sign out']);
  assert.equal(dashboard.hidden, true);
  assert.deepEqual(calls, []);
});

test('NFR-02: a customer is told there is no access, and no catalog is read for the page', async () => {
  await enter('Customer');
  assert.equal(dashboard.hidden, true);
  assert.match(textOf(account), /This page is for the catalog administrator/);
  assert.deepEqual(calls, []);
  signOut();
});

test('TC-03: the administrator sees the catalog as a table, with names shown as text', async () => {
  await enter('Administrator');
  assert.equal(dashboard.hidden, false);
  assert.deepEqual(rows().map((r) => r.children.slice(0, 4).map(textOf)), [
    ['Coffee table', 'Tables', 'coffee_table_01', '1.1 × 0.6 × 0.45 m'],
    ['<b>x</b>', 'Tables', 'sideboard_99 (unavailable)', '1.1 × 0.6 × 0.45 m'],
  ]);
  assert.deepEqual(buttons(rows()[0]).map(textOf), ['Edit', 'Delete']);
});

test('TC-05: "Edit" in a row fills the edit form with that entry', () => {
  buttons(rows()[0])[0].listeners.click();
  const [choiceLabel, nameLabel] = edit().children[1].children;
  assert.deepEqual([choiceLabel.children[1].value, nameLabel.children[1].value], ['f1', 'Coffee table']);
});

test('while a save is running, "Edit" on another row does not take over the form', async () => {
  const form = edit().children[1];
  answer = [200, table1];
  form.listeners.submit({ preventDefault() {} });
  buttons(rows()[1])[0].listeners.click();
  assert.equal(form.children[0].children[1].value, 'f1');
  await settle();
  assert.equal(form.children[1].children[1].value, 'Coffee table');
});

test('TC-06: "Delete" in a row asks first; a refusal names the entry; a delete reads the table again', async () => {
  const deletes = () => calls.filter((c) => c.startsWith('DELETE'));
  confirmed = false;
  buttons(rows()[1])[1].listeners.click();
  assert.deepEqual([questions.at(-1), deletes()], ['Delete "<b>x</b>" from the catalog? This cannot be undone.', []]);
  confirmed = true;
  answer = [409, { error: 'this entry is used in a saved design and cannot be deleted' }];
  buttons(rows()[0])[1].listeners.click();
  await settle();
  assert.equal(outcome().textContent, 'Coffee table: this entry is used in a saved design and cannot be deleted');
  assert.equal(rows().length, 2);
  answer = [204, null];
  catalog = [table1];
  buttons(rows()[1])[1].listeners.click();
  await settle();
  assert.deepEqual(deletes(), ['DELETE /api/furniture/f1', 'DELETE /api/furniture/f2']);
  assert.equal(outcome().textContent, 'Deleted "<b>x</b>".');
  assert.equal(rows().length, 1);
});

test('signing out hides the dashboard and empties the table', () => {
  signOut();
  assert.equal(dashboard.hidden, true);
  assert.equal(rows().length, 0);
  assert.equal(outcome().textContent, '');
});

test('the planner keeps no administrator forms and links the administrator to the page', async () => {
  const planner = element('section');
  mountAccount(planner);
  await enter('Administrator');
  assert.equal(all(planner, 'select').length, 0);
  const [link] = all(planner, 'a');
  assert.equal(link.href, '/admin.html');
  const onward = all(planner, 'p').find((p) => p.children.includes(link));
  assert.equal(onward.hidden, false);
  signOut();
  await enter('Customer');
  assert.equal(onward.hidden, true);
  signOut();
});

test('the administrator page loads no 3D library', () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    for (const [, from] of source.matchAll(/from '([^']+)'/g)) {
      assert.ok(from.startsWith('./'), `${file} imports ${from}`);
      visit(from.slice(2));
    }
  };
  visit('admin.js');
  assert.ok(!fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8').includes('three'));
});
