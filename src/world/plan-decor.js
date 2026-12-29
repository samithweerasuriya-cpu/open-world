import { DECK_HEIGHT, PAVEMENT_HEIGHT, PLAY_LIMIT } from '../config.js';
import { createRng } from '../core/rng.js';
import { streetName } from '../names.js';
import { groupArms, isLit } from '../roads/junction-rules.js';
import { pointAlong } from '../roads/polyline.js';
import { blockAt } from './block-shapes.js';
import { yawAlong, yawFacing } from './plan-streets.js';

const WHITE = 0xaeada6;
const SECOND_GROUP = 0.998; // the size that tells the lamps apart, see SIGNALS in surfaces.js

/**
 * Street dressing that never affects play: no colliders, and its own random streams, so
 * adding to it cannot move a building, a parked car or a tree.
 */
export function planDecor(seed, network, terrain, add) {
  const { junctions, segments, roads, cityRect, outerRects } = network;
  const onPavement = (x, z) => blockAt(network, x, z) !== null;
  const y = PAVEMENT_HEIGHT;

  for (const j of junctions) {
    if (j.x > cityRect.x1) continue;
    const rng = createRng(seed, 'decor-junction', j.id);
    const arms = new Map(j.arms.map((arm) => [arm.segment, arm]));
    if (isLit(j, cityRect)) {
      const { axis } = groupArms(j);
      const sizeOf = (arm) => (axis[j.arms.indexOf(arm)] ? 1 : SECOND_GROUP);
      // Where a street ends at another one there is no corner straight ahead: that light stands across the street.
      for (const arm of j.arms) {
        if (j.corners.some(({ to }) => arms.get(to).dirX * -arm.dirX + arms.get(to).dirZ * -arm.dirZ > 0.8)) continue;
        for (let s = 5; s < 22; s += 0.25) {
          const x = j.x - arm.dirX * s + arm.dirZ * 4.8;
          const z = j.z - arm.dirZ * s - arm.dirX * 4.8;
          if (!onPavement(x, z)) continue;
          const spot = [x - arm.dirX * 0.95, y, z - arm.dirZ * 0.95, yawAlong(-arm.dirX, -arm.dirZ)];
          add.prop('signal', ...spot);
          add.prop('signalLamps', ...spot, sizeOf(arm));
          break;
        }
      }
      // One signal per corner, for the traffic that leaves along the arm behind it.
      for (const corner of j.corners) {
        const x = corner.x + corner.inX * 0.95;
        const z = corner.z + corner.inZ * 0.95;
        if (!onPavement(x, z)) continue;
        const [from, to] = [arms.get(corner.from), arms.get(corner.to)];
        const yaw = yawAlong(to.dirX, to.dirZ);
        add.prop('signal', x, y, z, yaw);
        add.prop('signalLamps', x, y, z, yaw, sizeOf(to));
        if (to.dirX + to.dirZ > 0 === from.dirX + from.dirZ > 0 || rng.chance(0.3)) {
          for (const [arm, other, height] of [[to, from, 3.32], [from, to, 2.96]]) {
            const name = streetName(roads[segments[arm.segment].roadId]);
            add.decal(`street:${name}`, x + other.dirX * 0.02, y + height, z + other.dirZ * 0.02, 1.25, 0.31, { upright: true, yaw: yawAlong(arm.dirX, arm.dirZ), both: true });
          }
        }
        if (!rng.chance(0.4)) continue;
        const arm = rng.chance(0.5) ? to : from;
        const side = arm === to ? 1 : -1; // the pavement is on the right of the arm the walk goes on with
        const color = rng.pick(['newsRed', 'newsBlue', 'newsGreen']);
        for (let i = 0; i < rng.int(1, 3); i++) {
          const along = arm.clear + 2.3 + i * 0.62;
          const segment = segments[arm.segment];
          const across = side * (segment.half + 0.75);
          const spot = pointAlong(segment, arm.atStart ? along : segment.length - along, arm.atStart ? across : -across);
          const right = arm.atStart ? side : -side;
          if (onPavement(spot.x, spot.z)) add.prop(i ? rng.pick(['newsRed', 'newsBlue', 'newsGreen']) : color, spot.x, y, spot.z, yawFacing(spot.dirZ * right, -spot.dirX * right));
        }
      }
    }
    if (j.roundabout) continue;
    if (rng.chance(0.75)) add.decal('manhole', j.x + rng.range(-2, 2), 0.034, j.z + rng.range(-2, 2), 0.95, 0.95, { yaw: rng.range(0, 6) });
    add.decal('tar', j.x + rng.range(-3, 3), 0.028, j.z + rng.range(-3, 3), rng.range(1.6, 4), rng.range(1.6, 4), { alpha: 0.8 });
  }

  for (const segment of segments) {
    const rng = createRng(seed, 'decor-segment', segment.id);
    const start = segment.startClear;
    const end = segment.length - segment.endClear;
    const flat = (tile, s, across, length, width, options = {}) => {
      const { x, z, dirX, dirZ } = pointAlong(segment, s, across);
      add.decal(tile, x, 0.034, z, length, width, { yaw: yawAlong(dirX, dirZ), ...options });
    };
    const scatter = (count, each) => {
      for (let i = 0; i < count; i++) each(rng.range(start + 2, end - 2));
    };
    const { half } = segment;
    scatter(3, (s) => flat('oil', s, rng.range(-half + 1, half - 1), rng.range(1, 2.4), rng.range(1, 2.4), { alpha: 0.8 }));
    scatter(2, (s) => flat('tar', s, rng.range(-half + 2, half - 2), rng.range(1.5, 5), rng.range(1, 2.2)));
    scatter(2, (s) => flat(rng.pick(['crackA', 'crackB']), s, rng.range(-half + 1, half - 1), 2.4, 2.4, { yaw: rng.range(0, 6), alpha: 0.7 }));
    if (segment.kind === 'outer') continue;

    // Stop lines sit behind the crossings, on the lanes that approach each end.
    for (const [s, side, junction] of [[start + 3.7, -1, segment.a], [end - 3.7, 1, segment.b]]) {
      if (junctions[junction].arms.length < 2) continue;
      const lanes = segment.lanes * 3.5;
      const { x, z, dirX, dirZ } = pointAlong(segment, s, (side * lanes) / 2);
      add.marking({ x, z, sx: 0.42, sz: lanes - 0.5, yaw: yawAlong(dirX, dirZ), hex: WHITE, y: 0.03 });
      if (segment.kind !== 'avenue' || end - start < 24) continue;
      for (const lane of [1.75, 5.25]) {
        const p = pointAlong(segment, s - side * 7, side * lane);
        add.decal('arrow', p.x, 0.034, p.z, 1, 2.6, { yaw: yawFacing(p.dirX * side, p.dirZ * side), alpha: 0.75 });
      }
    }
    if (rng.chance(0.8)) flat('manhole', rng.range(start + 8, end - 8), rng.range(-2, 2), 0.95, 0.95, { yaw: rng.range(0, 6) });
    for (const side of [-1, 1]) {
      const kerb = side * half;
      for (const s of [start + 1.2, end - 1.2, (start + end) / 2]) flat('drain', s, kerb - side * 0.34, 0.95, 0.6);
      scatter(5, (s) => flat(rng.pick(['paper', 'cup', 'litter', 'litter', 'leaves', 'leaves']), s, kerb - side * rng.range(0.15, 0.6), 0.5, 0.5, { yaw: rng.range(0, 6) }));
      scatter(4, (s) => {
        const { x, z } = pointAlong(segment, s, side * (half + rng.range(0.4, 3.7)));
        const size = rng.range(0.25, 0.8);
        const tile = rng.pick(['paper', 'cup', 'litter', 'leaves', 'oil', 'leaves']);
        const yaw = rng.range(0, 6);
        if (onPavement(x, z)) add.decal(tile, x, y + 0.012, z, size, size, { yaw });
      });
      if (segment.kind === 'avenue' && end - start > 45 && rng.chance(0.45)) {
        const s = side > 0 ? end - 17 : start + 17;
        const stop = pointAlong(segment, s, side * (half + 1.75));
        const yaw = yawFacing(stop.dirZ * side, -stop.dirX * side);
        add.prop('busStop', stop.x, y, stop.z, yaw);
        const pole = pointAlong(segment, s + 3, side * (half + 0.5));
        add.prop('busPole', pole.x, y, pole.z, yaw);
        add.decal('busStop', pole.x, y + 2.55, pole.z, 0.42, 0.8, { upright: true, yaw: yawAlong(pole.dirZ, -pole.dirX), both: true });
      }
      if (rng.chance(0.5)) {
        const s = rng.range(start + 6, end - 6);
        for (let i = 0; i < rng.int(2, 4); i++) {
          const { x, z } = pointAlong(segment, s + i * 0.55, side * (half + 3.4 + rng.range(-0.2, 0.1)));
          const [turn, size] = [rng.range(0, 6), rng.range(0.8, 1.2)];
          if (onPavement(x, z)) add.prop('bag', x, y, z, turn, size);
        }
      }
    }
  }

  const waste = createRng(seed, 'decor-wasteland');
  for (let i = 0; i < 2600; i++) {
    const x = waste.range(cityRect.x1 + 1, PLAY_LIMIT + 10);
    const z = waste.range(-PLAY_LIMIT, PLAY_LIMIT);
    const yaw = waste.range(0, 6.28);
    const size = waste.range(0.7, 1.5);
    const type = waste.chance(0.7) ? 'stones' : 'scrap';
    if (outerRects.some((r) => x > r.x0 - 1 && x < r.x1 + 1 && z > r.z0 - 1 && z < r.z1 + 1)) continue;
    add.prop(type, x, terrain.height(x, z) - 0.03, z, yaw, size);
  }

  const rng = createRng(seed, 'decor-boardwalk');
  for (let i = 0; i < 70; i++) {
    const size = rng.range(0.25, 0.6);
    add.decal(rng.pick(['paper', 'cup', 'litter', 'leaves']), cityRect.x0 - rng.range(1, 12), DECK_HEIGHT + 0.012, rng.range(cityRect.z0, cityRect.z1), size, size, { yaw: rng.range(0, 6) });
  }
}
