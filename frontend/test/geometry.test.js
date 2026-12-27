// The room rules shared by the client and the server (BR-03, BR-04) at their limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOM, YAW_STEP, roundMm, halfExtents, fitsRoom } from '../../shared/geometry.js';

const { models } = JSON.parse(fs.readFileSync(new URL('../../shared/approved-models.json', import.meta.url), 'utf8'));
const yaws = Array.from({ length: 360 / YAW_STEP }, (_, i) => i * YAW_STEP);

test('every approved model may touch each of the four walls, and 1 mm further is refused', () => {
  for (const spec of models) {
    for (const yaw of yaws) {
      const half = halfExtents(spec, yaw);
      const x = ROOM.width / 2 - half.x;
      const z = ROOM.depth / 2 - half.z;
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        assert.equal(fitsRoom(spec, sx * x, sz * z, yaw), true, `${spec.modelKey} ${yaw}° at the wall`);
        assert.equal(fitsRoom(spec, sx * (x + 0.001), sz * (z + 0.001), yaw), false, `${spec.modelKey} ${yaw}° past the wall`);
      }
    }
  }
});

test('turning a piece changes the floor it covers', () => {
  const spec = { widthM: 2, depthM: 0.9 };
  assert.deepEqual(halfExtents(spec, 0), { x: 1, z: 0.45 });
  assert.ok(Math.abs(halfExtents(spec, 90).x - 0.45) < 1e-9 && Math.abs(halfExtents(spec, 90).z - 1) < 1e-9);
  assert.ok(Math.abs(halfExtents(spec, 45).x - (2.9 * Math.SQRT1_2) / 2) < 1e-9);
});

test('a position that is not a finite number never fits', () => {
  for (const value of [NaN, Infinity, -Infinity, undefined, null, '0']) {
    assert.equal(fitsRoom(models[0], value, 0, 0), false, String(value));
    assert.equal(fitsRoom(models[0], 0, value, 0), false, String(value));
  }
});

test('positions are rounded to the millimetre, as the database stores them', () => {
  assert.equal(roundMm(1.23449), 1.234);
  assert.equal(roundMm(-0.0006), -0.001);
});
