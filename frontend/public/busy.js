// Runs one request at a time for a part of the screen. While it runs, onChange(true) disables the buttons,
// and a second click does nothing (it would send the same request twice).
export function createBusy(onChange = () => {}) {
  let running = false;
  const busy = async (work) => {
    if (running) return undefined;
    running = true;
    onChange(true);
    try {
      return await work();
    } finally {
      running = false;
      onChange(false);
    }
  };
  busy.running = () => running;
  return busy;
}
