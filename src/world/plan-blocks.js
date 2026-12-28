import { PAVEMENT_HEIGHT } from '../config.js';

export const DOWNTOWN = { x: -110, z: 20, radius: 260 };
const PAVEMENT_WIDTH = 4;
const FLOOR = 3.5;

const BRICK = [0xa87363, 0x966558, 0xa98873, 0x8d6c62, 0xb5a28d, 0x80605a, 0xa3958a];
const CONCRETE = [0xb4b2ab, 0xa19f98, 0xc0bbb0, 0x929490, 0xaea594];
const GLAZED = [0xb8c4c8, 0x9aa8ad, 0xaab0ae, 0x8b9aa2];
const SHOP = [0x8d9896, 0x9a8b7e, 0x89918c, 0x9a837b, 0x939698];
const ROOF = [0x55544f, 0x605d57, 0x4b4c4b, 0x68625a];
const TRIM = [0x5a4a40, 0x6e6a62, 0x47423e, 0x7d766a];

const tier = (y, h, sx, sz, wall, tint, extra = {}) => ({ y, h, sx, sz, ox: 0, oz: 0, taper: 1, wall, tint, ...extra });

/** Fill one block with lots: towers downtown, brick walk-ups around, sheds to the east. */
export function planBlock(rng, block, add) {
  const cx = (block.x0 + block.x1) / 2;
  const cz = (block.z0 + block.z1) / 2;
  const centrality = Math.max(0, 1 - Math.hypot(cx - DOWNTOWN.x, cz - DOWNTOWN.z) / DOWNTOWN.radius);
  const isCore = Math.abs(cx - DOWNTOWN.x) < 50 && Math.abs(cz - DOWNTOWN.z) < 60;
  const inner = {
    x0: block.x0 + PAVEMENT_WIDTH, x1: block.x1 - PAVEMENT_WIDTH,
    z0: block.z0 + PAVEMENT_WIDTH, z1: block.z1 - PAVEMENT_WIDTH,
  };
  const spin = () => rng.range(0, 6.28);

  if (!isCore && rng.chance(0.08)) {
    block.park = true;
    for (let i = 0; i < 18; i++) {
      add.prop(rng.chance(0.6) ? 'tree' : 'treeRust', rng.range(inner.x0, inner.x1), PAVEMENT_HEIGHT, rng.range(inner.z0, inner.z1), spin(), rng.range(0.9, 1.4));
    }
    for (let i = 0; i < 6; i++) add.prop('bench', rng.range(inner.x0, inner.x1), PAVEMENT_HEIGHT, i % 2 ? inner.z0 : inner.z1, i % 2 ? 0 : Math.PI);
    return;
  }

  const zone = centrality > 0.5 ? 'downtown' : centrality > 0.2 ? 'midtown' : cx > 195 ? 'sheds' : 'walkups';
  const target = { downtown: 31, midtown: 22, walkups: 16, sheds: 32 }[zone];
  const lots = [];
  const split = (lot) => {
    const w = lot.x1 - lot.x0;
    const d = lot.z1 - lot.z0;
    if (Math.max(w, d) < target * 1.6) return lots.push(lot);
    const t = rng.range(0.42, 0.58);
    if (w > d) {
      const m = lot.x0 + w * t;
      split({ ...lot, x1: m });
      return split({ ...lot, x0: m });
    }
    const m = lot.z0 + d * t;
    split({ ...lot, z1: m });
    return split({ ...lot, z0: m });
  };
  split(inner);

  lots.forEach((lot, index) => {
    // Which side of the lot faces a street: 0 north, 1 south, 2 east, 3 west.
    const faces = [];
    if (lot.z0 === inner.z0) faces.push(0);
    if (lot.z1 === inner.z1) faces.push(1);
    if (lot.x1 === inner.x1) faces.push(2);
    if (lot.x0 === inner.x0) faces.push(3);
    const x = (lot.x0 + lot.x1) / 2;
    const z = (lot.z0 + lot.z1) / 2;
    if (!faces.length && rng.chance(0.55)) {
      for (let i = 0; i < 3; i++) add.prop('bin', x + rng.range(-5, 5), PAVEMENT_HEIGHT, z + rng.range(-5, 5), spin());
      return; // back yard
    }
    const gap = zone === 'downtown' ? rng.range(0.8, 1.8) : zone === 'sheds' ? rng.range(1, 3) : rng.range(0.05, 0.5);
    add.building(planBuilding(rng, {
      x, z, fronts: faces, w: lot.x1 - lot.x0 - gap * 2, d: lot.z1 - lot.z0 - gap * 2,
      zone, centrality, landmark: isCore && index === 0, face: faces.length ? rng.pick(faces) : null,
    }));
  });
}

