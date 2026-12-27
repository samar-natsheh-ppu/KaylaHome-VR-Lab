import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Box3, Mesh, Vector3 } from 'three';
import { ROOM, buildRoom } from '../public/room.js';
import { createRegistry, createFurniture } from '../public/models.js';

const catalog = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const registry = createRegistry(catalog.models);
const MM = 0.001; // sizes must match to the millimetre

function bounds(object) {
  object.updateMatrixWorld(true);
  return new Box3().setFromObject(object);
}

test('the room is 4.40 x 3.70 x 2.75 m with its origin at the centre of the floor', () => {
  assert.deepEqual({ ...ROOM }, { width: 4.4, depth: 3.7, height: 2.75 });
  const box = bounds(buildRoom());
  const size = box.getSize(new Vector3());
  assert.ok(Math.abs(size.x - 4.4) < MM && Math.abs(size.z - 3.7) < MM && Math.abs(size.y - 2.75) < MM, `size ${size.toArray()}`);
  assert.ok(Math.abs(box.min.y) < MM, 'floor is at y = 0');
  assert.ok(Math.abs(box.min.x + box.max.x) < MM && Math.abs(box.min.z + box.max.z) < MM, 'centred on x and z');
});

test('the approved list has the five expected models with positive sizes', () => {
  assert.deepEqual(registry.keys().sort(), ['armchair_01', 'coffee_table_01', 'floor_lamp_01', 'sofa_01', 'tv_unit_01']);
  for (const key of registry.keys()) {
    const s = registry.spec(key);
    assert.ok(s.widthM > 0 && s.depthM > 0 && s.heightM > 0, key);
  }
});

for (const key of ['sofa_01', 'armchair_01', 'coffee_table_01', 'tv_unit_01', 'floor_lamp_01']) {
  test(`${key}: built size equals the catalog size and the pivot is the floor centre`, () => {
    const furniture = createFurniture(registry, key);
    assert.equal(furniture.available, true);
    const { widthM, depthM, heightM } = furniture.spec;
    const box = bounds(furniture.object);
    const size = box.getSize(new Vector3());
    assert.ok(Math.abs(size.x - widthM) < MM, `${key} width ${size.x} vs ${widthM}`);
    assert.ok(Math.abs(size.z - depthM) < MM, `${key} depth ${size.z} vs ${depthM}`);
    assert.ok(Math.abs(size.y - heightM) < MM, `${key} height ${size.y} vs ${heightM}`);
    assert.ok(Math.abs(box.min.y) < MM, `${key} stands on the floor`);
    assert.ok(Math.abs(box.min.x + box.max.x) < MM && Math.abs(box.min.z + box.max.z) < MM, `${key} centred on its footprint`);
  });
}

test('an unknown key is unavailable, not an error', () => {
  const result = createFurniture(registry, 'sideboard_99');
  assert.deepEqual({ ...result }, { available: false, key: 'sideboard_99' });
  assert.equal(createFurniture(registry, undefined).available, false);
});

test('every model is bigger than nothing and fits inside the room', () => {
  for (const key of registry.keys()) {
    const { widthM, depthM, heightM } = registry.spec(key);
    assert.ok(widthM <= ROOM.width && depthM <= ROOM.depth && heightM <= ROOM.height, key);
  }
});

test('the showcase layout used by main.js keeps every model inside the walls', () => {
  // The list is read from main.js itself, so a change there is checked here.
  const source = fs.readFileSync(new URL('../public/main.js', import.meta.url), 'utf8');
  const showcase = new Function(`return ${source.match(/const SHOWCASE = (\[[\s\S]*?\n\]);/)[1]}`)();
  assert.equal(showcase.length, 5);
  for (const { key, x, z, yaw } of showcase) {
    const f = createFurniture(registry, key);
    f.object.position.set(x, 0, z);
    f.object.rotation.y = yaw;
    const b = bounds(f.object);
    assert.ok(b.min.x >= -ROOM.width / 2 && b.max.x <= ROOM.width / 2, `${key} x range ${b.min.x}..${b.max.x}`);
    assert.ok(b.min.z >= -ROOM.depth / 2 && b.max.z <= ROOM.depth / 2, `${key} z range ${b.min.z}..${b.max.z}`);
  }
});

// Regression: the old room drew a floor plane and a wall box whose bottom face lay in the same plane,
// which flickers on screen. The room must be six separate surfaces, none sharing a plane with another.
function surfaces() {
  const room = buildRoom();
  room.updateMatrixWorld(true);
  const list = [];
  room.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const centre = new Box3().setFromObject(o).getCenter(new Vector3());
    const normal = new Vector3(0, 0, 1).transformDirection(o.matrixWorld);
    list.push({ name: o.name, centre, normal });
  });
  return list;
}

test('the room is six separate surfaces: floor, ceiling and four walls', () => {
  assert.deepEqual(surfaces().map((s) => s.name).sort(),
    ['ceiling', 'floor', 'wall-back', 'wall-front', 'wall-left', 'wall-right']);
});

test('no two room surfaces lie in the same plane (no overlapping floor)', () => {
  const list = surfaces();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const parallel = Math.abs(Math.abs(a.normal.dot(b.normal)) - 1) < 1e-6;
      const samePlane = Math.abs(a.normal.dot(a.centre.clone().sub(b.centre))) < MM;
      assert.ok(!(parallel && samePlane), `${a.name} and ${b.name} share a plane`);
    }
  }
});

test('every room surface faces the inside of the room', () => {
  const inside = new Vector3(0, ROOM.height / 2, 0);
  for (const s of surfaces()) {
    assert.ok(s.normal.dot(inside.clone().sub(s.centre)) > 0, `${s.name} faces outward`);
  }
});

test('exactly one surface lies at floor level and exactly one at ceiling level', () => {
  const list = surfaces();
  assert.equal(list.filter((s) => Math.abs(s.centre.y) < MM).length, 1);
  assert.equal(list.filter((s) => Math.abs(s.centre.y - ROOM.height) < MM).length, 1);
});
