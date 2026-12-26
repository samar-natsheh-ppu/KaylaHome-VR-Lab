// Decides when one hand has "pinched", from the two signals a headset browser may give: its own selectstart
// event, and the distance between the thumb tip and the index tip. Pure logic, so it is tested without a headset.
// The distance is only a fallback: a resting hand often has its finger tips close together. So it is ignored,
// for both hands (the shared "headset" object), when a hand's profile says it has a select action, or when the
// browser has already sent selectstart.
// A waiting fallback belongs to the moment it started in: losing the hand (or ending the session) drops it, and
// the hand must then be seen open again before the distance can pinch.
export const PINCH_CLOSE = 0.02; // closer than 2 cm: a pinch starts
export const PINCH_OPEN = 0.035; // it ends only when the tips are 3.5 cm apart, so shaking around 2 cm is one pinch

export function createPinch({ onSelect, now = () => performance.now(), later = setTimeout, waitMs = 250, headset = {} }) {
  let pinching = false;
  let lastFallback = -Infinity;
  let dropped = 0; // goes up each time the hand is lost; a fallback that started before that does nothing
  // Tracking lost, hand disconnected or session ended.
  function cancel() {
    dropped++;
    pinching = true;
  }
  return {
    cancel,
    // The input profiles of the hand, known as soon as the browser connects it.
    connected(profiles) {
      if (profiles.includes('generic-hand-select')) headset.systemSelects = true;
    },
    // The browser's own selectstart. Returns false if the fallback already acted for this pinch.
    system() {
      headset.systemSelects = true;
      if (now() - lastFallback < 600) return false;
      onSelect('system-select');
      return true;
    },
    // Once per frame: the distance in metres, or null while the hand is not tracked.
    joints(distance) {
      if (distance === null) return cancel();
      const close = distance < (pinching ? PINCH_OPEN : PINCH_CLOSE);
      if (close && !pinching && !headset.systemSelects) {
        const startedAt = now();
        const startedAfter = dropped;
        // first give the browser's own event a chance
        later(() => {
          if (startedAfter !== dropped || headset.systemSelects || lastFallback >= startedAt - 400) return;
          lastFallback = now();
          onSelect('joint-pinch-fallback');
        }, waitMs);
      }
      pinching = close;
    },
  };
}
