import { DAY } from '../config.js';
import { readHour } from './clock.js';
import { WEATHER_KINDS } from './weather.js';

/**
 * The hour and weather this visit begins with: from the address, else from the save. What the address asks for
 * wins until the player picks something else, and is never written into the save. A benchmark always sees the same.
 * @param {{ params: URLSearchParams, settings: { values: { weather: string } }, save: object, bench: boolean }} from
 */
export function createVisit({ params, settings, save, bench }) {
  const hour = readHour(params.get('time'));
  const stored = () => save.get('world', null) ?? {};
  let asked = WEATHER_KINDS.includes(params.get('weather')) ? params.get('weather') : null;
  return {
    /** Minutes after midnight, or null for a new player. */
    time: hour ?? (bench ? DAY.standard : stored().time ?? null),
    /** A kind, or null for a new player. */
    weather: asked ?? (bench ? null : settings.values.weather === 'auto' ? stored().weather ?? null : settings.values.weather),
    /** The kind that has to stay, or 'auto'. The address starts the changing weather, or takes the place of a fixed one. */
    chosen: () => (asked && settings.values.weather !== 'auto' ? asked : settings.values.weather),
    /** The player picked a weather in the menu, so the address no longer counts. */
    picked() {
      asked = null;
    },
    /** Keep the world for the next visit, except what the address asked for. */
    keep(minutes, kind) {
      if (bench) return;
      const before = stored();
      const next = { ...before };
      if (hour === null) next.time = Math.round(minutes) % 1440;
      if (asked === null) next.weather = kind;
      if (next.time !== before.time || next.weather !== before.weather) save.set('world', next);
    },
  };
}
