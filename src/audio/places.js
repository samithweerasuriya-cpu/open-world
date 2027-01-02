import { DOWNTOWN } from '../world/plan-blocks.js';
import { smoothstep } from '../world/terrain.js';

const HUM = { full: 60, gone: 300, least: 0.35 }; // metres from the middle of downtown; least: share in the outer blocks
const EDGE = 70; // metres outside the blocks until the hum of the city is gone
const TOWARDS_SEA = 40; // metres before the boardwalk where it begins to fade
const SURF = 170; // metres inland where the waves are gone
const HARBOUR = { full: 10, gone: 35 }; // metres into the city: the first houses take the wind off the sea
const OPEN = { from: -10, full: 60 }; // metres outside the blocks: wind without houses
const WORKS = { full: 20, gone: 160 }; // metres from the strip with tanks, sheds and chimneys

/**
 * How much of each kind of place is around a point, 0 to 1, for the ambience.
 * @param {ReturnType<typeof import('../world/city-plan.js').createCityPlan>} plan
 */
export function createPlaces({ network, terrain }) {
  const { cityRect, outerRects } = network;
  const strip = { x0: cityRect.x1 + 24, x1: outerRects.find((r) => r.z1 - r.z0 > 300).x0 - 24, z0: cityRect.z0 + 42, z1: cityRect.z1 - 36 };
  let water = cityRect.x0;
  while (terrain.waterDepth(water, terrain.height(water, 0), 0) === 0) water -= 1;

  return {
    /** Where the sea begins, x in metres. */
    water,
    /** The part of the wasteland with industry. */
    strip,
    /** @param {{ city: number, waves: number, boardwalk: number, wasteland: number, industry: number }} out filled in */
    at(x, z, out) {
      const beyond = Math.max(z - cityRect.z1, cityRect.z0 - z);
      const landward = Math.max(x - cityRect.x1, beyond);
      const middle = 1 - smoothstep(HUM.full, HUM.gone, Math.hypot(x - DOWNTOWN.x, z - DOWNTOWN.z));
      out.city = (HUM.least + (1 - HUM.least) * middle) * (1 - smoothstep(0, EDGE, Math.max(landward, cityRect.x0 + TOWARDS_SEA - x)));
      out.waves = (1 - Math.min(1, Math.max(0, x - water) / SURF)) ** 2;
      out.boardwalk = 1 - smoothstep(-HARBOUR.full, HARBOUR.gone, x - cityRect.x0);
      out.wasteland = smoothstep(OPEN.from, OPEN.full, landward) * (1 - out.boardwalk);
      const away = Math.hypot(Math.max(strip.x0 - x, 0, x - strip.x1), Math.max(strip.z0 - z, 0, z - strip.z1));
      out.industry = out.wasteland * (1 - smoothstep(WORKS.full, WORKS.gone, away));
      return out;
    },
  };
}
