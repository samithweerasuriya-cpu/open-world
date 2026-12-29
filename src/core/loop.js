import { FIXED_DT, MAX_STEPS_PER_FRAME } from '../config.js';

/**
 * Fixed-step loop. `render` receives alpha in [0, 1): how far the frame lies between the
 * previous and current physics states.
 * `due` is asked at every screen refresh whether it gets a frame. A refresh without one does nothing,
 * and its time goes to the next frame, so physics misses none.
 * `before` runs once a frame, also while paused, for input that has to be asked for.
 * @param {{ fixed: (dt: number) => void, render: (dt: number, alpha: number, rawDt: number) => void, due?: (now: number) => boolean }} hooks
 */
export function createLoop({ fixed, render, before = null, due = null, profiler = null }) {
  let accumulator = 0;
  let last = 0;
  const loop = {
    paused: true,
    /** Advance by a frame time in seconds. Exposed so tests can drive it. */
    advance(rawDt) {
      const dt = Math.min(rawDt, 0.25);
      before?.(dt);
      if (!loop.paused) {
        accumulator += dt;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
          fixed(FIXED_DT);
          accumulator -= FIXED_DT;
          steps += 1;
        }
        if (accumulator >= FIXED_DT) accumulator %= FIXED_DT; // drop time we cannot catch up
      }
      render(dt, accumulator / FIXED_DT, rawDt);
    },
    start() {
      last = performance.now();
      const frame = (now) => {
        requestAnimationFrame(frame);
        if (due && !due(now)) return;
        const dt = Math.max(0, (now - last) / 1000);
        last = now;
        profiler?.beginFrame();
        loop.advance(dt);
        profiler?.endFrame();
      };
      requestAnimationFrame(frame);
    },
  };
  return loop;
}