function planBuilding(rng, { x, z, w, d, zone, centrality, landmark, face, fronts }) {
  const y = PAVEMENT_HEIGHT;
  const base = {
    x, z, zone, face, fronts, roof: rng.pick(ROOF), trim: rng.pick(TRIM), tiers: [],
    cornice: false, fireEscape: false, tank: false, mast: 0, doors: false,
    clutter: [rng.range(-0.3, 0.3), rng.range(-0.3, 0.3), rng.range(1.6, 3.4)],
  };

  if (landmark) {
    // Two concrete slabs of unequal height, slipped past each other, with an offset mast.
    const glass = GLAZED[1];
    return {
      ...base, mast: 24,
      tiers: [
        tier(y, 10.5, w, d, 'concrete', CONCRETE[3]),
        tier(y + 10.5, 91, w * 0.42, d * 0.7, 'concrete', CONCRETE[1], { ox: -w * 0.2, oz: -d * 0.08 }),
        tier(y + 10.5, 119, w * 0.4, d * 0.62, 'glazed', glass, { ox: w * 0.2, oz: d * 0.08 }),
      ],
    };
  }

  const floors = (min, max) => rng.int(min, max) * FLOOR;
  const useGlass = rng.chance(0.35);
  const officeWall = useGlass ? 'glazed' : 'concrete';
  const officeTint = rng.pick(useGlass ? GLAZED : CONCRETE);

  if (zone === 'downtown') {
    const h = Math.round((26 + centrality * rng.range(24, 78)) / FLOOR) * FLOOR;
    const podium = tier(y, 7, w, d, 'glazed', rng.pick(SHOP));
    const style = rng.int(0, 2);
    if (style === 0) return { ...base, tank: rng.chance(0.3), tiers: [podium, tier(y + 7, h, w * 0.92, d * 0.92, officeWall, officeTint)] };
    if (style === 1) {
      const low = Math.round((h * 0.6) / FLOOR) * FLOOR;
      return {
        ...base, tank: rng.chance(0.75), tiers: [
          podium,
          tier(y + 7, low, w * 0.95, d * 0.95, 'brick', rng.pick(BRICK)),
          tier(y + 7 + low, h - low, w * 0.66, d * 0.66, 'brick', rng.pick(BRICK)),
        ], cornice: true,
      };
    }
    return {
      ...base, mast: rng.chance(0.35) ? 9 : 0, tiers: [
        podium,
        tier(y + 7, h, w * 0.6, d * 0.9, officeWall, officeTint, { ox: -w * 0.16 }),
        tier(y + 7, Math.round((h * 0.7) / FLOOR) * FLOOR, w * 0.34, d * 0.8, 'concrete', rng.pick(CONCRETE), { ox: w * 0.3 }),
      ],
    };
  }

  if (zone === 'sheds') {
    const brick = rng.chance(0.6);
    return {
      ...base, doors: true, cornice: brick, tank: rng.chance(0.25),
      tiers: [tier(y, floors(2, 4), w, d, brick ? 'brick' : 'concrete', rng.pick(brick ? BRICK : CONCRETE))],
    };
  }

  const shop = tier(y, FLOOR, w, d, 'glazed', rng.pick(SHOP));
  if (zone === 'midtown' && rng.chance(0.45)) {
    return { ...base, tank: rng.chance(0.5), tiers: [shop, tier(y + FLOOR, floors(4, 9), w, d, officeWall, officeTint)] };
  }
  const h = zone === 'midtown' ? floors(4, 7) : floors(2, 5);
  const hasShop = rng.chance(0.55);
  const wall = tier(hasShop ? y + FLOOR : y, hasShop ? h : h + FLOOR, w, d, 'brick', rng.pick(BRICK));
  return {
    ...base, cornice: true, fireEscape: face !== null && rng.chance(0.8), tank: h > 7 && rng.chance(0.5),
    tiers: hasShop ? [shop, wall] : [wall],
  };
}
