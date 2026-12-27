// Removing furniture (KVR-14, FR-10, UC-10, TC-10): only the selected instance leaves the layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { createSelection } from '../public/selection.js';
import { createLayout } from '../public/layout.js';
import { createInteraction } from '../public/interaction.js';
import { createRegistry } from '../public/models.js';
import { createLayoutView } from '../public/layout-view.js';
import { mountLayoutPanel } from '../public/layout-ui.js';
import { createXrMenu } from '../public/xr-menu.js';
import { pickTarget } from '../public/picking.js';

// Just enough of the page for the panel and the VR menu: the drawn texts and their colours are collected.
const written = [];
function element(tag) {
  const node = { tag, children: [], textContent: '', listeners: {} };
  node.append = (...items) => node.children.push(...items);
  node.replaceChildren = (...items) => { node.children = items; };
  node.addEventListener = (type, listener) => { node.listeners[type] = listener; };
  if (tag === 'canvas') {
    const g = { fillRect() {}, fillText: (text) => written.push([text, g.fillStyle]) };
    node.getContext = () => g;
  }
  return node;
}
globalThis.document = { createElement: element };

const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const registry = createRegistry(models);
const remove = { type: 'button', action: 'remove' };

function make() {
  let n = 0;
  const selection = createSelection();
  const layout = createLayout({ specFor: (id) => registry.spec(id), newId: () => `item-${++n}`, selection });
  return { layout, ui: createInteraction(layout), selection };
}
// Two armchairs and a sofa; the second armchair is moved and turned.
function room() {
  const made = make();
  made.layout.place('armchair_01', -1.5, 1);
  made.layout.place('armchair_01', 1, 1);
  made.layout.place('sofa_01', 0, -1);
  made.layout.select('item-2');
  made.layout.rotate();
  made.layout.move(1.2, 0.5);
  made.layout.select(null);
  return made;
}
const ids = (layout) => layout.items().map((i) => i.itemId);

test('TC-10: of two instances of one model only the selected one is removed', () => {
  const { layout, ui } = room();
  const before = layout.items();
  layout.select('item-1');
  assert.deepEqual(ui.activate(remove), { ok: true, message: 'Removed.' });
  assert.deepEqual(layout.items(), before.slice(1)); // the others keep their IDs, positions and angles
  assert.equal(layout.selectedId(), null);
});

test('a piece that was moved and turned is removed, and the others stay as they are', () => {
  const { layout, ui } = room();
  const before = layout.items();
  assert.deepEqual([before[1].posX, before[1].posZ, before[1].yawDeg], [1.2, 0.5, 15]);
  layout.select('item-2');
  ui.activate(remove);
  assert.deepEqual(layout.items(), [before[0], before[2]]);
});

test('without a selection, or for a piece that is already gone, nothing changes', () => {
  const { layout, ui, selection } = room();
  const before = layout.items();
  assert.deepEqual(ui.activate(remove), { ok: false, message: 'Not removed: select a piece first.' });
  selection.set('no-such-piece'); // even a wrong ID in the selection removes nothing
  assert.equal(ui.activate(remove).ok, false);
  assert.deepEqual(layout.items(), before);
  selection.set(null);
  layout.select('item-1');
  ui.activate(remove);
  layout.select('item-1'); // a removed piece cannot be selected again
  assert.equal(layout.selectedId(), null);
  assert.equal(ui.activate(remove).ok, false);
  assert.deepEqual(ids(layout), ['item-2', 'item-3']);
});

test('the last piece can be removed, and the same catalog entry can be placed again', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  ui.activate(remove);
  assert.deepEqual(layout.items(), []);
  ui.activate({ type: 'catalog', furnitureId: 'sofa_01' });
  assert.equal(ui.activate({ type: 'floor', x: 0, z: 0 }).message, 'Placed.');
  assert.deepEqual(ids(layout), ['item-2']); // a new instance with a new ID
});

test('pressing Remove while choosing a place removes nothing and keeps the choice', () => {
  const { layout, ui } = room();
  ui.activate({ type: 'catalog', furnitureId: 'floor_lamp_01' });
  assert.equal(ui.activate(remove).ok, false);
  assert.equal(ui.placing(), 'floor_lamp_01');
  assert.equal(layout.items().length, 3);
});

