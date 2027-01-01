import { CHUNK_SIZE } from '../config.js';

/** Index the immutable plans once. Only the overlapping starts need a distance check.
 * @param {Record<string, object>} plans @param {number} radius */
export function nearStarts(plans, radius) {
  const cells = new Map();
  const empty = [];
  const cell = (n) => Math.floor(n / CHUNK_SIZE);
  const key = (x, z) => x * 4096 + z;
  for (const id in plans) {
    const { x, z } = plans[id].start;
    for (let i = cell(x - radius); i <= cell(x + radius); i++) {
      for (let j = cell(z - radius); j <= cell(z + radius); j++) {
        const k = key(i, j);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(id);
      }
    }
  }
  return (x, z) => cells.get(key(cell(x), cell(z))) ?? empty;
}
