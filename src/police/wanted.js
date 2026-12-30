import { POLICE } from '../config.js';

/** The level that belongs to so many points. @param {number} points @returns {number} 0 to 5 */
export function levelOf(points) {
  let level = 0;
  while (level < POLICE.levels.length && points >= POLICE.levels[level]) level += 1;
  return level;
}

/**
 * How badly the police want the player: points for each crime they know of, and the level that follows. It knows nothing of what the police
 * are doing about it: that is in police.js.
 */
export function createWanted() {
  let points = 0;
  const wanted = {
    get points() {
      return points;
    },
    get level() {
      return levelOf(points);
    },
    /** @param {string} crime a key of `POLICE.crimes` @returns {number} the level now */
    add(crime) {
      const { points: more, least } = POLICE.crimes[crime];
      points = Math.min(POLICE.levels.at(-1), Math.max(points + more, POLICE.levels[least - 1]));
      return wanted.level;
    },
    /** One level less, to the fewest points of that level. @returns {number} the level now */
    lower() {
      points = POLICE.levels[wanted.level - 2] ?? 0;
      return wanted.level;
    },
    clear() {
      points = 0;
    },
  };
  return wanted;
}
