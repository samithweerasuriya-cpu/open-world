import { PLAY_LIMIT } from '../config.js';
import { planHarbourRoad, yardSpots } from './plan-harbour.js';
import { CONTAINER_COLORS } from './plan-waterfront.js';

const RUST = [0x7c5541, 0x6f6257, 0x84694f, 0x6a6d6b];

/** Industrial wasteland east of the city, and scrub on the hills around it. */
export function planOutskirts(rng, seed, network, terrain, add) {
  const { cityRect, outerRects } = network;
  const yards = yardSpots(network);
  const inYard = (x, z, margin) => yards.some((yard) => Math.abs(z - yard.z) < 19 + margin && x > yard.x - 56 - margin && x < yard.x + 24 + margin);
  // Sink bases to the lowest corner so nothing floats on a slope.
  const base = (cx, cz, reach) => Math.min(
    ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => terrain.height(cx + i * reach, cz + j * reach)),
  ) - 0.3;
  const limit = PLAY_LIMIT + 20;
  const spin = () => rng.range(0, 6.28);
  const clearOfRoads = (x, z, margin) => outerRects.every((r) =>
    x < r.x0 - margin || x > r.x1 + margin || z < r.z0 - margin || z > r.z1 + margin);

  for (let i = 0; i < 1700; i++) {
    const x = rng.range(cityRect.x0 + 30, limit);
    const z = rng.range(-limit, limit);
    const inCity = x < cityRect.x1 + 3 && z > cityRect.z0 - 3 && z < cityRect.z1 + 3;
    if (inCity || !clearOfRoads(x, z, 4) || inYard(x, z, 0)) continue;
    const y = terrain.height(x, z);
    if (rng.chance(0.72)) {
      const [turn, size] = [spin(), rng.range(0.7, 1.9)];
      // Up on the ridge bushes would stand out against the haze.
      if (Math.max(Math.abs(z), x) < 440) add.prop('scrub', x, y - 0.05, z, turn, size);
    }
    else add.prop('rubble', x, y - 0.1, z, spin(), rng.range(0.6, 1.8));
  }

  const x0 = cityRect.x1 + 24;
  const x1 = outerRects[outerRects.length - 1].x0 - 24;
  const kinds = ['tanks', 'works', 'containers', 'stack', 'scrap'];
  let next = rng.int(0, kinds.length - 1);
  for (let z = cityRect.z0 + 42; z < cityRect.z1 - 36; z += rng.range(44, 60)) {
    const x = rng.range(x0, x1);
    if (!clearOfRoads(x, z, 22) || inYard(x, z, 21)) continue;
    SITES[kinds[next++ % kinds.length]](rng, x, z, base, add);
  }

  planHarbourRoad(seed, network, base, add);

  // Power line along the outer road.
  const poleX = outerRects[outerRects.length - 1].x1 + 16;
  for (let z = cityRect.z0 + 20; z < cityRect.z1; z += 62) {
    const y = terrain.height(poleX, z) - 0.3;
    add.box(poleX, y, z, 2.2, 19, 2.2, 0x6b7072, { topX: 0.5, topZ: 0.5 });
    for (const [height, width] of [[13, 7], [16.5, 5]]) add.box(poleX, y + height, z, width, 0.25, 0.3, 0x6b7072, { solid: false, bottom: true });
  }
}

const SITES = {
  tanks(rng, x, z, base, add) {
    for (const [dx, dz, r, h] of [[-8, 0, 7, 9], [8, 5, 5.5, 12]]) {
      const y = base(x + dx, z + dz, r);
      add.cylinder(x + dx, y, z + dz, r, h, r, rng.pick(RUST), { sides: 14, top: 0x5a5852 });
      add.box(x + dx + r + 0.1, y, z + dz, 0.12, h + 1, 0.7, 0x4d5052, { solid: false });
    }
    add.box(x + 1, base(x + 1, z + 3, 2) + 1.6, z + 3, 9, 0.5, 0.5, 0x6a6d6b, { solid: false, bottom: true });
    scatter(rng, x, z, 'barrel', 6, 15, base, add);
  },
  works(rng, x, z, base, add) {
    const y = base(x, z, 13);
    const brick = 0x8a5a4a;
    add.building({
      x, z, zone: 'sheds', face: 3, fronts: [0, 1, 2, 3], roof: 0x4b4c4b, trim: 0x47423e, cornice: false, fireEscape: false, tank: false, mast: 0, doors: true, clutter: null,
      tiers: [{ y, h: 7, sx: 28, sz: 20, ox: 0, oz: 0, taper: 1, wall: 'brick', tint: brick }],
    });
    for (let k = -1; k <= 1; k++) add.box(x + k * 9.3, y + 7.4, z, 9.2, 2.6, 20, 0x55585a, { topX: 0.3, shiftX: -4.3 });
    add.cylinder(x + 17, base(x + 17, z + 6, 2), z + 6, 1.7, 24, 1.1, brick, { sides: 9, top: 0x2f2c2a });
    scatter(rng, x, z, 'rubble', 7, 20, base, add);
  },
  containers(rng, x, z, base, add) {
    for (let i = 0; i < 6; i++) {
      const cx = x + ((i % 3) - 1) * 8;
      const cz = z + (i < 3 ? -4 : 4);
      const y = base(cx, cz, 3);
      const stack = rng.int(1, 3);
      for (let k = 0; k < stack; k++) add.box(cx, y + k * 2.6, cz, 6.1, 2.55, 2.44, rng.pick(CONTAINER_COLORS), { skin: 'container' });
    }
    scatter(rng, x, z, 'barrel', 5, 14, base, add);
  },
  stack(rng, x, z, base, add) {
    add.cylinder(x, base(x, z, 3), z, 2.6, 34, 1.5, 0x9a938a, { sides: 10, top: 0x2f2c2a });
    add.box(x + 9, base(x + 9, z, 5), z, 10, 5.4, 9, 0x7d7a74, { top: 0x4b4c4b });
    add.box(x + 3, base(x, z, 3) + 3, z, 5, 1, 1, 0x6a6d6b, { solid: false, bottom: true });
    scatter(rng, x, z, 'rubble', 6, 15, base, add);
  },
  scrap(rng, x, z, base, add) {
    for (let i = 0; i < 9; i++) {
      const cx = x + rng.range(-10, 10);
      const cz = z + rng.range(-10, 10);
      add.box(cx, base(cx, cz, 2), cz, rng.range(2.5, 4.4), rng.range(1, 2.6), rng.range(1.6, 2.4), rng.pick(RUST), { topX: rng.range(1.4, 2.4) });
    }
    scatter(rng, x, z, 'barrel', 8, 15, base, add);
    scatter(rng, x, z, 'rubble', 6, 16, base, add);
  },
};

function scatter(rng, x, z, type, count, reach, base, add) {
  for (let i = 0; i < count; i++) {
    const px = x + rng.range(-reach, reach);
    const pz = z + rng.range(-reach, reach);
    add.prop(type, px, base(px, pz, 0.3) + 0.25, pz, rng.range(0, 6.28), type === 'rubble' ? rng.range(0.6, 1.6) : 1);
  }
}
