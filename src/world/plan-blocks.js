import { PAVEMENT_HEIGHT } from '../config.js';
import * as exact from '../core/exact-math.js';
import { partOf } from './footprint.js';
import { dressAlley, dressCarPark, dressPark, dressSquare } from './plan-places.js';
import { areaOf, boundsOf, centreOf, distanceToEdge, fittedBox, insetPolygon, insidePolygon } from './polygon.js';

export const DOWNTOWN = { x: -110, z: 20, radius: 260 };
const FLOOR = 3.5;

const BRICK = [0xba7b65, 0xa86a58, 0xba937c, 0x9e7566, 0xc6b098, 0x94685c, 0xb5a596];
const CONCRETE = [0xd3ccbe, 0xc2bbae, 0xdcd5c6, 0xb6b0a4, 0xcdc1ad];
const GLAZED = [0xd8d3c8, 0xc4bfb4, 0xd1cabd, 0xb9b3a9]; // offices with wide windows between piers
const SHOP = [0xb3ada1, 0xad9d8d, 0xa9a598, 0xa88f82, 0xbab3a6];
const ROOF = [0x55544f, 0x605d57, 0x4b4c4b, 0x68625a];
const TRIM = [0x5a4a40, 0x6e6a62, 0x47423e, 0x7d766a];

const [NONE, STREET, LANE] = [0, 1, 2]; // what runs along the side of a plot
const TIP = 0.95; // radians: a corner sharper than this is cut off, which gives the narrow front of a wedge plot
const LEAST = { side: 4.5, area: 75 }; // a plot smaller than this stays open

/** Places without houses, one of each in a city. most: how far from the middle of downtown, 0 to 1. */
const PLACES = [
  { use: 'square', least: 0.3, most: 0.8 }, { use: 'park', least: 0.25, most: 0.95 }, { use: 'carPark', least: 0.6, most: 1.3 },
];
const PLACE_APART = 90; // metres
const WHOLE_BLOCK = 1300; // square metres: a smaller block is all park, square or car park
const PLACE_LONG = [28, 35]; // metres of a larger block it takes
const WALK = 2.6; // metres of pavement between such a place and the houses beside it
const ALLEY = { width: 5.2, chance: 0.6, shop: 0.4 };

/** Decide which blocks hold the park, the square and the car park. */
export function choosePlaces(rng, blocks, landmark) {
  const taken = [];
  for (const { use, least, most } of PLACES) {
    let best = null;
    for (const block of blocks) {
      if (block.kind !== 'block' || block === landmark || block.use) continue;
      const { x, z } = centreOf(block.points);
      const away = exact.hypot(x - DOWNTOWN.x, z - DOWNTOWN.z) / DOWNTOWN.radius;
      const near = Math.min(PLACE_APART, ...taken.map((p) => exact.hypot(p.x - x, p.z - z)));
      const score = rng.next() - (PLACE_APART - near) / 20 - Math.max(0, least - away, away - most) * 8 - Math.max(0, 900 - areaOf(block.inner)) / 300;
      if (!best || score > best.score) best = { block, score, x, z };
    }
    best.block.use = use;
    taken.push(best);
  }
}

/** One storey block: part of the building's four corners, from u0 to u1 and v0 to v1. */
const tier = (y, h, quad, wall, tint, [u0, u1, v0, v1] = [0, 1, 0, 1]) => {
  const corners = u0 === 0 && u1 === 1 && v0 === 0 && v1 === 1 ? quad : partOf(quad, u0, u1, v0, v1);
  const span = (a, b) => exact.hypot(b.x - a.x, b.z - a.z);
  return {
    y, h, wall, tint, quad: corners,
    sx: (span(corners[0], corners[1]) + span(corners[3], corners[2])) / 2,
    sz: (span(corners[1], corners[2]) + span(corners[0], corners[3])) / 2,
  };
};

