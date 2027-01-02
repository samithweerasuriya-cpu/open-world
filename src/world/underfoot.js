import { ISLAND, ISLAND_YARDS, offIsland } from './island.js';
import { DECK_HEIGHT, PAVEMENT_HEIGHT, VERGE } from '../config.js';
import { blockAt } from './block-shapes.js';
import { insidePolygon } from './polygon.js';

export const SURFACES = ['asphalt', 'pavement', 'planks', 'grass', 'soil', 'sand'];

const SHORE = 12; // metres past the city's edge where the ground turns to sand
const ON_TOP = 1; // metres above the ground: standing on a container, a car or a roof
const ON_TOP_OUTSIDE = 2; // the drawn hills cut corners, by more than a metre on the ridge

const inside = (r, x, z, more = 0) => x >= r.x0 - more && x <= r.x1 + more && z >= r.z0 - more && z <= r.z1 + more;

const ISLAND_EAST = ISLAND.x + ISLAND.halfX + 40;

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
  const { cityRect, outerRects } = plan.network;
  if (inside(cityRect, x, z)) {
    const block = blockAt(plan.network, x, z);
    if (block) {
      if (y >= PAVEMENT_HEIGHT + ON_TOP) return 'pavement';
      if (block.green && insidePolygon(block.green.points, x, z)) return 'grass';
      return block.tarmac && insidePolygon(block.tarmac.points, x, z) ? 'asphalt' : 'pavement';
    }
    return y > ON_TOP ? 'pavement' : 'asphalt';
  }
  const road = plan.terrain.road?.(x, z) ?? null;
  if (road !== null && y > road - 2) return y > road + ON_TOP ? 'pavement' : 'asphalt';
  for (const deck of plan.decks) if (inside(deck, x, z)) return y > DECK_HEIGHT + ON_TOP ? 'pavement' : 'planks';
  for (const road of outerRects) if (inside(road, x, z)) return y > ON_TOP ? 'pavement' : 'asphalt';
  if (plan.network.curves && (Math.abs(z) >= 670 || z > 500 || x < -600)) {
    for (const piece of plan.network.curves) {
      if (inside(piece, x, z) && insidePolygon(piece.points, x, z)) return y > ON_TOP ? 'pavement' : 'asphalt';
    }
  }
  if (y > plan.terrain.height(x, z) + ON_TOP_OUTSIDE) return 'pavement';
  if (x > cityRect.x1) for (const road of outerRects) if (inside(road, x, z, VERGE.pavement)) return 'pavement';
  if (x < ISLAND_EAST && plan.island) {
    if (ISLAND_YARDS.some(([mx, mz, hx, hz]) => Math.abs(x - mx) <= hx && Math.abs(z - mz) <= hz)) return 'asphalt';
    return offIsland(x, z) < -22 ? 'soil' : 'sand';
  }
  return x < cityRect.x0 - SHORE ? 'sand' : 'soil';
}
