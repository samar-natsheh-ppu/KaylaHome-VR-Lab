import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel, selectCube, pressRotate, ROTATION_STEP_DEG } from '../../public/rotation.js';

test('rotate is refused while nothing is selected', () => {
  const model = createModel();
  assert.deepEqual(pressRotate(model), { ok: false, reason: 'nothing_selected' });
  assert.equal(model.yaw, 0);
  assert.equal(model.rotations, 0);
});

test('each activation adds exactly 15 degrees', () => {
  const model = createModel();
  selectCube(model);
  assert.equal(ROTATION_STEP_DEG, 15);
  assert.equal(pressRotate(model).yaw, 15);
  assert.equal(pressRotate(model).yaw, 30);
  assert.equal(model.rotations, 2);
});

test('24 activations return to the start (yaw stays below 360)', () => {
  const model = createModel();
  selectCube(model);
  for (let i = 0; i < 23; i++) pressRotate(model);
  assert.equal(model.yaw, 345);
  assert.equal(pressRotate(model).yaw, 0);
});
