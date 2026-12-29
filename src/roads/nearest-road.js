import * as exact from '../core/exact-math.js';
import { closestOn } from './polyline.js';

const boxes = new WeakMap(); // network -> one box round each segment

const boxesOf = (network) => {
  if (!boxes.has(network)) {
    boxes.set(network, network.segments.map(({ points }) => ({
      x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)),
      z0: Math.min(...points.map((p) => p.z)), z1: Math.max(...points.map((p) => p.z)),
    })));
  }
  return boxes.get(network);
};

/**
 * The road closest to a point, measured to its kerb: the one question all code asks about where the streets are.
 * `along` counts from junction a of the segment; `across` is to the right of that direction, negative to the left.
 * `beyond` is the distance past the kerb, negative on the road.
 * @param {{ segments: any[] }} network
 * @returns {{ segment: any, x: number, z: number, dirX: number, dirZ: number, along: number, across: number, distance: number, beyond: number }}
 */
export function nearestRoad(network, x, z, out = {}) {
  const list = boxesOf(network);
  const spare = {};
  out.beyond = Infinity;
  for (let i = 0; i < list.length; i++) {
    const box = list[i];
    const segment = network.segments[i];
    const least = exact.hypot(Math.max(box.x0 - x, 0, x - box.x1), Math.max(box.z0 - z, 0, z - box.z1));
    if (least - segment.half >= out.beyond) continue;
    closestOn(segment, x, z, spare);
    if (spare.distance - segment.half >= out.beyond) continue;
    Object.assign(out, spare);
    out.beyond = spare.distance - segment.half;
    out.segment = segment;
  }
  return out;
}
