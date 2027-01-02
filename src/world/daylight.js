import * as THREE from 'three';
import { ATMOSPHERE } from '../config.js';

const SUNRISE = 6;
const SUNSET = 20;
const HIGHEST = 51.5; // degrees; with these the sun stands where ATMOSPHERE has it at two minutes past four
const LOWEST_LIGHT = 9; // degrees; lower, shadows would reach further than the shadow map
const MOON = { rises: 20.3, sets: 5.7, from: 95, to: 215, height: 46 };

const COLORS = ['sunColor', 'zenith', 'horizon', 'cloudLight', 'cloudDark', 'ambientSky', 'ambientGround'];
const NUMBERS = ['sunIntensity', 'cloudCover', 'ambientIntensity', 'daylight', 'exposure', 'saturation', 'shadows', 'night', 'windows'];

const DAYTIME = { ...ATMOSPHERE, night: 0, windows: 0.13 };
const NIGHT = {
  sunColor: 0x9fb4d6, sunIntensity: 0.34, cloudCover: 0.42, cloudLight: 0x1e2536, cloudDark: 0x111725,
  zenith: 0x0d1527, horizon: 0x232b3d, ambientSky: 0x8a9cc4, ambientGround: 0x66636c, ambientIntensity: 1.15,
  daylight: 0.55, exposure: 0.8, saturation: 1.04, shadows: 0.15, night: 1, windows: 0.13,
};
const DUSK = {
  ...NIGHT, sunIntensity: 0, cloudLight: 0x5b5a68, cloudDark: 0x2a2f3c, zenith: 0x1e2c46, horizon: 0x5b5660,
  ambientSky: 0x8b9cc0, ambientGround: 0x66646a, ambientIntensity: 1.35, daylight: 0.7, shadows: 0.16, windows: 0.34,
};
const LOW_SUN = {
  ...DAYTIME, sunColor: 0xffa15e, sunIntensity: 1.1, cloudLight: 0xe0b79c, cloudDark: 0x6a6678, zenith: 0x5a6f94,
  horizon: 0xcfa78c, ambientSky: 0xc3b9c4, ambientGround: 0x857468, ambientIntensity: 2.4, exposure: 0.7, night: 0.25, windows: 0.3,
};
/** Skies through the day by the hour, blended in between. The daytime sky is ATMOSPHERE itself. */
const SKIES = [
  [0, NIGHT],
  [4.6, { ...NIGHT, windows: 0.07 }],
  [5.7, { ...DUSK, windows: 0.12 }],
  [6.6, { ...LOW_SUN, sunColor: 0xffb98a, horizon: 0xc9b3a6, cloudLight: 0xd8c0b2, night: 0.1, windows: 0.16 }],
  [8.5, DAYTIME],
  [17.6, DAYTIME],
  [19.3, LOW_SUN],
  [20.3, DUSK],
  [21.3, { ...NIGHT, windows: 0.32 }],
  [23, { ...NIGHT, windows: 0.24 }],
  [24, NIGHT],
].map(([hour, sky]) => {
  const stop = { hour };
  for (const key of COLORS) stop[key] = new THREE.Color(sky[key]);
  for (const key of NUMBERS) stop[key] = sky[key];
  return stop;
});

/** A sky to be filled in by `skyAt`. */
export function createSky() {
  const sky = { sunAzimuth: 0, sunElevation: 0, haze: 0 };
  for (const key of COLORS) sky[key] = new THREE.Color();
  for (const key of NUMBERS) sky[key] = 0;
  return sky;
}

const GOLD = new THREE.Color(0xffa351);
const HONEY = new THREE.Color(0xffbc7c);
const GREY = new THREE.Color(0.93, 1, 1.07);
const BLUE = new THREE.Color(0.72, 0.95, 1.4);
const dull = new THREE.Color();
const brightness = ({ r, g, b }) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const GLOOMY = { zenith: 0.95, horizon: 0.62, cloudLight: 0.5, cloudDark: 0.6, ambientSky: 0.92, ambientGround: 0.85 }; // light left under rain clouds

/**
 * What the weather makes of a sky from `skyAt`, in place.
 * @param {{ cover: number, gloom: number, bright: number, haze: number }} weather `now` of core/weather.js
 */
export function underWeather(sky, { cover, gloom, bright, haze }) {
  // The hour has its own clouds; the weather moves them up or down from the usual ones.
  const usual = ATMOSPHERE.cloudCover;
  sky.cloudCover = Math.min(1, Math.max(0, sky.cloudCover + cover - usual));
  for (const key in GLOOMY) {
    dull.copy(GREY).multiplyScalar(brightness(sky[key]) * GLOOMY[key]);
    sky[key].lerp(dull, gloom);
  }
  dull.copy(BLUE).multiplyScalar(brightness(sky.zenith));
  sky.zenith.lerp(dull, bright * 0.6);
  sky.sunIntensity *= (1 - 0.93 * gloom) * (1 + 0.9 * bright);
  sky.ambientIntensity *= (1 - 0.3 * gloom) * (1 - 0.2 * bright);
  // Fade out before the moon takes over. A clear sky alone extends the
  // morning and evening colours into the shoulders of the daytime sky.
  const low = 1 - THREE.MathUtils.smoothstep(sky.sunElevation, 13, 36);
  const gold = bright * low * THREE.MathUtils.smoothstep(sky.sunIntensity, 0.65, 1.8);
  sky.golden = gold;
  sky.sunElevation = Math.max(LOWEST_LIGHT, sky.sunElevation - 4 * gold);
  sky.sunIntensity *= 1 + 0.48 * gold;
  sky.sunColor.lerp(GOLD, 0.76 * gold);
  sky.ambientGround.lerp(HONEY, 0.13 * gold);
  sky.horizon.lerp(HONEY, 0.25 * gold);
  sky.cloudLight.lerp(HONEY, 0.38 * gold);
  sky.haze = haze;
  // Lamps come on early under dark clouds, and rooms are lit.
  const early = 0.35 * gloom * (1 - sky.night);
  sky.night += early * Math.min(1, Math.max(0, gloom * 4 - 2.4));
  sky.windows = Math.max(sky.windows, 0.13 + 0.17 * gloom * (1 - sky.night));
  return sky;
}

/**
 * The sky at a time of day, as `atmosphere.set` takes it. `sun...` is the moon while the sun is down; the two
 * change places while neither gives light.
 * @param {ReturnType<typeof createSky>} out @param {number} minutes after midnight
 */
export function skyAt(out, minutes) {
  out.golden = 0;
  const hour = minutes / 60;
  let i = 1;
  while (SKIES[i].hour < hour) i++;
  const a = SKIES[i - 1];
  const b = SKIES[i];
  const t = (hour - a.hour) / (b.hour - a.hour);
  for (const key of COLORS) out[key].lerpColors(a[key], b[key], t);
  for (const key of NUMBERS) out[key] = a[key] + (b[key] - a[key]) * t;
  if (hour >= MOON.rises || hour < MOON.sets) {
    const share = ((hour - MOON.rises + 24) % 24) / (MOON.sets + 24 - MOON.rises);
    out.sunAzimuth = MOON.from + (MOON.to - MOON.from) * share;
    out.sunElevation = Math.max(LOWEST_LIGHT, MOON.height * Math.sin(Math.PI * share));
  } else {
    const share = (hour - SUNRISE) / (SUNSET - SUNRISE);
    out.sunAzimuth = 60 + 240 * share;
    out.sunElevation = Math.max(LOWEST_LIGHT, HIGHEST * Math.sin(Math.PI * share));
  }
  return out;
}
