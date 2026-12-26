// Turns "where the ray points" into a target. Used by the mouse ray and by the hand ray.
import { Plane, Vector3 } from 'three';
import { ROOM } from '../../shared/geometry.js';

const UP = new Vector3(0, 1, 0);

// menu: in-scene buttons (their userData.target is the answer); world: the group that holds the room,
// so floor points are given in room coordinates. Returns null when the ray does not reach the room floor.
export function pickTarget(raycaster, { menu = [], world }) {
  const button = raycaster.intersectObjects(menu, false)[0];
  if (button) return button.object.userData.target;

  world.updateWorldMatrix(true, false);
  const floorHeight = world.getWorldPosition(new Vector3()).y;
  const point = raycaster.ray.intersectPlane(new Plane(UP, -floorHeight), new Vector3());
  if (!point) return null;
  const local = world.worldToLocal(point);
  if (Math.abs(local.x) > ROOM.width / 2 || Math.abs(local.z) > ROOM.depth / 2) return null;
  return { type: 'floor', x: local.x, z: local.z };
}