test('a piece whose model is unavailable can still be removed', () => {
  let known = true;
  const layout = createLayout({ specFor: () => (known ? registry.spec('sofa_01') : null), newId: () => 'item-1' });
  layout.place('gone', 0, 0);
  known = false; // its catalog entry disappeared
  layout.select('item-1');
  assert.equal(layout.remove().ok, true);
  assert.deepEqual(layout.items(), []);
});

test('OBSERVER: after removing, every observer sees no selection and both buttons are off', () => {
  const root = element('section');
  let presses = 0;
  const panel = mountLayoutPanel(root, { onRemove: () => { presses += 1; } });
  const [, , chosen, rotateButton, removeButton] = root.children;
  const menu = createXrMenu();
  const { layout, ui, selection } = make();
  const vrColour = (label) => written.filter(([text]) => text === label).at(-1)[1];
  assert.equal(removeButton.disabled, true);
  assert.equal(vrColour('Remove'), '#8b8f98'); // grey
  const seen = [];
  selection.subscribe((itemId) => { seen.push([itemId, layout.items().length]); panel.showSelected(itemId); });
  selection.subscribe((itemId) => {
    panel.setCanRotate(itemId !== null); menu.setCanRotate(itemId !== null);
    panel.setCanRemove(itemId !== null); menu.setCanRemove(itemId !== null);
  });
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  assert.equal(removeButton.disabled, false);
  assert.equal(vrColour('Remove'), '#ffffff');
  removeButton.listeners.click();
  assert.equal(presses, 1);
  ui.activate(remove);
  panel.render(layout.items(), () => 'Sofa');
  assert.deepEqual(seen.at(-1), [null, 0]); // told once, with the piece already gone
  assert.deepEqual([removeButton.disabled, rotateButton.disabled], [true, true]);
  assert.deepEqual([vrColour('Remove'), vrColour('Rotate 15°')], ['#8b8f98', '#8b8f98']);
  assert.equal(chosen.textContent, 'Selected: nothing');
  assert.equal(root.children.at(-1).children.length, 0);
});

test('the 3D object is taken out and only its own shapes and materials are freed', () => {
  const { layout, ui } = room();
  const view = createLayoutView({ parent: new Group(), registry, modelKeyFor: (id) => id });
  view.sync(layout.items());
  const freed = new Map(); // itemId -> number of disposed resources
  for (const object of view.root.children) {
    const { itemId } = object.userData;
    freed.set(itemId, 0);
    object.traverse(({ geometry, material }) => {
      for (const resource of [geometry, material]) {
        resource?.addEventListener('dispose', () => freed.set(itemId, freed.get(itemId) + 1));
      }
    });
  }
  layout.select('item-1');
  ui.activate(remove);
  view.sync(layout.items());
  assert.deepEqual(view.root.children.map((o) => o.userData.itemId), ['item-2', 'item-3']);
  assert.ok(freed.get('item-1') > 0);
  assert.deepEqual([freed.get('item-2'), freed.get('item-3')], [0, 0]);
});

test('a removed piece cannot be picked any more', () => {
  const { layout, ui } = make();
  const world = new Group();
  const view = createLayoutView({ parent: world, registry, modelKeyFor: (id) => id });
  layout.place('sofa_01', 0, 0);
  view.sync(layout.items());
  const down = new Raycaster(new Vector3(0, 3, 0), new Vector3(0, -1, 0));
  assert.equal(pickTarget(down, { pieces: view.root, world }).type, 'item');
  layout.select('item-1');
  ui.activate(remove);
  view.sync(layout.items());
  assert.equal(pickTarget(down, { pieces: view.root, world }).type, 'floor');
});

test('a ray on the VR Remove button answers the button, never the floor behind it, even when grey', () => {
  const menu = createXrMenu();
  menu.group.position.set(0, 1, 0);
  menu.group.rotation.set(0, 0, 0);
  menu.group.visible = true;
  menu.group.updateMatrixWorld(true);
  // Aimed through the button towards the floor behind it.
  const from = new Vector3(-0.18, 2.5, 1);
  const ray = new Raycaster(from, new Vector3(-0.18, 1.405, 0).sub(from).normalize());
  assert.equal(pickTarget(ray, { world: new Group() }).type, 'floor'); // without the button: the floor
  for (const can of [false, true]) {
    menu.setCanRemove(can);
    assert.deepEqual(pickTarget(ray, { menu: menu.buttons(), world: new Group() }), remove);
  }
});
