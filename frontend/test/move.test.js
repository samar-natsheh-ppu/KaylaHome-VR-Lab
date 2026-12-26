// Moving furniture (KVR-12, TC-08): select a placed piece, then point at its new spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { createLayout } from '../public/layout.js';
import { createInteraction } from '../public/interaction.js';
import { pickTarget } from '../public/picking.js';
import { createRegistry } from '../public/models.js';
import { createLayoutView } from '../public/layout-view.js';

const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const registry = createRegistry(models);
const floor = (x, z) => ({ type: 'floor', x, z });
const piece = (itemId, spot = null) => ({ type: 'item', itemId, floor: spot });

function make(known = (id) => registry.spec(id)) {
  let n = 0;
  const layout = createLayout({ specFor: known, newId: () => `item-${++n}` });
  layout.place('sofa_01', 0, -1);
  layout.place('floor_lamp_01', 1, 1);
  return { layout, ui: createInteraction(layout) };
}
const positions = (layout) => layout.items().map((i) => [i.itemId, i.posX, i.posZ]);
const start = [['item-1', 0, -1], ['item-2', 1, 1]];

test('TC-08: a valid move changes only the selected piece', () => {
  const { layout, ui } = make();
  assert.equal(ui.activate(piece('item-2')).ok, true);
  assert.equal(layout.selectedId(), 'item-2');
  assert.deepEqual(positions(layout), start); // selecting moves nothing
  assert.deepEqual(ui.activate(floor(-1.5, 0.25)), { ok: true, message: 'Moved.' });
  assert.deepEqual(positions(layout), [['item-1', 0, -1], ['item-2', -1.5, 0.25]]);
  assert.equal(layout.items()[1].yawDeg, 0);
  assert.equal(layout.selectedId(), null); // one selection moves once
  assert.equal(ui.activate(floor(0, 0)).ok, false);
});

test('TC-08: an invalid position keeps the previous one and the piece stays selected', () => {
  const { layout, ui } = make();
  ui.activate(piece('item-1'));
  assert.equal(ui.activate(floor(1.5, 0)).message, 'Not moved: it would go through a wall.'); // the sofa is 2 m wide
  assert.equal(ui.activate(null).message, 'Not moved: that spot is outside the room.');
  assert.deepEqual(positions(layout), start);
  assert.equal(layout.selectedId(), 'item-1');
  assert.equal(ui.activate(floor(1.2, 0)).ok, true); // touching the wall is allowed
  assert.deepEqual(positions(layout)[0], ['item-1', 1.2, 0]);
});

test('TC-08: without a selection nothing moves', () => {
  const { layout, ui } = make();
  assert.equal(ui.activate(floor(0, 0)).ok, false);
  assert.deepEqual(layout.move(0, 0), { ok: false, reason: 'select a piece first' });
  layout.select('no-such-item');
  assert.equal(layout.selectedId(), null);
  assert.deepEqual(positions(layout), start);
});

test('pointing at another piece selects that one instead', () => {
  const { layout, ui } = make();
  ui.activate(piece('item-1'));
  ui.activate(piece('item-2', floor(0.5, 0.5)));
  assert.equal(layout.selectedId(), 'item-2');
  assert.deepEqual(positions(layout), start);
});

test('the floor behind the selected piece moves it a short way', () => {
  const { layout, ui } = make();
  ui.activate(piece('item-1'));
  assert.equal(ui.activate(piece('item-1', floor(0.2, -1.1))).ok, true);
  assert.deepEqual(positions(layout)[0], ['item-1', 0.2, -1.1]);
});

test('while placing, pointing at a piece places on the floor behind it (pieces may overlap)', () => {
  const { layout, ui } = make();
  ui.activate(piece('item-1'));
  ui.activate({ type: 'catalog', furnitureId: 'armchair_01' });
  assert.equal(layout.selectedId(), null);
  assert.equal(ui.activate(piece('item-1', floor(0, -1))).message, 'Placed.');
  assert.deepEqual(positions(layout), [...start, ['item-3', 0, -1]]);
});

test('a piece whose model is unavailable cannot be moved; signing out drops the selection', () => {
  let available = true;
  const { layout, ui } = make((id) => (available ? registry.spec(id) : null));
  ui.activate(piece('item-2'));
  available = false;
  assert.equal(ui.activate(floor(0, 0)).message, 'Not moved: this 3D model is unavailable.');
  assert.deepEqual(positions(layout), start);
  layout.clear();
  assert.equal(layout.selectedId(), null);
});

test('TC-08: the mouse or hand ray finds the placed piece, and the floor behind it', () => {
  const world = new Group();
  world.position.z = -1.2; // as in main.js
  const view = createLayoutView({ parent: world, registry, modelKeyFor: (id) => id });
  view.sync([
    { itemId: 'item-1', furnitureId: 'sofa_01', posX: 0, posZ: -1, yawDeg: 0 },
    { itemId: 'item-2', furnitureId: 'floor_lamp_01', posX: 1, posZ: 1, yawDeg: 0 },
  ]);
  const down = (x, z) => new Raycaster(new Vector3(x, 3, z - 1.2), new Vector3(0, -1, 0));
  const hit = pickTarget(down(0.1, -1), { pieces: view.root, world });
  assert.equal(hit.type, 'item');
  assert.equal(hit.itemId, 'item-1');
  assert.ok(Math.abs(hit.floor.x - 0.1) < 1e-9 && Math.abs(hit.floor.z + 1) < 1e-9, 'room coordinates');
  assert.equal(pickTarget(down(1, 1), { pieces: view.root, world }).itemId, 'item-2');
  assert.equal(pickTarget(down(-1.5, 1), { pieces: view.root, world }).type, 'floor');
});

test('only the selected piece is highlighted, and it looks as before afterwards', () => {
  const view = createLayoutView({ parent: new Group(), registry, modelKeyFor: (id) => id });
  const items = ['sofa_01', 'floor_lamp_01'].map((id, i) => ({ itemId: `item-${i + 1}`, furnitureId: id, posX: i, posZ: 0, yawDeg: 0 }));
  const look = () => view.root.children.map((object) => {
    const parts = [];
    object.traverse(({ material }) => material && parts.push([material.emissive.getHex(), material.opacity, material.transparent]));
    return parts;
  });
  view.sync(items);
  const plain = look();
  view.setSelected('item-2');
  assert.deepEqual(look()[0], plain[0]);
  assert.ok(look()[1].every(([tint, opacity, see]) => tint === 0xb36b00 && opacity === 0.6 && see));
  view.setSelected(null);
  assert.deepEqual(look(), plain);
});
