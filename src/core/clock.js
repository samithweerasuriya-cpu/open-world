import { DAY } from '../config.js';

export const DAY_MINUTES = 1440;
const wrap = (minutes) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

/** Hours in the address as minutes: `21.5` is half past nine in the evening. @returns {number | null} */
export function readHour(text) {
  const hour = Number.parseFloat(text ?? '');
  return Number.isFinite(hour) ? wrap(hour * 60) : null;
}

/** The time as a clock shows it, in steps of five minutes, so that it stays calm. */
export function showTime(minutes, hours24 = true) {
  const shown = Math.floor(wrap(minutes) / DAY.step) * DAY.step;
  const hour = Math.floor(shown / 60);
  const minute = String(shown % 60).padStart(2, '0');
  if (hours24) return `${String(hour).padStart(2, '0')}:${minute}`;
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

/**
 * The time of day in the game, in minutes after midnight. It runs in fixed steps, so it stops with the game.
 * @param {{ start?: number | null, still?: boolean, length: () => number | 'off' }} options
 *   length: real minutes in a day of the game, or 'off' for a day that stands still
 */
export function createClock({ start = null, still = false, length }) {
  const clock = {
    minutes: Number.isFinite(start) ? wrap(start) : DAY.start,
    still,
    set(minutes) {
      clock.minutes = wrap(minutes);
    },
    fixedUpdate(dt) {
      const real = length();
      if (clock.still || real === 'off') return;
      clock.minutes = wrap(clock.minutes + (dt * DAY_MINUTES) / (real * 60));
    },
  };
  return clock;
}
