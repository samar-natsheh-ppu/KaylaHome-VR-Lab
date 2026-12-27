// The layout being edited: a list of placed pieces in memory (BR-06: nothing is stored until Save).
// No Three.js and no HTML here, so every rule can be tested with Node.js.
import { fitsRoom, roundMm, YAW_STEP } from '../../shared/geometry.js';
import { createSelection } from './selection.js';

// specFor(furnitureId) returns { widthM, depthM } of its approved model, or null if unavailable.
export function createLayout({ specFor, newId = () => crypto.randomUUID(), selection = createSelection() }) {
  let items = []; // the selected one, which the next move changes, is kept in `selection`
  let generation = 0; // goes up when the whole room is replaced by a saved design

  // BR-04: the whole footprint must be inside the walls. Pieces may overlap.
  function problem(item) {
    const spec = specFor(item.furnitureId);
    if (!spec) return 'this 3D model is unavailable';
    return fitsRoom(spec, item.posX, item.posZ, item.yawDeg) ? null : 'it would go through a wall';
  }

  // Changes only the selected piece. A refused change leaves it as it was (BR-07).
  function changeSelected(change) {
    const current = items.find((item) => item.itemId === selection.get());
    if (!current) return { ok: false, reason: 'select a piece first' };
    const next = { ...current, ...change(current) };
    const reason = problem(next);
    if (reason) return { ok: false, reason };
    items = items.map((item) => (item === current ? next : item));
    return { ok: true, item: { ...next } };
  }

  return {
    items: () => items.map((item) => ({ ...item })), // copies: only the functions here may change the layout
    selectedId: () => selection.get(),
    clear() {
      items = []; // first the data, then the observers are told
      selection.set(null);
    },

    // FR-12: shows a saved layout instead of the room. Every piece is checked before anything changes, so a
    // bad answer leaves the room as it was (BR-07). The pieces keep their saved IDs (NFR-05).
    replace(saved) {
      const next = new Map(); // itemId -> piece
      let unavailable = 0;
      for (const piece of saved) {
        const { itemId, furnitureId, posX, posZ, yawDeg } = piece ?? {};
        const valid = typeof itemId === 'string' && itemId && !next.has(itemId) && typeof furnitureId === 'string'
          && Number.isFinite(posX) && Number.isFinite(posZ)
          && Number.isInteger(yawDeg) && yawDeg >= 0 && yawDeg < 360 && yawDeg % YAW_STEP === 0;
        if (!valid) return { ok: false, reason: 'the saved data is not valid' };
        const spec = specFor(furnitureId);
        if (!spec) unavailable += 1; // shown as unavailable, not dropped (BR-07)
        else if (!fitsRoom(spec, posX, posZ, yawDeg)) return { ok: false, reason: 'a piece would go through a wall' };
        next.set(itemId, { itemId, furnitureId, posX, posZ, yawDeg });
      }
      items = [...next.values()];
      generation += 1;
      selection.set(null);
      return { ok: true, unavailable };
    },
    generation: () => generation,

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

    // FR-08: moves the selected piece.
    move: (x, z) => changeSelected(() => ({ posX: roundMm(x), posZ: roundMm(z) })),

    // FR-09: turns the selected piece by one step; after 345 comes 0. It stays selected.
    rotate: () => changeSelected((item) => ({ yawDeg: (item.yawDeg + YAW_STEP) % 360 })),

    // FR-10: takes only the selected piece out of the layout and clears the selection. The catalog entry and
    // anything already saved stay as they are.
    remove() {
      const current = items.find((item) => item.itemId === selection.get());
      if (!current) return { ok: false, reason: 'select a piece first' };
      items = items.filter((item) => item !== current); // first the data, then the observers are told
      selection.set(null);
      return { ok: true, item: { ...current } };
    },
  };
}