/** Fill one block with plots: towers downtown, brick walk-ups around, sheds to the east. */
export function planBlock(rng, block, landmark, add) {
  const y = PAVEMENT_HEIGHT;
  const middle = centreOf(block.points);
  const spin = () => rng.range(0, 6.28);
  /** Random places in a shape, never closer than `margin` to its edge. */
  const spread = (points, count, margin, place) => {
    const box = boundsOf(points);
    for (let i = 0; i < count; i++) {
      const [x, z] = [rng.range(box.x0, box.x1), rng.range(box.z0, box.z1)];
      if (insidePolygon(points, x, z) && distanceToEdge(points, x, z) > margin) place(x, z, i);
    }
  };
  const tree = (x, z) => add.prop(rng.chance(0.6) ? 'tree' : 'treeRust', x, y, z, spin(), rng.range(0.9, 1.4));

  if (block.kind === 'island') {
    for (let i = 0; i < 3; i++) add.prop(i ? 'tree' : 'treeRust', middle.x + exact.cos(i * 2.1) * 3.4, y, middle.z + exact.sin(i * 2.1) * 3.4, spin(), rng.range(0.8, 1.1));
    return;
  }
  if (block.kind !== 'block') {
    if (block.inner) spread(block.inner, Math.round(block.area / (block.kind === 'verge' ? 150 : 240)), 1.5, tree);
    return;
  }

  const centrality = Math.max(0, 1 - exact.hypot(middle.x - DOWNTOWN.x, middle.z - DOWNTOWN.z) / DOWNTOWN.radius);
  const zone = centrality > 0.5 ? 'downtown' : centrality > 0.2 ? 'midtown' : middle.x > 195 ? 'sheds' : 'walkups';
  const target = { downtown: 31, midtown: 22, walkups: 16, sheds: 32 }[zone];
  const lots = [];
  const boxOf = (shape) => (shape.points.length > 2 && areaOf(shape.points) > 4 ? fittedBox(shape.points) : null);
  const split = (shape) => {
    const box = boxOf(shape);
    if (!box) return;
    if (box.length < target * 1.6) {
      lots.push(shape);
      return;
    }
    const at = box.from + box.length * rng.range(0.42, 0.58);
    const [px, pz] = [box.dirX * at, box.dirZ * at];
    split(cutShape(shape, px, pz, box.dirZ, -box.dirX, NONE));
    split(cutShape(shape, px, pz, -box.dirZ, box.dirX, NONE));
  };
  let whole = { points: block.inner, sides: block.innerSides.map(({ type }) => (type !== 'cut' ? STREET : NONE)) };
  let alley = null;
  /** Cut a shape across its long side, and leave `width` metres open between the parts. */
  const part = (shape, box, share, width, mark) => {
    const at = box.from + box.length * share - (middle.x * box.dirX + middle.z * box.dirZ);
    const [px, pz] = [middle.x + box.dirX * at, middle.z + box.dirZ * at];
    const [ox, oz] = [(box.dirX * width) / 2, (box.dirZ * width) / 2];
    return [cutShape(shape, px + ox, pz + oz, box.dirZ, -box.dirX, mark), cutShape(shape, px - ox, pz - oz, -box.dirZ, box.dirX, mark), { x: px, z: pz, dirX: box.dirZ, dirZ: -box.dirX }];
  };
  if (block.use) {
    let place = whole;
    if (areaOf(block.inner) > WHOLE_BLOCK) [place, whole] = part(whole, boxOf(whole), 1 - Math.min(0.5, rng.range(...PLACE_LONG) / boxOf(whole).length), WALK, STREET);
    else whole = null;
    block.place = { use: block.use, points: place.points };
    ({ park: dressPark, square: dressSquare, carPark: dressCarPark })[block.use](rng, place.points, add);
    if (!whole) return;
    split(whole);
  } else {
    const box = boxOf(whole);
    if (zone !== 'sheds' && box.length > target * 2.2 && rng.chance(ALLEY.chance)) {
      const [one, other, line] = part(whole, box, rng.range(0.4, 0.6), ALLEY.width, LANE);
      alley = line;
      split(one);
      split(other);
    } else split(whole);
  }

  const plots = [];
  for (const lot of lots) {
    const gap = zone === 'downtown' ? rng.range(0.8, 1.8) : zone === 'sheds' ? rng.range(1, 3) : rng.range(0.05, 0.5);
    const plot = plotOf(lot, block.inner, gap);
    if (plot) plots.push(plot);
    else spread(lot.points, 3, 0.6, (x, z) => add.prop('bin', x, y, z, spin()));
  }
  const built = [];
  const largest = landmark && plots.reduce((a, b) => (b.area > a.area ? b : a));
  for (const plot of plots) {
    const { quad, fronts, lanes } = plot;
    const { x, z } = centreOf(quad);
    if (!fronts.length && rng.chance(0.55)) {
      const kinds = zone === 'sheds' ? ['pallet', 'crate', 'cableDrum', 'barrel'] : ['bin', 'bin', 'crate', 'pallet'];
      for (let i = 0; i < 4; i++) add.prop(rng.pick(kinds), x + (i % 2 ? 2.2 : -2.2) + rng.range(-1, 1), y, z + (i < 2 ? 2.2 : -2.2) + rng.range(-1, 1), spin());
      continue; // back yard
    }
    // Fire escapes like to hang over a lane, and now and then a small shop opens to it.
    const face = lanes.length && rng.chance(0.6) ? rng.pick(lanes) : fronts.length ? rng.pick(fronts) : null;
    if (lanes.length && rng.chance(ALLEY.shop)) fronts.push(lanes[0]);
    const building = planBuilding(rng, { x, z, quad, fronts, lanes, zone, centrality, landmark: plot === largest, face: plot === largest ? fronts[0] ?? null : face });
    built.push(building);
    add.building(building);
  }
  if (alley) {
    block.alley = alley;
    dressAlley(rng, alley, block.inner, built, add);
  }
}

