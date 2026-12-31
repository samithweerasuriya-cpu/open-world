import { THROWN } from '../config.js';

/** Somebody thrown to the ground: down, still for a moment, and up again. `down` is 0 on the feet, 1 flat on the ground. */
export function createFall() {
  let time = -1;
  let still = 0; // seconds on the ground
  const fall = {
    down: 0,
    get active() {
      return time >= 0;
    },
    begin() {
      time = 0;
      still = 0;
    },
    end() {
      time = -1;
      fall.down = 0;
    },
    step(dt, grounded) {
      if (time < 0) return;
      time += dt;
      if (grounded || time > 3) still += dt;
      const up = still - THROWN.lies;
      fall.down = up > 0 ? 1 - up / THROWN.rises : Math.min(1, time / THROWN.falls);
      if (up >= THROWN.rises) fall.end();
    },
  };
  return fall;
}
