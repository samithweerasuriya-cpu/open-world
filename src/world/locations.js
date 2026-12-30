import { createRng } from '../core/rng.js';
import { planRuns, RUN_KINDS } from '../activities/side-runs.js';
import * as exact from '../core/exact-math.js';
import { COURSE_NAMES, PLACE_NAMES, SHOP_NAMES } from '../names.js';
import { centreOf } from './polygon.js';
import { OPEN_SHOPS, shopSigns, wallPlane } from './shop-fronts.js';

/** Shop types on the map: which signs qualify, and the shop front that suits them best. */
const SHOP_TYPES = [
  ['diner', [3, 28], 'diner'], ['bar', [4, 31], 'bar'], ['pharmacy', [23], 'grocery'], ['garage', [30], 'hardware'],
  ['pawn', [8], 'electronics'], ['grocery', [0, 19], 'grocery'], ['clothes', [6, 21], 'laundry'], ['coffee', [12, 13], 'bakery'],
];
const SPREAD = 200; // metres; further apart than this counts the same

/**
 * Places worth finding, as plain data for the maps now and for shops and missions in v0.7.
 * Every one exists in the city: a shop is a real sign, and the rest are real structures.
 * @param {ReturnType<typeof import('./city-plan.js').createCityPlan>} plan
 * @param {{ start: { x: number, z: number } }} course
 * @returns {{ id: string, type: string, name: string, x: number, z: number }[]}
 */
export function planLocations(plan, course) {
  const rng = createRng(plan.seed, 'locations');
  const { cityRect, blocks } = plan.network;
  const buildings = [...plan.chunks.values()].flatMap((chunk) => chunk.buildings);
  const signs = buildings.flatMap(shopSigns).filter((sign) => OPEN_SHOPS.has(sign.unit));
  const places = [];
  const add = (type, spot, name = PLACE_NAMES[type]) => {
    if (spot) places.push({ id: type, type, name, x: spot.x, z: spot.z });
  };

  const [boardwalk, ...piers] = plan.decks;
  const pier = piers.find((p) => p.cargo);
  const tower = buildings.find((b) => b.mast === 24);
  const works = buildings.find((b) => b.x > cityRect.x1);
  const placeFor = (use) => blocks.find((b) => b.place?.use === use)?.place.points;
  const middle = (r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
  add('race', course.start);
  add('docks', { x: pier.x1 - 4, z: (pier.z0 + pier.z1) / 2 });
  add('boardwalk', middle(boardwalk));
  const door = tower && wallPlane(tower, tower.tiers[0], tower.face ?? 1).at(0, 0, 2);
  add('tower', door && { x: door[0], z: door[2] });
  add('factory', works && { x: works.x - works.tiers[0].sx / 2 - 3, z: works.z });
  add('clock', plan.clockTower);
  for (const use of ['park', 'square', 'carPark']) add(use, centreOf(placeFor(use)));

  for (const [type, names, unit] of SHOP_TYPES) {
    let best = null;
    for (const sign of signs) {
      if (!names.includes(sign.name)) continue;
      const nearest = Math.min(...places.map((p) => exact.hypot(p.x - sign.x, p.z - sign.z)));
      const score = Math.min(nearest, SPREAD) + (sign.unit === unit ? 60 : 0) + rng.range(0, 40);
      if (!best || exact.clearlyLess(best.score, score)) best = { ...sign, score };
    }
    add(type, best, best && SHOP_NAMES[best.name]);
  }
  // Beside the street, where a car can get to them.
  const { delivery, smash } = planRuns(plan, places);
  add('delivery', delivery.start);
  add('smash', smash.start);
  return places;
}

/** The places the small activities are planned from: those that were there before them. */
export const placesForRuns = (locations) => locations.slice(0, locations.findIndex((l) => l.type === 'delivery'));
/** The places where the small activities begin. */
export const runStarts = (locations) => locations.filter((l) => l.type in RUN_KINDS);

/** The starts of the courses that are not among the locations yet. */
export const courseStarts = (courses) => Object.entries(courses).filter(([id]) => id !== 'loop')
  .map(([id, { start }]) => ({ id: `race-${id}`, type: 'race', name: COURSE_NAMES[id], x: start.x, z: start.z }));
