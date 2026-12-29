import { WINCH } from './spec.js';

/** The winch of the tow truck: the whine of its motor, for as long as it winds. Louder under load, so on the way in. */
export function createWinch(mixer) {
  const loops = mixer.createLoops(['gear-whine']);
  return {
    loops,
    /** Every frame. @param {number} winding -1 in, 1 out, 0 not at all */
    update(winding) {
      if (winding) {
        const { level, rate, cutoff } = winding < 0 ? WINCH.in : WINCH.out;
        loops.set(0, level, rate, cutoff);
        loops.start(WINCH.on);
      } else loops.stop(WINCH.off);
      loops.update();
    },
  };
}
