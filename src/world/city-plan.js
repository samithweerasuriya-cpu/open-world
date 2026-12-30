import { CHUNK_MAX, CHUNK_MIN, CHUNK_SIZE } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { createRoadNetwork } from '../roads/road-network.js';
import { shapeGround } from './block-shapes.js';
import { choosePlaces, DOWNTOWN, planBlock } from './plan-blocks.js';
import { dressShops } from './plan-places.js';
import { centreOf } from './polygon.js';
import { planDecor } from './plan-decor.js';
import { planOutskirts } from './plan-outskirts.js';
import { planSpawn, planStreets } from './plan-streets.js';
import { planDecks, planWaterfront } from './plan-waterfront.js';
import { createTerrain } from './terrain.js';

/**
 * Raise when buildings, props or places of a seed change: the small activities depend on them. The streets have
 * LAYOUT_VERSION in roads/road-network.js, and races depend on nothing else.
 */
export const CONTENT_VERSION = 3; // 2 since v0.3.0: more signal poles at the crossings; 3: container yards and fences along the harbour road, a row of shops on the boardwalk

export const chunkKey = (cx, cz) => `${cx},${cz}`;
export const chunkOf = (value) => Math.floor(value / CHUNK_SIZE);

/**
 * Everything the city contains, as plain data sorted into chunks. Deterministic: each block
 * and road draws from its own random stream, so nothing depends on load order.
 *
 * buildings:  { x, z, tiers: [{ y, h, sx, sz, quad, wall, tint }], roof, ... }   see footprint.js
 * props:      { type, x, y, z, yaw, scale }                        instanced
 * structures: { shape: 'box' | 'cylinder' | 'beam', x, y, z, sx, sy, sz, hex, solid, hidden, ... }
 *             y is the base; a cylinder uses sx as radius and sz as top radius
 * markings:   { x, z, sx, sz, yaw, hex, y }                        flat paint and patches
 * decals:     { tile, x, y, z, sx, sz, yaw, upright, alpha }       pictures from the decal atlas
 * parking:    { x, y, z, dirX, dirZ }                              y only off the street
 * vents:      { x, z, phase }
 * clockTower: { x, y, z, angle }                                 on the market square
 * decks:      boardwalk and dock rectangles
 */
export function createCityPlan(seed) {
  const network = createRoadNetwork(seed);
  const decks = planDecks(network.cityRect);
  const terrain = createTerrain(seed, network, decks);
  const chunks = new Map();
  for (let cx = CHUNK_MIN; cx <= CHUNK_MAX; cx++) {
    for (let cz = CHUNK_MIN; cz <= CHUNK_MAX; cz++) {
      chunks.set(chunkKey(cx, cz), { cx, cz, buildings: [], props: [], structures: [], markings: [], decals: [] });
    }
  }
  const chunkFor = (x, z) => chunks.get(chunkKey(chunkOf(x), chunkOf(z)));
  const parked = [];
  let clockTower = null;
  const add = {
    parked: (spot) => parked.push(spot),
    clockTower: (spot) => (clockTower = spot),
    building: (b) => chunkFor(b.x, b.z).buildings.push(b),
    prop: (type, x, y, z, yaw = 0, scale = 1) => chunkFor(x, z)?.props.push({ type, x, y, z, yaw, scale }),
    marking: (m) => chunkFor(m.x, m.z)?.markings.push(m),
    decal: (tile, x, y, z, sx, sz, options = {}) => chunkFor(x, z)?.decals.push({ tile, x, y, z, sx, sz, yaw: 0, ...options }),
    box: (x, y, z, sx, sy, sz, hex, options = {}) =>
      chunkFor(x, z)?.structures.push({ shape: 'box', x, y, z, sx, sy, sz, hex, solid: true, ...options }),
    /** A square bar between two points, to look at only. */
    beam: ([x, y, z], to, thick, hex) => chunkFor(x, z)?.structures.push({ shape: 'beam', x, y, z, sx: thick, sy: thick, sz: thick, to, hex, solid: false }),
    cylinder: (x, y, z, radius, sy, topRadius, hex, options = {}) =>
      chunkFor(x, z)?.structures.push({ shape: 'cylinder', x, y, z, sx: radius, sy, sz: topRadius, hex, solid: true, ...options }),
  };

  // The tallest building stands on the block in the middle of downtown.
  const middle = network.blocks.filter((b) => b.kind === 'block').reduce((best, block) => {
    const { x, z } = centreOf(block.points);
    const distance = exact.hypot(x - DOWNTOWN.x, z - DOWNTOWN.z);
    return best && !exact.clearlyLess(distance, best.distance) ? best : { block, distance };
  }, null).block;
  choosePlaces(createRng(seed, 'places'), network.blocks, middle);
  for (const block of network.blocks) planBlock(createRng(seed, 'block', block.id), block, block === middle, add);
  shapeGround(network);
  const { parking, vents } = planStreets(seed, network, add);
  planWaterfront(createRng(seed, 'waterfront'), seed, network, decks, add);
  planOutskirts(createRng(seed, 'outskirts'), seed, network, terrain, add);

  planDecor(seed, network, terrain, add);

  const plan = { seed, network, terrain, decks, chunks, parking: [...parking, ...parked], vents, clockTower, spawn: planSpawn(network) };
  dressShops(createRng(seed, 'shops'), plan, add);
  return plan;
}
