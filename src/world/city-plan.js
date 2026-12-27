import { CHUNK_MAX, CHUNK_MIN, CHUNK_SIZE } from '../config.js';
import { createRng } from '../core/rng.js';
import { createRoadNetwork } from '../roads/road-network.js';
import { planBlock } from './plan-blocks.js';
import { planDecor } from './plan-decor.js';
import { planOutskirts } from './plan-outskirts.js';
import { planSpawn, planStreets } from './plan-streets.js';
import { planDecks, planWaterfront } from './plan-waterfront.js';
import { createTerrain } from './terrain.js';

export const chunkKey = (cx, cz) => `${cx},${cz}`;
export const chunkOf = (value) => Math.floor(value / CHUNK_SIZE);

/**
 * Everything the city contains, as plain data sorted into chunks. Deterministic: each block
 * and road draws from its own random stream, so nothing depends on load order.
 *
 * buildings:  { x, z, tiers: [{ y, h, sx, sz, ox, oz, taper, wall, tint }], roof, ... }
 * props:      { type, x, y, z, yaw, scale }                        instanced
 * structures: { shape: 'box' | 'cylinder', x, y, z, sx, sy, sz, hex, solid, hidden, ... }
 *             y is the base; a cylinder uses sx as radius and sz as top radius
 * markings:   { x, z, sx, sz, hex, y }                             flat paint and patches
 * decals:     { tile, x, y, z, sx, sz, yaw, upright, alpha }       pictures from the decal atlas
 * parking:    { x, z, dirX, dirZ }
 * vents:      { x, z, phase }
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
  const add = {
    building: (b) => chunkFor(b.x, b.z).buildings.push(b),
    prop: (type, x, y, z, yaw = 0, scale = 1) => chunkFor(x, z)?.props.push({ type, x, y, z, yaw, scale }),
    marking: (m) => chunkFor(m.x, m.z)?.markings.push(m),
    decal: (tile, x, y, z, sx, sz, options = {}) => chunkFor(x, z)?.decals.push({ tile, x, y, z, sx, sz, yaw: 0, ...options }),
    box: (x, y, z, sx, sy, sz, hex, options = {}) =>
      chunkFor(x, z)?.structures.push({ shape: 'box', x, y, z, sx, sy, sz, hex, solid: true, ...options }),
    cylinder: (x, y, z, radius, sy, topRadius, hex, options = {}) =>
      chunkFor(x, z)?.structures.push({ shape: 'cylinder', x, y, z, sx: radius, sy, sz: topRadius, hex, solid: true, ...options }),
  };

  for (const block of network.blocks) planBlock(createRng(seed, 'block', block.id), block, add);
  const { parking, vents } = planStreets(seed, network, add);
  planWaterfront(createRng(seed, 'waterfront'), network, decks, add);
  planOutskirts(createRng(seed, 'outskirts'), network, terrain, add);

  planDecor(seed, network, terrain, add);

  return { seed, network, terrain, decks, chunks, parking, vents, spawn: planSpawn(network) };
}
