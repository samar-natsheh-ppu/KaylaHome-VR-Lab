// What happens when the user points at something and activates it. A mouse click and a hand pinch
// both come here, so they follow the same rules.
// A target is { type: 'catalog', furnitureId } | { type: 'floor', x, z } | null (not on the floor).
export function createInteraction(layout) {
  let placing = null; // furnitureId picked from the catalog and waiting for a floor position
  const answer = (ok, message) => ({ ok, message });

  return {
    placing: () => placing,
    reset() { placing = null; },

    activate(target) {
      if (target?.type === 'catalog') {
        placing = target.furnitureId;
        return answer(true, 'Now point at the floor.');
      }
      // One choice places one piece, so a repeated click or pinch cannot add a second one by accident.
      if (!placing) return answer(false, 'Choose furniture from the catalog first.');
      if (target?.type !== 'floor') return answer(false, 'Not placed: that spot is outside the room.');
      const result = layout.place(placing, target.x, target.z);
      if (!result.ok) return answer(false, `Not placed: ${result.reason}.`); // still waiting for a good spot
      placing = null;
      return answer(true, 'Placed.');
    },
  };
}
