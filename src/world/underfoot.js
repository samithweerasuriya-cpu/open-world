import { DECK_HEIGHT, PAVEMENT_HEIGHT } from '../config.js';

export const SURFACES = ['asphalt', 'pavement', 'planks', 'grass', 'soil', 'sand'];

const PARK_EDGE = 4; // metres of pavement around the grass of a park
const SHORE = 12; // metres past the city's edge where the ground turns to sand
const ON_TOP = 1; // metres above the ground: standing on a container, a car or a roof
const ON_TOP_OUTSIDE = 2; // the drawn hills cut corners, by more than a metre on the ridge

const inside = (r, x, z, margin = 0) => x >= r.x0 + margin && x <= r.x1 - margin && z >= r.z0 + margin && z <= r.z1 - margin;

/**
 * What someone at a point stands on. Follows what `addGround` in chunk-builder.js draws, the highest first;
 * a test compares the two. Things on the ground are not looked at: high above it, the answer is `pavement`,
 * the plainest hard one.
 * @param {ReturnType<typeof import('./city-plan.js').createCityPlan>} plan
 * @param {number} x
 * @param {number} z
 * @param {number} [y] height of the feet
 * @returns {string} one of SURFACES
 */
export function groundAt(plan, x, z, y = -Infinity) {
  const { cityRect, outerRects, blocks } = plan.network;
  if (inside(cityRect, x, z)) {
    for (const block of blocks) {
      if (!inside(block, x, z)) continue;
      return block.park && inside(block, x, z, PARK_EDGE) && y < PAVEMENT_HEIGHT + ON_TOP ? 'grass' : 'pavement';
    }
    return y > ON_TOP ? 'pavement' : 'asphalt';
  }
  for (const deck of plan.decks) if (inside(deck, x, z)) return y > DECK_HEIGHT + ON_TOP ? 'pavement' : 'planks';
  for (const road of outerRects) if (inside(road, x, z)) return y > ON_TOP ? 'pavement' : 'asphalt';
  if (y > plan.terrain.height(x, z) + ON_TOP_OUTSIDE) return 'pavement';
  return x < cityRect.x0 - SHORE ? 'sand' : 'soil';
}
