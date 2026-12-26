// Room and footprint rules (BR-03, BR-04). No Three.js here, so they can be tested with Node.js and used
// again by the server when designs are saved (a later task).
export const ROOM = Object.freeze({ width: 4.4, depth: 3.7, height: 2.75 });

// A piece turns in steps of 15 degrees, kept between 0 and 345 (BR-04).
export const YAW_STEP = 15;

// Positions are kept to the millimetre, as the database columns store them.
export const roundMm = (value) => Math.round(value * 1000) / 1000;

// Half the size of the floor rectangle that a turned piece covers, measured along X and Z.
export function halfExtents({ widthM, depthM }, yawDeg) {
  const angle = (yawDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  return { x: (widthM * cos + depthM * sin) / 2, z: (widthM * sin + depthM * cos) / 2 };
}

// True when the whole turned footprint stays inside the walls. Touching a wall is allowed.
export function fitsRoom(spec, x, z, yawDeg) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const half = halfExtents(spec, yawDeg);
  const slack = 1e-9; // floating-point noise only
  return Math.abs(x) + half.x <= ROOM.width / 2 + slack && Math.abs(z) + half.z <= ROOM.depth / 2 + slack;
}
