// Placing furniture (KVR-11, TC-07): the room rule, the two-step choose-then-place, and picking the floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { fitsRoom, halfExtents } from '../../shared/geometry.js';
import { createLayout } from '../public/layout.js';
import { createInteraction } from '../public/interaction.js';
import { pickTarget } from '../public/picking.js';
import { createRegistry } from '../public/models.js';
import { createLayoutView } from '../public/layout-view.js';

const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const registry = createRegistry(models);
const SPECS = { sofa: registry.spec('sofa_01'), lamp: registry.spec('floor_lamp_01') };
let n = 0;
const make = () => createLayout({ specFor: (id) => SPECS[id] ?? null, newId: () => `item-${++n}` });

test('the whole footprint must be inside the walls; touching a wall is allowed', () => {
  assert.deepEqual(halfExtents(SPECS.sofa, 0), { x: 1, z: 0.45 });
  assert.equal(fitsRoom(SPECS.sofa, 1.2, 0, 0), true);   // touches the right wall at x = 2.2
  assert.equal(fitsRoom(SPECS.sofa, 1.201, 0, 0), false);
  assert.equal(fitsRoom(SPECS.sofa, -1.2, -1.4, 0), true); // left and back walls
  assert.equal(fitsRoom(SPECS.sofa, 0, -1.401, 0), false);
  assert.equal(fitsRoom(SPECS.sofa, 0, 1.0, 90), false); // turned, its 2 m side would cross z = 1.85
  assert.equal(fitsRoom(SPECS.sofa, NaN, 0, 0), false);
});

test('TC-07: two placements of the same furniture are two distinct pieces, on the floor, unrotated', () => {
  const layout = make();
  const a = layout.place('lamp', 0, 0);
  const b = layout.place('lamp', 0, 0); // overlap is allowed (BR-04)
  assert.equal(a.ok && b.ok, true);
  assert.notEqual(a.item.itemId, b.item.itemId);
  assert.deepEqual(layout.items().map((i) => [i.furnitureId, i.posX, i.posZ, i.yawDeg]), [['lamp', 0, 0, 0], ['lamp', 0, 0, 0]]);
});

test('TC-07: placing through a wall or an unavailable model adds nothing', () => {
  const layout = make();
  assert.deepEqual(layout.place('sofa', 1.5, 0), { ok: false, reason: 'it would go through a wall' });
  assert.deepEqual(layout.place('unknown', 0, 0), { ok: false, reason: 'this 3D model is unavailable' });
  assert.deepEqual(layout.items(), []);
});

test('positions are kept to the millimetre and callers cannot change the layout from outside', () => {
  const layout = make();
  layout.place('lamp', 0.123456, -0.5);
  const [item] = layout.items();
  assert.equal(item.posX, 0.123);
  item.posX = 99;
  assert.equal(layout.items()[0].posX, 0.123);
  layout.clear();
  assert.deepEqual(layout.items(), []);
});

test('choose, then point at the floor: one choice places one piece', () => {
  const layout = make();
  const ui = createInteraction(layout);
  const floor = { type: 'floor', x: 0, z: 0 };
  assert.equal(ui.activate(floor).ok, false); // nothing chosen yet
  ui.activate({ type: 'catalog', furnitureId: 'sofa' });
  assert.equal(ui.activate(null).message, 'Not placed: that spot is outside the room.');
  assert.equal(ui.activate({ type: 'floor', x: 2, z: 0 }).message, 'Not placed: it would go through a wall.');
  assert.equal(ui.placing(), 'sofa'); // still waiting for a good spot
  assert.equal(ui.activate(floor).ok, true);
  assert.equal(ui.activate(floor).ok, false); // a repeated click or pinch adds nothing
  assert.equal(layout.items().length, 1);
  ui.activate({ type: 'catalog', furnitureId: 'sofa' });
  ui.reset();
  assert.equal(ui.activate(floor).ok, false);
});

test('pointing gives a menu button or a floor point in room coordinates, and nothing outside the room', () => {
  const world = new Group();
  world.position.z = -1.2; // as in main.js
  const down = (x, z) => new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0));
  const floor = pickTarget(down(1, -0.2), { world });
  assert.equal(floor.type, 'floor');
  assert.ok(Math.abs(floor.x - 1) < 1e-9 && Math.abs(floor.z - 1) < 1e-9, 'room coordinates');
  assert.equal(pickTarget(down(2.3, -1.2), { world }), null);
  assert.equal(pickTarget(new Raycaster(new Vector3(0, 1, 0), new Vector3(0, 1, 0)), { world }), null); // at the ceiling

  const button = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshBasicMaterial());
  button.position.set(1, 1, 1);
  button.userData.target = { type: 'catalog', furnitureId: 'lamp' };
  button.updateMatrixWorld(true);
  assert.deepEqual(pickTarget(down(1, 1), { menu: [button], world }), { type: 'catalog', furnitureId: 'lamp' });
});

test('every placed piece is drawn with its own approved model; unknown models get a marker', () => {
  const view = createLayoutView({ parent: new Group(), registry, modelKeyFor: (id) => id });
  view.sync(models.map((m, i) => ({ itemId: `i${i}`, furnitureId: m.modelKey, posX: i / 10, posZ: 0, yawDeg: 0 })));
  assert.deepEqual(view.root.children.map((o) => o.name), models.map((m) => m.modelKey));
  view.sync([{ itemId: 'x', furnitureId: 'sideboard_99', posX: 0.5, posZ: -1, yawDeg: 0 }]);
  assert.equal(view.root.children.length, 1);
  assert.deepEqual([view.root.children[0].position.x, view.root.children[0].position.z], [0.5, -1]);
  view.sync([]);
  assert.equal(view.root.children.length, 0);
});
