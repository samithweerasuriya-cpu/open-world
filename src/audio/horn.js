import { HORN } from './spec.js';

/**
 * The horn of the car being driven, for as long as it is pressed.
 * @param {ReturnType<typeof import('./mixer.js').createMixer>} mixer
 */
export function createHorn(mixer) {
  const loops = mixer.createLoops(['horn']);
  loops.set(0, 0, 1, 9000);
  return {
    loops,
    /** Every frame. @param {string | null} type of the car whose horn is pressed */
    update(type) {
      if (type) {
        const { rate, level, cutoff } = HORN[type];
        loops.set(0, level, rate, cutoff);
        loops.start(HORN.on);
      } else loops.stop(HORN.off);
      loops.update();
    },
  };
}
