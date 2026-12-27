import { DECK_HEIGHT, PAVEMENT_HEIGHT, PLAY_LIMIT } from '../config.js';
import { createRng } from '../core/rng.js';
import { streetName } from '../names.js';

const WHITE = 0xaeada6;
const QUARTER = Math.PI / 2;

/**
 * Street dressing that never affects play: no colliders, and its own random streams, so
 * adding to it cannot move a building, a parked car or a tree.
 */
export function planDecor(seed, network, terrain, add) {
  const { junctions, segments, roads, blocks, cityRect, outerRects } = network;
  const onPavement = (x, z) => blocks.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
  const y = PAVEMENT_HEIGHT;

  for (const j of junctions) {
    if (j.x > cityRect.x1) continue;
    const rng = createRng(seed, 'decor-junction', j.id);
    // One signal per approach, on its far right corner. Yaw 0 stands south-east.
    for (const [sx, sz, yaw] of [[1, 1, 0], [1, -1, QUARTER], [-1, -1, QUARTER * 2], [-1, 1, QUARTER * 3]]) {
      const x = j.x + sx * (j.halfX + 0.75);
      const z = j.z + sz * (j.halfZ + 0.75);
      if (!onPavement(x, z)) continue;
      add.prop('signal', x, y, z, yaw);
      add.prop('signalLamps', x, y, z, yaw);
      if (yaw === 0 || yaw === QUARTER * 2 || rng.chance(0.3)) {
        const nameOf = (axis, at) => {
          const road = roads.find((r) => r.axis === axis && r.pos === at);
          return streetName(road);
        };
        add.decal(`street:${nameOf('x', j.z)}`, x - sx * 0.02, y + 3.32, z, 1.25, 0.31, { upright: true, yaw: 0, both: true });
        add.decal(`street:${nameOf('z', j.x)}`, x, y + 2.96, z - sz * 0.02, 1.25, 0.31, { upright: true, yaw: QUARTER, both: true });
      }
      if (rng.chance(0.4)) {
        const along = rng.chance(0.5);
        const color = rng.pick(['newsRed', 'newsBlue', 'newsGreen']);
        for (let i = 0; i < rng.int(1, 3); i++) {
          const step = 2.3 + i * 0.62;
          const px = x + (along ? sx * step : 0);
          const pz = z + (along ? 0 : sz * step);
          if (onPavement(px, pz)) add.prop(i ? rng.pick(['newsRed', 'newsBlue', 'newsGreen']) : color, px, y, pz, along ? (sz > 0 ? 0 : Math.PI) : sx > 0 ? QUARTER : -QUARTER);
        }
      }
    }
    if (rng.chance(0.75)) add.decal('manhole', j.x + rng.range(-2, 2), 0.034, j.z + rng.range(-2, 2), 0.95, 0.95, { yaw: rng.range(0, 6) });
    add.decal('tar', j.x + rng.range(-3, 3), 0.028, j.z + rng.range(-3, 3), rng.range(1.6, 4), rng.range(1.6, 4), { alpha: 0.8 });
  }

  for (const segment of segments) {
    const rng = createRng(seed, 'decor-segment', segment.id);
    const a = junctions[segment.a];
    const b = junctions[segment.b];
    const alongX = segment.axis === 'x';
    const start = alongX ? a.x + a.halfX : a.z + a.halfZ;
    const end = alongX ? b.x - b.halfX : b.z - b.halfZ;
    const centre = alongX ? a.z : a.x;
    const point = (s, across) => (alongX ? [s, centre + across] : [centre + across, s]);
    const flat = (tile, s, across, length, width, options = {}) => {
      const [x, z] = point(s, across);
      add.decal(tile, x, 0.034, z, length, width, { yaw: alongX ? 0 : QUARTER, ...options });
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
    for (const [s, side] of [[start + 3.7, alongX ? -1 : 1], [end - 3.7, alongX ? 1 : -1]]) {
      const lanes = segment.lanes * 3.5;
      const [x, z] = point(s, (side * lanes) / 2);
      const across = lanes - 0.5;
      add.marking({ x, z, sx: alongX ? 0.42 : across, sz: alongX ? across : 0.42, hex: WHITE, y: 0.03 });
      if (segment.kind !== 'avenue') continue;
      const inward = s < (start + end) / 2 ? 1 : -1;
      // Arrow tips point toward the junction.
      const yaw = alongX ? (inward > 0 ? QUARTER : -QUARTER) : inward > 0 ? 0 : Math.PI;
      for (const lane of [1.75, 5.25]) {
        const [px, pz] = point(s + inward * 7, side * lane);
        add.decal('arrow', px, 0.034, pz, 1, 2.6, { yaw, alpha: 0.75 });
      }
    }
    if (rng.chance(0.8)) flat('manhole', rng.range(start + 8, end - 8), rng.range(-2, 2), 0.95, 0.95, { yaw: rng.range(0, 6) });
    for (const side of [-1, 1]) {
      const kerb = side * half;
      const [tx, tz] = point((start + end) / 2, side * (half + 1));
      if (!onPavement(tx, tz)) continue;
      for (const s of [start + 1.2, end - 1.2, (start + end) / 2]) flat('drain', s, kerb - side * 0.34, 0.95, 0.6);
      scatter(5, (s) => flat(rng.pick(['paper', 'cup', 'litter', 'litter', 'leaves', 'leaves']), s, kerb - side * rng.range(0.15, 0.6), 0.5, 0.5, { yaw: rng.range(0, 6) }));
      scatter(4, (s) => {
        const [x, z] = point(s, side * (half + rng.range(0.4, 3.7)));
        const size = rng.range(0.25, 0.8);
        add.decal(rng.pick(['paper', 'cup', 'litter', 'leaves', 'oil', 'leaves']), x, y + 0.012, z, size, size, { yaw: rng.range(0, 6) });
      });
      if (segment.kind === 'avenue' && end - start > 45 && rng.chance(0.45)) {
        const s = side > 0 === alongX ? end - 17 : start + 17;
        const [x, z] = point(s, side * (half + 1.75));
        const yaw = alongX ? (side > 0 ? 0 : Math.PI) : side > 0 ? QUARTER : -QUARTER;
        add.prop('busStop', x, y, z, yaw);
        const [px, pz] = point(s + 3, side * (half + 0.5));
        add.prop('busPole', px, y, pz, yaw);
        add.decal('busStop', px, y + 2.55, pz, 0.42, 0.8, { upright: true, yaw: alongX ? QUARTER : 0, both: true });
      }
      if (rng.chance(0.5)) {
        const [x, z] = point(rng.range(start + 6, end - 6), side * (half + 3.4));
        for (let i = 0; i < rng.int(2, 4); i++) add.prop('bag', x + (alongX ? i * 0.55 : rng.range(-0.2, 0.1)), y, z + (alongX ? rng.range(-0.2, 0.1) : i * 0.55), rng.range(0, 6), rng.range(0.8, 1.2));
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
