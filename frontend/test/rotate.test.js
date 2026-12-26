// Rotating furniture (KVR-13, FR-09, TC-09): 15 degrees per activation, only the selected piece, inside the room.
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
const rotate = { type: 'button', action: 'rotate' };

function make(known = (id) => registry.spec(id)) {
  let n = 0;
  const selection = createSelection();
  const layout = createLayout({ specFor: known, newId: () => `item-${++n}`, selection });
  return { layout, ui: createInteraction(layout), selection };
}
const yaws = (layout) => layout.items().map((i) => i.yawDeg);

test('TC-09: each activation adds 15 degrees, and after 345 comes 0', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  assert.deepEqual(ui.activate(rotate), { ok: true, message: 'Rotated to 15°.' });
  for (let i = 1; i < 23; i++) ui.activate(rotate);
  assert.deepEqual(yaws(layout), [345]);
  assert.equal(ui.activate(rotate).message, 'Rotated to 0°.');
  assert.deepEqual(yaws(layout), [0]);
  assert.equal(layout.selectedId(), 'item-1'); // it stays selected for the next activation
});

test('TC-09: only the selected piece turns, and it stays where it is', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, -1);
  layout.place('armchair_01', 1, 1);
  layout.place('armchair_01', -1, 1);
  layout.select('item-2');
  ui.activate(rotate);
  ui.activate(rotate);
  assert.deepEqual(layout.items().map((i) => [i.posX, i.posZ, i.yawDeg]), [[0, -1, 0], [1, 1, 30], [-1, 1, 0]]);
});

test('TC-09: a turn that would cross a wall is refused and the previous angle stays', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, 1.0); // fits at 0 and 15 degrees, not at 30
  layout.select('item-1');
  assert.equal(ui.activate(rotate).ok, true);
  const before = layout.items();
  assert.deepEqual(ui.activate(rotate), { ok: false, message: 'Not rotated: it would go through a wall.' });
  ui.activate(rotate);
  assert.deepEqual(layout.items(), before);
  assert.equal(layout.selectedId(), 'item-1');
});

test('the turned footprint counts: touching a wall is fine, and a later move uses the new angle', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  for (let i = 0; i < 6; i++) ui.activate(rotate); // 90 degrees: now 0.9 m wide and 2 m deep
  assert.equal(layout.move(1.75, 0).ok, true); // the side touches the wall; not possible at 0 degrees
  assert.equal(layout.move(0, 1.4).ok, false); // too close to the front wall while turned
  assert.equal(ui.activate(rotate).ok, false); // turning back towards 2 m wide would cross the side wall
  assert.deepEqual(yaws(layout), [90]);
});

test('without a selection, or while placing, nothing turns', () => {
  const { layout, ui } = make();
  layout.place('sofa_01', 0, 0);
  assert.deepEqual(ui.activate(rotate), { ok: false, message: 'Not rotated: select a piece first.' });
  layout.select('item-1');
  ui.activate({ type: 'catalog', furnitureId: 'armchair_01' });
  assert.equal(ui.activate(rotate).ok, false);
  assert.equal(ui.placing(), 'armchair_01'); // still waiting for a floor position
  assert.deepEqual(yaws(layout), [0]);
});

test('a piece whose model is unavailable is not turned', () => {
  let available = true;
  const { layout, ui } = make((id) => (available ? registry.spec(id) : null));
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  available = false;
  assert.equal(ui.activate(rotate).message, 'Not rotated: this 3D model is unavailable.');
  assert.deepEqual(yaws(layout), [0]);
});

test('OBSERVER: the Rotate buttons follow the selection', () => {
  const root = element('section');
  let presses = 0;
  const panel = mountLayoutPanel(root, { onRotate: () => { presses += 1; } });
  const button = root.children.find((child) => child.tag === 'button');
  const menu = createXrMenu();
  const { layout, selection } = make();
  const vrColour = () => written.filter(([text]) => text === 'Rotate 15°').at(-1)[1];
  assert.equal(button.disabled, true);
  assert.equal(vrColour(), '#8b8f98'); // grey
  selection.subscribe((itemId) => { panel.setCanRotate(itemId !== null); menu.setCanRotate(itemId !== null); });
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  assert.equal(button.disabled, false);
  assert.equal(vrColour(), '#ffffff');
  button.listeners.click();
  assert.equal(presses, 1);
  layout.clear();
  assert.equal(button.disabled, true);
  assert.equal(vrColour(), '#8b8f98');
});

test('a ray on the VR Rotate button answers the button, not the floor behind it', () => {
  const menu = createXrMenu();
  menu.group.position.set(0, 0, 0);
  menu.group.rotation.set(0, 0, 0);
  menu.group.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(-0.18, 0.31, 1), new Vector3(0, 0, -1));
  assert.equal(pickTarget(ray, { menu: menu.buttons(), world: new Group() }), null); // hidden outside VR
  menu.group.visible = true;
  assert.deepEqual(pickTarget(ray, { menu: menu.buttons(), world: new Group() }), rotate);
  menu.setButtons([{ label: 'Armchair', target: { type: 'catalog', furnitureId: 'a' } }]);
  menu.setButtons([]); // reading the catalog again does not remove Rotate
  assert.equal(menu.buttons().length, 2); // Rotate and Remove (KVR-14)
});

test('the scene and the panel show the new angle', () => {
  const { layout, ui } = make();
  const world = new Group();
  const view = createLayoutView({ parent: world, registry, modelKeyFor: (id) => id });
  const root = element('section');
  const panel = mountLayoutPanel(root);
  layout.place('sofa_01', 0, 0);
  layout.select('item-1');
  ui.activate(rotate);
  view.sync(layout.items());
  panel.render(layout.items(), () => 'Sofa');
  assert.ok(Math.abs(view.root.children[0].rotation.y - Math.PI / 12) < 1e-9);
  assert.equal(root.children.at(-1).children[0].children[0], '1. Sofa at x 0, z 0, turned 15°');
});
