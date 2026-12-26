// OBSERVER PATTERN. The selection is the subject: the parts of the screen that show it subscribe and are
// told when it changes. It knows nothing about them, so a new observer needs no change here.
export function createSelection() {
  let current = null; // the itemId of the selected piece, or null
  const observers = new Set();
  return {
    get: () => current,
    set(itemId) {
      if (itemId === current) return; // nothing changed: nobody is told
      current = itemId;
      observers.forEach((observer) => observer(current));
    },
    // Calls the observer now and after every change. Returns a function that unsubscribes it.
    subscribe(observer) {
      observers.add(observer);
      observer(current);
      return () => observers.delete(observer);
    },
  };
}
