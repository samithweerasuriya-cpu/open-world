import { PAVEMENT_HEIGHT } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { pointAlong } from '../roads/polyline.js';

const WHITE = 0xaeada6;
export const YELLOW = 0xab8a40;
const PATCHES = [0x3b3d3f, 0x434547, 0x5a5b5a, 0x36383a];

/** Turn that lays the length of something along a direction, and the one that makes a prop face that way. */
export const yawAlong = (dirX, dirZ) => exact.atan2(-dirZ, dirX);
export const yawFacing = (dirX, dirZ) => exact.atan2(-dirX, -dirZ);

/** Lane paint, patched tarmac, street furniture, vents and kerbside parking. */
export function planStreets(seed, { segments }, add) {
  const parking = [];
  const vents = [];

  for (const segment of segments) {
    const rng = createRng(seed, 'segment', segment.id);
    const wear = createRng(seed, 'wear', segment.id); // separate, so looks never move parked cars
    const start = segment.startClear;
    const end = segment.length - segment.endClear;
    const strip = (along, across, length, width, hex, y = 0.03) => {
      const { x, z, dirX, dirZ } = pointAlong(segment, along, across);
      add.marking({ x, z, sx: length, sz: width, yaw: yawAlong(dirX, dirZ), hex, y });
    };
    const line = (...args) => {
      if (!wear.chance(0.12)) strip(...args); // some paint has worn away
    };

    // Centre lines run without a break between the stop lines; lane lines are half paint.
    const clear = segment.kind === 'outer' ? 0.5 : 4.2;
    const centreLine = (s, across, width) => {
      const from = Math.max(start + clear, s - 4.5);
      const to = s + 9 < end - 4 ? s + 4.5 : end - clear;
      if (to > from) strip((from + to) / 2, across, to - from, width, YELLOW);
    };
    const laneEdge = segment.lanes * 3.5;
    for (let s = start + 5; s < end - 4; s += 9) {
      if (segment.kind === 'avenue') {
        centreLine(s, 0.22, 0.14);
        centreLine(s, -0.22, 0.14);
        line(s, 3.5, 4.5, 0.14, WHITE);
        line(s, -3.5, 4.5, 0.14, WHITE);
      } else {
        centreLine(s, 0, 0.16);
        wear.next(); // keeps later draws, and so the trees, where they were
      }
      if (segment.parking) {
        line(s, laneEdge, 0.7, 0.12, WHITE);
        line(s, -laneEdge, 0.7, 0.12, WHITE);
      }
    }
    for (let s = start + 3; s < end - 6; s += wear.range(9, 26)) {
      const length = wear.range(1.5, 7);
      const reach = segment.half - 1.4;
      strip(s, wear.range(-reach, reach), length, wear.range(0.9, 2.6), wear.pick(PATCHES), 0.012);
    }
    if (segment.kind === 'outer') continue;

    if (wear.chance(0.5)) {
      const { x, z } = pointAlong(segment, wear.range(start + 8, end - 8), wear.pick([-1, 1]) * wear.range(0.9, 1.6));
      vents.push({ x, z, phase: wear.next() });
      add.prop('vent', x, 0.02, z);
    }
    for (const [at, inward] of [[start, 1], [end, -1]]) {
      for (let across = -segment.half + 1; across < segment.half - 0.4; across += 1.3) line(at + inward * 1.6, across, 2.4, 0.55, WHITE);
    }
    // Furniture stops short of the corner so nothing stands in the junction.
    const furnish = (type, s, side, inset, yaw, scale) => {
      if (s > end - 2) return;
      const { x, z, dirX, dirZ } = pointAlong(segment, s, side * (segment.half + inset));
      add.prop(type, x, PAVEMENT_HEIGHT, z, yaw ?? yawFacing(dirZ * side, -dirX * side), scale);
    };
    /** An iron grate in the slabs, round the foot of a tree. */
    const grate = (s, side) => {
      if (s > end - 2) return;
      const { x, z, dirX, dirZ } = pointAlong(segment, s, side * (segment.half + 1.1));
      add.decal('drain', x, PAVEMENT_HEIGHT + 0.012, z, 1.25, 1.25, { yaw: yawAlong(dirX, dirZ) });
    };
    for (let s = start + 8; s < end - 6; s += 24) {
      for (const side of [-1, 1]) {
        furnish('lamp', s + (side > 0 ? 12 : 0), side, 0.7);
        if (wear.chance(segment.kind === 'avenue' ? 0.85 : 0.5)) {
          grate(s + (side > 0 ? 0 : 12), side);
          furnish(wear.chance(0.65) ? 'tree' : 'treeRust', s + (side > 0 ? 0 : 12), side, 1.1, wear.range(0, 6.28), wear.range(0.8, 1.15));
        }
        if (wear.chance(0.5)) furnish('bin', s + wear.range(3, 9), side, 0.75, wear.range(0, 6.28));
      }
    }
    for (const side of [-1, 1]) {
      if (wear.chance(0.6)) furnish('hydrant', wear.range(start + 14, end - 14), side, 0.6, wear.range(0, 6.28));
    }
    if (segment.parking) {
      for (let s = start + 12; s < end - 12; s += 7) {
        for (const side of [-1, 1]) {
          if (!rng.chance(0.13)) continue;
          const { x, z, dirX, dirZ } = pointAlong(segment, s, side * (segment.half - 1.25));
          parking.push({ x, z, dirX: dirX * side, dirZ: dirZ * side }); // traffic keeps right
        }
      }
    }
  }
  return { parking, vents };
}

/** Start on the pavement of a central street, next to one of each car. */
export function planSpawn({ segments }) {
  let best = null;
  for (const segment of segments) {
    const s = segment.length / 2;
    const { x, z, dirX, dirZ } = pointAlong(segment, s);
    if (!segment.parking || Math.abs(dirZ) < 0.95) continue;
    const room = segment.length - segment.startClear - segment.endClear;
    if (room < 36) continue;
    const score = exact.hypot(x + 110, z - 60) - room * 0.3;
    if (!best || exact.clearlyLess(score, best.score)) best = { score, segment, s: (segment.startClear + segment.length - segment.endClear) / 2, dirX, dirZ };
  }
  // The east side of the street, where traffic heads north.
  const side = best.dirZ > 0 ? -1 : 1;
  const { segment, s } = best;
  const cars = [-8, 0, 8].map((offset) => {
    const { x, z, dirX, dirZ } = pointAlong(segment, s - side * offset, side * (segment.half - 1.25));
    return { x, z, dirX: dirX * side, dirZ: dirZ * side };
  });
  const at = pointAlong(segment, s - side, side * (segment.half + 1.8));
  return { player: { x: at.x, z: at.z, yaw: yawFacing(at.dirX * side, at.dirZ * side) + 0.15 }, cars };
}
