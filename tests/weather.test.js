import { WEATHER } from '../src/config.js';
import { createWeather, pickNext, WEATHER_KINDS } from '../src/core/weather.js';
import { createRng } from '../src/core/rng.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { wetFelt } from '../src/vehicles/vehicles.js';
import { createSky, skyAt, underWeather } from '../src/world/daylight.js';
import { assert } from './run.js';

const seeded = (name) => {
  const rng = createRng('weather-test', name);
  return () => rng.next();
};

export default async function (test) {
  await test('races are dry, and a wet road comes back slowly after one', () => {
    const dt = 1 / 60;
    let felt = wetFelt(1, 1, true, dt);
    assert(felt === 0, `${felt} in a race`);
    let seconds = 0;
    while (felt < 1 && seconds < 20) {
      const before = felt;
      felt = wetFelt(felt, 1, false, dt);
      assert(felt - before < 0.005, `jumps from ${before} to ${felt}`);
      seconds += dt;
    }
    assert(Math.abs(seconds - 4) < 0.1, `${seconds} s`);
    assert(wetFelt(1, 0.4, false, dt) === 0.4, 'the road dries');
  });

  await test('weather changes by itself, blends without a jump and never leaves 0 to 1', () => {
    const clock = { minutes: 0 };
    const weather = createWeather({ clock, random: seeded('days') });
    const seen = {};
    const before = { ...weather.now };
    let flashes = 0;
    let lastFlash = -100;
    weather.onFlash = () => {
      flashes += 1;
    };
    for (let t = 0; t < 12 * 1440; t += 0.25) { // twelve days, a quarter of a second at a time
      clock.minutes = (clock.minutes + 0.25) % 1440;
      const count = flashes;
      weather.fixedUpdate(0.25);
      if (flashes > count) {
        assert(t - lastFlash > 8, `flashes ${t - lastFlash} s apart`);
        lastFlash = t;
      }
      seen[weather.kind] = (seen[weather.kind] ?? 0) + 0.25 / 1440;
      for (const part in weather.now) {
        const value = weather.now[part];
        assert(value >= 0 && value <= 1 && Math.abs(value - before[part]) < 0.01, `${part} ${before[part]} to ${value}`);
        before[part] = value;
      }
      assert(weather.wet >= 0 && weather.wet <= 1 && weather.flash >= 0 && weather.flash <= 1);
    }
    for (const kind of WEATHER_KINDS) assert(seen[kind] > 0.1, `${kind}: ${seen[kind]} days`);
    assert(seen.cloudy + seen.clear > 5, `mostly dry: ${JSON.stringify(seen)}`);
    assert(flashes > 10, `${flashes} flashes`);
  });

  await test('a storm comes only after rain, and what the player picks stays', () => {
    const random = seeded('next');
    for (const kind of WEATHER_KINDS) {
      for (let i = 0; i < 100; i++) {
        const name = pickNext(kind, random);
        assert(name !== kind && (name !== 'storm' || kind === 'rain'), `${kind} to ${name}`);
      }
    }
    const clock = { minutes: 0 };
    let chosen = 'fog';
    const weather = createWeather({ start: 'nonsense', clock, chosen: () => chosen, random });
    assert(weather.kind === 'cloudy');
    const run = (seconds) => {
      for (let i = 0; i < seconds * 4; i++) {
        clock.minutes = (clock.minutes + 0.25) % 1440;
        weather.fixedUpdate(0.25);
      }
    };
    run(1500);
    assert(weather.kind === 'fog' && weather.now.haze === 1, 'fog all day');
    chosen = 'rain';
    run(WEATHER.change + WEATHER.wetting + 5);
    assert(weather.wet === 1 && weather.now.rain === WEATHER.kinds.rain.rain, 'wet after a while');
    chosen = 'clear';
    run(WEATHER.change + WEATHER.drying + 5);
    assert(weather.wet === 0, 'dry again');
  });

  await test('rain clouds darken the day, and streets lose some grip but never most of it', () => {
    const plain = skyAt(createSky(), 720);
    for (const kind of WEATHER_KINDS) {
      for (const minutes of [0, 330, 720, 1170, 1230]) {
        const sky = underWeather(skyAt(createSky(), minutes), WEATHER.kinds[kind]);
        for (const key in sky) for (const v of sky[key].isColor ? sky[key].toArray() : [sky[key]]) assert(Number.isFinite(v) && v >= 0, `${kind} ${minutes} ${key} ${v}`);
        assert(sky.cloudCover <= 1 && sky.night <= 1);
      }
    }
    const usual = underWeather(skyAt(createSky(), 720), WEATHER.kinds.cloudy);
    assert(usual.sunIntensity === plain.sunIntensity && usual.horizon.equals(plain.horizon), 'the usual sky stays as it was');
    assert(underWeather(skyAt(createSky(), 720), WEATHER.kinds.storm).sunIntensity < 0.2 * plain.sunIntensity);
    for (const [id, h] of Object.entries(HANDLING)) assert(h.wetGrip > 0.7 && h.wetGrip < 1, id);
  });
}
