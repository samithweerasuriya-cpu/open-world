import { createRng } from '../core/rng.js';
import { PLACE_NAMES, SHOP_NAMES } from '../names.js';
import { OPEN_SHOPS, shopSigns } from './shop-fronts.js';

/** Shop types on the map: which signs qualify, and the shop front that suits them best. */
const SHOP_TYPES = [
  ['diner', [3, 28], 'diner'], ['bar', [4, 31], 'bar'], ['pharmacy', [23], 'grocery'], ['garage', [30], 'hardware'],
  ['pawn', [8], 'electronics'], ['grocery', [0, 19], 'grocery'], ['clothes', [6, 21], 'laundry'], ['coffee', [12, 13], 'bakery'],
];
const SPREAD = 200; // metres; further apart than this counts the same

/**
 * Places worth finding, as plain data for the maps now and for shops and missions in v0.5.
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
  const park = blocks.find((b) => b.park);
  const middle = (r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
  add('race', course.start);
  add('docks', { x: pier.x1 - 4, z: (pier.z0 + pier.z1) / 2 });
  add('boardwalk', middle(boardwalk));
  add('tower', tower && { x: tower.x, z: tower.z + tower.tiers[0].sz / 2 + 2 });
  add('factory', works && { x: works.x - works.tiers[0].sx / 2 - 3, z: works.z });
  add('park', park && middle(park));

  for (const [type, names, unit] of SHOP_TYPES) {
    let best = null;
    for (const sign of signs) {
      if (!names.includes(sign.name)) continue;
      const nearest = Math.min(...places.map((p) => Math.hypot(p.x - sign.x, p.z - sign.z)));
      const score = Math.min(nearest, SPREAD) + (sign.unit === unit ? 60 : 0) + rng.range(0, 40);
      if (!best || score > best.score) best = { ...sign, score };
    }
    add(type, best, best && SHOP_NAMES[best.name]);
  }
  return places;
}
