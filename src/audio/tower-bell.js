import { AROUND } from './spec.js';

/** How often the clock strikes at an hour of the day, on a dial with twelve hours. */
export const strikesAt = (hour) => ((hour + 11) % 12) + 1;

/**
 * The bell in the clock tower. It strikes the hours that pass while time runs, and stays silent when the time is set by hand.
 * @param {{ x: number, y: number, z: number } | undefined} tower
 * @param {(id: string, strength: number, at: object) => boolean} play
 */
export function createTowerBell(tower, play) {
  const at = tower && { x: tower.x, y: tower.y + AROUND.bell.height, z: tower.z };
  let last = null; // minutes at the last look
  let left = 0;
  let wait = 0;
  return {
    get left() {
      return left;
    },
    /** @param {number} dt seconds of play @param {number} minutes of the game's clock */
    update(dt, minutes) {
      if (!at) return;
      const passed = last === null ? 0 : (minutes - last + 1440) % 1440;
      const hour = Math.floor(minutes / 60);
      if (passed > 0 && passed < AROUND.bell.jump && hour !== Math.floor(last / 60)) {
        left = strikesAt(hour);
        wait = 0;
      } else if (passed >= AROUND.bell.jump) left = 0;
      last = minutes;
      if (!left || (wait -= dt) > 0) return;
      left -= 1;
      wait = AROUND.bell.every;
      play('tower-bell', 1, at);
    },
  };
}
