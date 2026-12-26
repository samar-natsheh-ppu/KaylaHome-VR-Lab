// The layout being edited: a list of placed pieces in memory (BR-06: nothing is stored until Save).
// No Three.js and no HTML here, so every rule can be tested with Node.js.
import { fitsRoom, roundMm } from '../../shared/geometry.js';

// specFor(furnitureId) returns { widthM, depthM } of its approved model, or null if unavailable.
export function createLayout({ specFor, newId = () => crypto.randomUUID() }) {
  let items = [];

  return {
    items: () => items.map((item) => ({ ...item })), // copies: only the functions here may change the layout
    clear() { items = []; },

    // FR-07: every placed piece gets its own itemId, even two copies of the same furniture.
    place(furnitureId, x, z) {
      const spec = specFor(furnitureId);
      if (!spec) return { ok: false, reason: 'this 3D model is unavailable' };
      const item = { itemId: newId(), furnitureId, posX: roundMm(x), posZ: roundMm(z), yawDeg: 0 };
      // BR-04: the whole footprint must be inside the walls. Pieces may overlap.
      if (!fitsRoom(spec, item.posX, item.posZ, item.yawDeg)) return { ok: false, reason: 'it would go through a wall' };
      items = [...items, item];
      return { ok: true, item: { ...item } };
    },
  };
}