/** The part of a shape on the right hand side of a line. `sides` tells what runs along each side; `mark` is for the new one. */
function cutShape({ points, sides }, px, pz, dirX, dirZ, mark) {
  const out = { points: [], sides: [] };
  const depth = (p) => (p.z - pz) * dirX - (p.x - px) * dirZ;
  const put = (p, street) => {
    out.points.push(p);
    out.sides.push(street);
  };
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]];
    const [da, db] = [depth(a), depth(b)];
    if (da >= 0) put(a, sides[i]);
    if (da >= 0 === db >= 0) continue;
    const t = da / (da - db);
    put({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, db >= 0 ? sides[i] : mark);
  }
  return out;
}

/**
 * Four corners that fill a plot as well as they can, `gap` in from its edge.
 * @returns {{ quad: { x: number, z: number }[], fronts: number[], lanes: number[], area: number } | null} the walls along a street and along an alley
 */
function plotOf({ points, sides }, inner, gap) {
  const span = (a, b) => exact.hypot(b.x - a.x, b.z - a.z);
  let list = points.map((p, i) => {
    const length = span(p, points[(i + 1) % points.length]);
    return { p, street: sides[i] === STREET ? length : 0, lane: sides[i] === LANE ? length : 0, length };
  }).filter((s) => s.length > 0.02);
  const at = (i) => list[(i + list.length) % list.length];
  const cross = (i) => {
    const [a, b, c] = [at(i - 1).p, at(i).p, at(i + 1).p];
    return (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
  };
  const angle = (i) => {
    const [a, b, c] = [at(i - 1).p, at(i).p, at(i + 1).p];
    return exact.acos(Math.max(-1, Math.min(1, ((a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z)) / (span(a, b) * span(b, c)))));
  };
  const drop = () => {
    let least = 0;
    for (let i = 1; i < list.length; i++) if (Math.abs(cross(i)) < Math.abs(cross(least))) least = i;
    const before = at(least - 1);
    before.street += at(least).street;
    before.lane += at(least).lane;
    before.length += at(least).length;
    list.splice(least, 1);
  };
  while (list.length > 4) drop();
  if (list.length === 4 && [0, 1, 2, 3].some((i) => cross(i) <= 0)) list.splice([0, 1, 2, 3].reduce((a, b) => (cross(b) < cross(a) ? b : a)), 1);
  if (list.length === 3) {
    // Cut the sharpest corner: a wedge with a narrow front.
    const tip = [0, 1, 2].reduce((a, b) => (angle(b) < angle(a) ? b : a));
    const [a, b, c] = [at(tip - 1), at(tip), at(tip + 1)];
    if (angle(tip) > TIP * 1.4) return null;
    const back = Math.min(8, span(a.p, b.p) * 0.4, span(b.p, c.p) * 0.4) + LEAST.side / 2;
    const [s, e] = [back / span(a.p, b.p), back / span(b.p, c.p)];
    const street = a.street > a.length * 0.4 && b.street > b.length * 0.4;
    list = [
      { ...a },
      { p: { x: b.p.x + (a.p.x - b.p.x) * s, z: b.p.z + (a.p.z - b.p.z) * s }, street: street ? 1 : 0, lane: 0, length: 1 },
      { ...b, p: { x: b.p.x + (c.p.x - b.p.x) * e, z: b.p.z + (c.p.z - b.p.z) * e } },
      { ...c },
    ];
  }
  if (list.length !== 4) return null;
  // The longest side comes first, so towers stand along it.
  const first = [0, 1, 2, 3].reduce((a, b) => (span(at(b).p, at(b + 1).p) > span(at(a).p, at(a + 1).p) ? b : a));
  list = [0, 1, 2, 3].map((k) => at(first + k));
  const corners = list.map(({ p }) => p);
  const insets = [gap, gap, gap, gap];
  let quad = null;
  for (let round = 0; round < 14; round++) {
    quad = insetPolygon(corners, insets);
    let moved = false;
    for (let k = 0; k < 4; k++) {
      const [a, b] = [quad[k], quad[(k + 1) % 4]];
      // A street that bends into the plot pushes the wall back.
      if (![0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].some((t) => !inOrNear(inner, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t))) continue;
      insets[k] += 0.4;
      moved = true;
    }
    if (!moved) break;
    if (round === 13) return null;
  }
  const area = areaOf(quad);
  if (area < LEAST.area || quad.some((p, i) => span(p, quad[(i + 1) % 4]) < LEAST.side)) return null;
  if (quad.some((p, i) => {
    const [a, c] = [quad[(i + 3) % 4], quad[(i + 1) % 4]];
    return (p.x - a.x) * (c.z - p.z) - (p.z - a.z) * (c.x - p.x) <= 0;
  })) return null;
  const WALL_OF_SIDE = [0, 2, 1, 3];
  const fronts = list.flatMap(({ street, length }, k) => (street > length * 0.4 ? [WALL_OF_SIDE[k]] : [])).sort((a, b) => a - b);
  const lanes = list.flatMap(({ lane, length }, k) => (lane > length * 0.4 ? [WALL_OF_SIDE[k]] : []));
  return { quad, fronts, lanes, area };
}

const inOrNear = (shape, x, z) => insidePolygon(shape, x, z) || distanceToEdge(shape, x, z) < 0.3;

function planBuilding(rng, { x, z, quad, zone, centrality, landmark, face, fronts, lanes }) {
  const y = PAVEMENT_HEIGHT;
  const base = {
    x, z, zone, face, fronts, lanes, roof: rng.pick(ROOF), trim: rng.pick(TRIM), tiers: [],
    cornice: false, fireEscape: false, tank: false, mast: 0, doors: false,
    clutter: [rng.range(-0.3, 0.3), rng.range(-0.3, 0.3), rng.range(1.6, 3.4)],
  };

  if (landmark) {
    // Two concrete slabs of unequal height, slipped past each other, with an offset mast.
    const glass = GLAZED[1];
    return {
      ...base, mast: 24,
      tiers: [
        tier(y, 10.5, quad, 'concrete', CONCRETE[3]),
        tier(y + 10.5, 91, quad, 'concrete', CONCRETE[1], [0.09, 0.51, 0.07, 0.77]),
        tier(y + 10.5, 119, quad, 'glazed', glass, [0.5, 0.9, 0.27, 0.89]),
      ],
    };
  }

  const floors = (min, max) => rng.int(min, max) * FLOOR;
  const useGlass = rng.chance(0.35);
  const officeWall = useGlass ? 'glazed' : 'concrete';
  const officeTint = rng.pick(useGlass ? GLAZED : CONCRETE);

  if (zone === 'downtown') {
    const h = Math.round((26 + centrality * rng.range(24, 78)) / FLOOR) * FLOOR;
    const podium = tier(y, 7, quad, 'glazed', rng.pick(SHOP));
    const style = rng.int(0, 2);
    if (style === 0) return { ...base, tank: rng.chance(0.3), tiers: [podium, tier(y + 7, h, quad, officeWall, officeTint, [0.04, 0.96, 0.04, 0.96])] };
    if (style === 1) {
      const low = Math.round((h * 0.6) / FLOOR) * FLOOR;
      return {
        ...base, tank: rng.chance(0.75), tiers: [
          podium,
          tier(y + 7, low, quad, 'brick', rng.pick(BRICK), [0.025, 0.975, 0.025, 0.975]),
          tier(y + 7 + low, h - low, quad, 'brick', rng.pick(BRICK), [0.17, 0.83, 0.17, 0.83]),
        ], cornice: true,
      };
    }
    return {
      ...base, mast: rng.chance(0.35) ? 9 : 0, tiers: [
        podium,
        tier(y + 7, h, quad, officeWall, officeTint, [0.04, 0.64, 0.05, 0.95]),
        tier(y + 7, Math.round((h * 0.7) / FLOOR) * FLOOR, quad, 'concrete', rng.pick(CONCRETE), [0.64, 0.97, 0.1, 0.9]),
      ],
    };
  }

  if (zone === 'sheds') {
    const brick = rng.chance(0.6);
    return {
      ...base, doors: true, cornice: brick, tank: rng.chance(0.25),
      tiers: [tier(y, floors(2, 4), quad, brick ? 'brick' : 'concrete', rng.pick(brick ? BRICK : CONCRETE))],
    };
  }

  const shop = tier(y, FLOOR, quad, 'glazed', rng.pick(SHOP));
  if (zone === 'midtown' && rng.chance(0.45)) {
    return { ...base, tank: rng.chance(0.5), tiers: [shop, tier(y + FLOOR, floors(4, 9), quad, officeWall, officeTint)] };
  }
  const h = zone === 'midtown' ? floors(4, 7) : floors(2, 5);
  const hasShop = rng.chance(0.55);
  const wall = tier(hasShop ? y + FLOOR : y, hasShop ? h : h + FLOOR, quad, 'brick', rng.pick(BRICK));
  return {
    ...base, cornice: true, fireEscape: face !== null && rng.chance(0.8), tank: h > 7 && rng.chance(0.5),
    tiers: hasShop ? [shop, wall] : [wall],
  };
}
