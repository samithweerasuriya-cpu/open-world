import { linesNear } from './near-grid.js';
import { closestOn } from './polyline.js';

const halfOf = (segment) => segment.half;
const spare = {};

/**
 * The road closest to a point, measured to its kerb: the one question all code asks about where the streets are.
 * `along` counts from junction a of the segment; `across` is to the right of that direction, negative to the left.
 * `beyond` is the distance past the kerb, negative on the road.
 * @param {{ segments: any[] }} network
 * @returns {{ segment: any, x: number, z: number, dirX: number, dirZ: number, along: number, across: number, distance: number, beyond: number }}
 */
export function nearestRoad(network, x, z, out = {}) {
  out.beyond = Infinity;
  for (const segment of linesNear(network.segments, x, z, halfOf)) {
    closestOn(segment, x, z, spare);
    if (spare.distance - segment.half >= out.beyond) continue;
    Object.assign(out, spare);
    out.beyond = spare.distance - segment.half;
    out.segment = segment;
  }
  return out;
}
