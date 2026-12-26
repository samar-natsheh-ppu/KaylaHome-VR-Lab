// The selection and its observers (OBSERVER PATTERN).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSelection } from '../public/selection.js';
import { createLayout } from '../public/layout.js';
import { mountLayoutPanel } from '../public/layout-ui.js';
import { createXrMenu } from '../public/xr-menu.js';

// Just enough of the page for the panel and the VR menu: the written texts are collected.
const written = [];
function element(tag) {
  const node = { tag, children: [], textContent: '' };
  node.append = (...items) => node.children.push(...items);
  node.replaceChildren = (...items) => { node.children = items; };
  node.addEventListener = () => {};
  if (tag === 'canvas') node.getContext = () => ({ fillRect() {}, fillText: (text) => written.push(text) });
  return node;
}
globalThis.document = { createElement: element };

const spec = () => ({ widthM: 0.5, depthM: 0.5 });
let n = 0;
const make = (selection) => createLayout({ specFor: spec, newId: () => `item-${++n}`, selection });

test('every observer is told about a change, each on its own', () => {
  const selection = createSelection();
  const seen = { highlight: [], name: [] };
  selection.subscribe((id) => seen.highlight.push(id));
  const stop = selection.subscribe((id) => seen.name.push(id));
  selection.set('a');
  selection.set('a'); // unchanged: nobody is told
  stop();
  selection.set(null);
  assert.deepEqual(seen, { highlight: [null, 'a', null], name: [null, 'a'] });
});

test('the layout tells the observers when a piece is selected, moved away from or cleared', () => {
  const selection = createSelection();
  const layout = make(selection);
  const seen = [];
  selection.subscribe((id) => seen.push([id, layout.items().length]));
  layout.place('f', 0, 0);
  const [{ itemId }] = layout.items();
  layout.select(itemId);
  layout.move(1, 1); // still selected: the selection itself did not change
  layout.select(null);
  layout.select('no-such-piece');
  layout.select(itemId);
  layout.clear(); // the observers see the emptied layout
  assert.deepEqual(seen, [[null, 0], [itemId, 1], [null, 1], [itemId, 1], [null, 0]]);
});

test('the side panel names the selected piece and marks it in the list', () => {
  const root = element('section');
  const panel = mountLayoutPanel(root);
  const [, , chosen] = root.children;
  const list = root.children.at(-1);
  const lines = () => list.children.map((li) => li.children[0]);
  assert.equal(chosen.textContent, 'Selected: nothing');
  const items = [{ itemId: 'a', furnitureId: 'sofa', posX: 0, posZ: 0 }, { itemId: 'b', furnitureId: 'lamp', posX: 1, posZ: 1 }];
  panel.render(items, (id) => id.toUpperCase());
  panel.showSelected('b');
  assert.equal(chosen.textContent, 'Selected: LAMP');
  assert.deepEqual(lines(), ['1. SOFA at x 0, z 0', '2. LAMP at x 1, z 1 (selected)']);
  panel.render(items, (id) => `new ${id}`); // the catalog was read again: the new name is shown
  assert.equal(chosen.textContent, 'Selected: new lamp');
  panel.showSelected(null);
  assert.equal(chosen.textContent, 'Selected: nothing');
  assert.ok(lines().every((line) => !line.includes('(selected)')));
});

test('the VR menu names the selected piece, without becoming a button', () => {
  const menu = createXrMenu();
  menu.group.visible = true;
  assert.equal(written.at(-1), 'Selected: nothing');
  menu.showSelected('Armchair');
  assert.equal(written.at(-1), 'Selected: Armchair');
  menu.showSelected(null);
  assert.equal(written.at(-1), 'Selected: nothing');
  assert.deepEqual(menu.buttons().map((b) => b.userData.target.type), ['button', 'button']); // Rotate and Remove
});
