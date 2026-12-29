import { WEATHER } from '../config.js';
import { DAY_MINUTES } from './clock.js';
import { WORLD } from '../worlds/world.js';

const { kinds, next, change, wetting, drying, lightning } = WEATHER;
export const WEATHER_KINDS = Object.keys(kinds);
const PARTS = Object.keys(kinds.cloudy).filter((part) => part !== 'hours');
const between = ([least, most], random) => least + (most - least) * random();

/** Which weather may follow, by the weights in `next`; never the same again. */
export function pickNext(kind, random) {
  const choices = Object.entries(next[kind]);
  let left = choices.reduce((sum, [, weight]) => sum + weight, 0) * random();
  for (const [name, weight] of choices) if ((left -= weight) < 0) return name;
  return choices[0][0];
}

/**
 * The weather: one kind after another, each for some hours of the game, blending over about a minute. The ground
 * gets wet and dries more slowly. Knows nothing of pictures or sound; runs in fixed steps, so it stops with the game.
 * @param {{ start?: string | null, still?: boolean, chosen?: () => string, clock: { minutes: number }, random?: () => number }} options
 *   chosen: a kind the player wants to stay, or 'auto'
 */
export function createWeather({ start = null, still = false, chosen = () => 'auto', clock, random = Math.random }) {
  const now = { ...kinds.cloudy };
  delete now.hours;
  let kind = 'cloudy';
  let until = 0; // minutes of the game this kind still lasts
  let last = clock.minutes;
  let toFlash = between(lightning.every, random);

  const turnTo = (name) => {
    kind = name;
    until = between(kinds[name].hours, random) * 60;
  };
  const weather = {
    /** Each part of the weather at this moment, 0 to 1. Not the same object as a kind: it blends. */
    now,
    /** How wet the ground is. */
    wet: 0,
    /** Lightning, 1 at the flash and gone soon after. */
    flash: 0,
    /** Called with 0 to 1 for how near a flash was. */
    onFlash: null,
    still,
    get kind() {
      return kind;
    },
    /** Change at once, with the ground as wet as it would be. */
    set(name) {
      turnTo(Object.hasOwn(kinds, name) ? name : 'cloudy');
      for (const part of PARTS) now[part] = kinds[kind][part];
      weather.wet = now.rain > 0 ? 1 : 0;
      weather.flash = 0;
    },
    fixedUpdate(dt) {
      if (weather.still) return;
      const passed = (clock.minutes - last + DAY_MINUTES) % DAY_MINUTES;
      last = clock.minutes;
      const wanted = chosen();
      if (wanted !== 'auto') {
        if (wanted !== kind) turnTo(wanted);
      } else if (passed < DAY_MINUTES / 2 && (until -= passed) <= 0) turnTo(pickNext(kind, random));

      const step = dt / change;
      for (const part of PARTS) {
        const gap = kinds[kind][part] - now[part];
        now[part] += Math.sign(gap) * Math.min(Math.abs(gap), step);
      }
      const toWet = now.rain > 0.1 ? dt / wetting : -dt / drying;
      weather.wet = Math.min(1, Math.max(0, weather.wet + toWet));

      weather.flash = Math.max(0, weather.flash - dt / lightning.fades);
      if (now.storm < 0.8) return;
      toFlash -= dt;
      if (toFlash > 0) return;
      toFlash = between(lightning.every, random);
      const near = random();
      weather.flash = 0.45 + 0.55 * near;
      weather.onFlash?.(near);
    },
  };
  weather.set(Object.hasOwn(kinds, start) ? start : WORLD.weather.start);
  return weather;
}
