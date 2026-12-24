// The only "business rule" of the trial, kept free of Three.js so it can be unit-tested.
export const ROTATION_STEP_DEG = 15;

export function createModel() {
  return { selected: false, yaw: 0, rotations: 0 };
}

export function selectCube(model) {
  model.selected = true;
  return { ok: true };
}

// One distinct activation of the Rotate button turns the selected cube by exactly 15 degrees.
export function pressRotate(model) {
  if (!model.selected) return { ok: false, reason: 'nothing_selected' };
  model.yaw = (model.yaw + ROTATION_STEP_DEG) % 360;
  model.rotations += 1;
  return { ok: true, yaw: model.yaw };
}
