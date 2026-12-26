// The layout being edited: a list of placed pieces in memory (BR-06: nothing is stored until Save).
// No Three.js and no HTML here, so every rule can be tested with Node.js.
import { fitsRoom, roundMm } from '../../shared/geometry.js';
import { createSelection } from './selection.js';

// specFor(furnitureId) returns { widthM, depthM } of its approved model, or null if unavailable.
export function createLayout({ specFor, newId = () => crypto.randomUUID(), selection = createSelection() }) {
  let items = []; // the selected one, which the next move changes, is kept in `selection`

  // BR-04: the whole footprint must be inside the walls. Pieces may overlap.
  function problem(item) {
    const spec = specFor(item.furnitureId);
    if (!spec) return 'this 3D model is unavailable';
    return fitsRoom(spec, item.posX, item.posZ, item.yawDeg) ? null : 'it would go through a wall';
  }

  return {
    items: () => items.map((item) => ({ ...item })), // copies: only the functions here may change the layout
    selectedId: () => selection.get(),
    clear() {
      items = []; // first the data, then the observers are told
      selection.set(null);
    },

    // Selects a placed piece. Anything else, such as null, selects nothing.
    select(itemId) {
      selection.set(items.some((item) => item.itemId === itemId) ? itemId : null);
    },

    // After a save the pieces carry the IDs under which they were stored (NFR-05). ids: old -> new.
    adoptIds(ids) {
      items = items.map((item) => (ids.has(item.itemId) ? { ...item, itemId: ids.get(item.itemId) } : item));
      if (ids.has(selection.get())) selection.set(ids.get(selection.get()));
    },

    // FR-07: every placed piece gets its own itemId, even two copies of the same furniture.
    place(furnitureId, x, z) {
      const item = { itemId: newId(), furnitureId, posX: roundMm(x), posZ: roundMm(z), yawDeg: 0 };
      const reason = problem(item);
      if (reason) return { ok: false, reason };
      items = [...items, item];
      return { ok: true, item: { ...item } };
    },

    // FR-08: only the selected piece changes. A refused move leaves it where it was (BR-07).
    move(x, z) {
      const current = items.find((item) => item.itemId === selection.get());
      if (!current) return { ok: false, reason: 'select a piece first' };
      const next = { ...current, posX: roundMm(x), posZ: roundMm(z) };
      const reason = problem(next);
      if (reason) return { ok: false, reason };
      items = items.map((item) => (item === current ? next : item));
      return { ok: true, item: { ...next } };
    },
  };
}
