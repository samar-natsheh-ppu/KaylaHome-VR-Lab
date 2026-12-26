// What happens when the user points at something and activates it. A mouse click and a hand pinch
// both come here, so they follow the same rules.
// A target is { type: 'catalog', furnitureId }
//   | { type: 'item', itemId, floor } - a placed piece; floor is the floor point behind it, or null
//   | { type: 'floor', x, z }
//   | { type: 'button', action: 'rotate' }
//   | null - not on the floor.
export function createInteraction(layout) {
  let placing = null; // furnitureId picked from the catalog and waiting for a floor position
  const answer = (ok, message) => ({ ok, message });

  // One choice places one piece, so a repeated click or pinch cannot add a second one by accident.
  function place(spot) {
    if (spot?.type !== 'floor') return answer(false, 'Not placed: that spot is outside the room.');
    const result = layout.place(placing, spot.x, spot.z);
    if (!result.ok) return answer(false, `Not placed: ${result.reason}.`); // still waiting for a good spot
    placing = null;
    return answer(true, 'Placed.');
  }

  function move(spot) {
    if (spot?.type !== 'floor') return answer(false, 'Not moved: that spot is outside the room.');
    const result = layout.move(spot.x, spot.z);
    if (!result.ok) return answer(false, `Not moved: ${result.reason}.`); // still selected, not moved
    layout.select(null); // one selection moves once, so a stray click or pinch cannot move it again
    return answer(true, 'Moved.');
  }

  function rotate() {
    const result = layout.rotate();
    if (!result.ok) return answer(false, `Not rotated: ${result.reason}.`);
    return answer(true, `Rotated to ${result.item.yawDeg}°.`);
  }

  function remove() {
    const result = layout.remove();
    if (!result.ok) return answer(false, `Not removed: ${result.reason}.`);
    return answer(true, 'Removed.');
  }

  return {
    placing: () => placing,
    reset() { placing = null; },

    activate(target) {
      if (target?.type === 'button' && target.action === 'rotate') return rotate();
      if (target?.type === 'button' && target.action === 'remove') return remove();
      if (target?.type === 'catalog') {
        placing = target.furnitureId;
        layout.select(null);
        return answer(true, 'Now point at the floor.');
      }
      // Pointing at a piece selects it (FR-08). Not while placing: pieces may overlap (BR-04).
      if (!placing && target?.type === 'item' && target.itemId !== layout.selectedId()) {
        layout.select(target.itemId);
        return answer(true, 'Selected. Now point at its new spot on the floor.');
      }
      // The floor behind a piece counts too, so the selected piece can also be moved a short way.
      const spot = target?.type === 'item' ? target.floor : target;
      if (placing) return place(spot);
      if (layout.selectedId()) return move(spot);
      return answer(false, 'Choose furniture from the catalog, or point at a piece to move it.');
    },
  };
}
