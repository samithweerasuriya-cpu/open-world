const SLICE_MS = 30;

/**
 * Lets the browser draw while the game is being built. Uses messages between tasks: animation
 * frames stop in a hidden tab and timers slow down there.
 * @param {(done: number) => void} show receives the share done, 0 to 1
 */
export function createBuildProgress(show) {
  const channel = new MessageChannel();
  let last = performance.now();
  return {
    /** Report progress, and give the browser a turn if the last one is long enough ago. */
    async reach(done) {
      if (performance.now() - last < SLICE_MS) return;
      show(done);
      await new Promise((resolve) => {
        channel.port1.onmessage = resolve;
        channel.port2.postMessage(null);
      });
      last = performance.now();
    },
  };
}
