import { SEA_LEVEL } from '../config.js';
import * as exact from '../core/exact-math.js';
import { hashSeed } from '../core/rng.js';
import { quayOf } from './plan-waterfront.js';

export const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const rectDistance = (r, x, z) =>
  exact.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

const FLAT = -0.1; // just below road level so roads never fight the ground for depth
/** Beside the row of shops the water is deep at once. The sea's shader knows the same numbers. */
export const QUAY = { deep: 3.6, wall: 4, fade: 9 };
const RIDGE = { start: 440, top: 506, height: 34 };

/** Height field for shore, sea bed, low hills and the ridge that closes the map. */
export function createTerrain(seed, { cityRect, outerRects }, decks = []) {
  const flats = [cityRect, ...outerRects];
  const salt = hashSeed(seed, 'terrain');
  const lattice = (ix, iz) => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ salt;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x, z) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const u = smoothstep(0, 1, x - ix);
    const v = smoothstep(0, 1, z - iz);
    const top = lattice(ix, iz) * (1 - u) + lattice(ix + 1, iz) * u;
    const low = lattice(ix, iz + 1) * (1 - u) + lattice(ix + 1, iz + 1) * u;
    return top * (1 - v) + low * v;
  };

  const quay = quayOf(cityRect);
  const height = (x, z) => {
    const seaward = cityRect.x0 - 14 - x;
    if (seaward > 0) {
      const shore = 1.1 * exact.pow(Math.min(1, seaward / 60), 1.3)
        + QUAY.deep * smoothstep(0, QUAY.wall, seaward) * smoothstep(0, QUAY.fade, Math.min(z - quay.z0, quay.z1 - z));
      return FLAT - shore - 8 * smoothstep(52, 150, seaward);
    }
    let distance = Infinity;
    for (const rect of flats) distance = Math.min(distance, rectDistance(rect, x, z));
    const inland = smoothstep(cityRect.x0, cityRect.x0 + 70, x);
    const open = smoothstep(16, 75, distance) * inland;
    const hills = (noise(x / 46, z / 34) * 0.75 + noise(x / 17 + 40, z / 17) * 0.25) * 6.5 * open;
    const edge = Math.max(Math.abs(z), x);
    const ridge = smoothstep(RIDGE.start, RIDGE.top, edge) * inland * RIDGE.height * (0.65 + 0.6 * noise(x / 38 - 90, z / 38));
    return FLAT + hills + ridge;
  };

  return {
    height,
    /** Slow noise in 0..1 for ground colour. */
    patch: (x, z) => noise(x / 24 + 11, z / 24 - 7) * 0.7 + noise(x / 7, z / 7) * 0.3,
    /** True on tarmac, pavement or decking; false on dirt and gravel. */
    isPaved: (x, z) => [...flats, ...decks].some((rect) => rectDistance(rect, x, z) === 0),
    waterDepth: (x, y, z) => (x < cityRect.x0 ? Math.max(0, SEA_LEVEL - y) : 0),
  };
}
