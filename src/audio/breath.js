import { BREATH } from './spec.js';

/**
 * Breathing hard when stamina runs low, faster and louder the less is left, until enough is back.
 * @param {(id: string, strength: number) => boolean} play
 */
export function createBreath({ entities, player }, play) {
  const [soft, hard] = BREATH.strength;
  let hears = false;
  let wait = 0; // seconds until the next half of a breath
  let out = false; // that half goes out
  return {
    /** Once per frame of play. */
    update(dt) {
      const { value } = entities.get(player.id, 'stamina');
      if (value > BREATH.until) hears = false;
      else if (!hears && value < BREATH.from) {
        hears = true;
        out = false;
        wait = 0;
      }
      if (!hears) return;
      wait -= dt;
      if (wait > 0) return;
      const spent = 1 - value / BREATH.until;
      const pace = BREATH.slow + (BREATH.fast - BREATH.slow) * spent;
      play(out ? 'breath-out' : 'breath-in', soft + (hard - soft) * spent);
      wait = pace * (out ? 1 - BREATH.in : BREATH.in);
      out = !out;
    },
  };
}
