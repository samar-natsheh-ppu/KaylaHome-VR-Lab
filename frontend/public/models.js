import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';

// Furniture is drawn from simple Three.js shapes. The sizes come from shared/approved-models.json,
// so the 3D model and the catalog can never disagree. Each model:
//  - is exactly width x depth x height metres (checked by the tests),
//  - has its pivot at the centre of its footprint on the floor (y = 0 is the underside),
//  - faces +Z (its front is toward +Z).

const WOOD = 0x8b5a2b;
const FABRIC = 0x5b7c99;
const DARK = 0x33363b;
const BRASS = 0xb08d57;

function part(width, height, depth, x, y, z, color) {
  // x, z are the part centre; y is the bottom of the part.
  const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshStandardMaterial({ color }));
  mesh.position.set(x, y + height / 2, z);
  return mesh;
}

function leg(radius, height, x, z, color) {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, height, 12), new MeshStandardMaterial({ color }));
  mesh.position.set(x, height / 2, z);
  return mesh;
}

// A seat with a back and two arms. Used by the sofa and the armchair.
function seat({ width, depth, height }, armWidth) {
  const g = new Group();
  const baseHeight = height * 0.45;
  g.add(part(width, baseHeight, depth, 0, 0, 0, FABRIC));
  g.add(part(width, height - baseHeight, depth * 0.25, 0, baseHeight, -depth * 0.375, FABRIC));
  const innerDepth = depth * 0.75;
  const armHeight = height * 0.7;
  g.add(part(armWidth, armHeight - baseHeight, innerDepth, -(width - armWidth) / 2, baseHeight, depth * 0.125, FABRIC));
  g.add(part(armWidth, armHeight - baseHeight, innerDepth, (width - armWidth) / 2, baseHeight, depth * 0.125, FABRIC));
  return g;
}

const BUILDERS = {
  sofa_01: (s) => seat(s, 0.18),
  armchair_01: (s) => seat(s, 0.14),

  coffee_table_01: ({ width, depth, height }) => {
    const g = new Group();
    const topHeight = 0.05;
    const legSize = 0.05;
    g.add(part(width, topHeight, depth, 0, height - topHeight, 0, WOOD));
    const dx = width / 2 - legSize / 2;
    const dz = depth / 2 - legSize / 2;
    for (const [x, z] of [[-dx, -dz], [dx, -dz], [-dx, dz], [dx, dz]]) {
      g.add(part(legSize, height - topHeight, legSize, x, 0, z, WOOD));
    }
    return g;
  },

  tv_unit_01: ({ width, depth, height }) => {
    const g = new Group();
    const door = 0.01;
    // The body stops 1 cm behind the front, so the doors never share a plane with it (that flickered).
    g.add(part(width, height, depth - door, 0, 0, -door / 2, WOOD));
    // doors: two dark panels standing on the body; their front is the front of the unit
    g.add(part(width / 2 - 0.04, height - 0.1, door, -width / 4, 0.05, depth / 2 - door / 2, DARK));
    g.add(part(width / 2 - 0.04, height - 0.1, door, width / 4, 0.05, depth / 2 - door / 2, DARK));
    return g;
  },

  floor_lamp_01: ({ width, height }) => {
    const g = new Group();
    const baseHeight = 0.04;
    const shadeHeight = 0.3;
    g.add(leg(width / 2, baseHeight, 0, 0, DARK));
    g.add(leg(0.015, height - shadeHeight, 0, 0, BRASS));
    const shade = new Mesh(
      new CylinderGeometry(width / 2, width / 2, shadeHeight, 24),
      new MeshStandardMaterial({ color: 0xf2e6c9, emissive: 0x6b5a2e }));
    shade.position.set(0, height - shadeHeight / 2, 0);
    g.add(shade);
    return g;
  },
};

// The catalog of approved models, read from shared/approved-models.json by the caller.
export function createRegistry(models) {
  const byKey = new Map(models.map((m) => [m.modelKey, m]));
  return {
    keys: () => [...byKey.keys()],
    spec: (key) => byKey.get(key) ?? null,
  };
}

// Returns { available: true, spec, object } for an approved model with a drawing,
// or { available: false, key } for anything else (unknown key, or no drawing yet).
export function createFurniture(registry, key) {
  const spec = registry.spec(key);
  const build = BUILDERS[key];
  if (!spec || !build) return { available: false, key };
  const object = build({ width: spec.widthM, depth: spec.depthM, height: spec.heightM });
  object.name = key;
  return { available: true, spec, object };
}
