import { PAVEMENT_HEIGHT } from '../config.js';
import * as exact from '../core/exact-math.js';
import { TARMAC_HEIGHT } from './block-shapes.js';
import { planClockTower } from './clock-tower.js';
import { cornersOf } from './footprint.js';
import { yawAlong, yawFacing } from './plan-streets.js';
import { boundsOf, distanceToEdge, fittedBox, insidePolygon } from './polygon.js';
import { OPEN_SHOPS, shopSigns } from './shop-fronts.js';

/** What stands in the park, the square, the car park and the alleys, and outside the shops. */
const y = PAVEMENT_HEIGHT;
const WHITE = 0xaeada6;
const WASHING = { wide: 5.6, from: 5.5, to: 8.5 }; // metres: as modelled, and how high a line hangs
const MOST_PARKED = 6;
const SEATED = new Set(['bakery', 'diner', 'bar']);

/** A shape in its own terms: along its long side and across it, both from its middle. */
function frameOf(points) {
  const { dirX, dirZ, from, length, width } = fittedBox(points);
  let least = Infinity;
  for (const p of points) least = Math.min(least, p.z * dirX - p.x * dirZ);
  const [u, v] = [from + length / 2, least + width / 2];
  return {
    length, width, dirX, dirZ,
    at: (along, across) => ({ x: dirX * (u + along) - dirZ * (v + across), z: dirZ * (u + along) + dirX * (v + across) }),
  };
}

const roomIn = (points) => ({ x, z }, margin) => insidePolygon(points, x, z) && distanceToEdge(points, x, z) > margin;

export function dressPark(rng, points, add) {
  const fits = roomIn(points);
  const box = boundsOf(points);
  for (let i = 0; i < 16; i++) {
    const spot = { x: rng.range(box.x0, box.x1), z: rng.range(box.z0, box.z1) };
    if (fits(spot, 2.4)) add.prop(rng.chance(0.6) ? 'tree' : 'treeRust', spot.x, y, spot.z, rng.range(0, 6.28), rng.range(0.9, 1.4));
  }
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const span = exact.hypot(q.x - p.x, q.z - p.z);
    if (span < 12) return;
    const [dirX, dirZ] = [(q.x - p.x) / span, (q.z - p.z) / span];
    for (const share of span > 30 ? [0.3, 0.7] : [0.5]) {
      // Just inside the grass, its back to it.
      add.prop('bench', p.x + dirX * span * share - dirZ * 0.5, y, p.z + dirZ * span * share + dirX * 0.5, yawFacing(dirZ, -dirX));
    }
  });
}

const TOWER = { room: 2.7, apart: 4.4 }; // metres: from its middle to the edge of the square, and to the stalls

/** Two rows of stalls with an aisle a car can drive through, and seats and plants around them. The clock tower takes the place of a stall or two. */
export function dressSquare(rng, points, add) {
  const fits = roomIn(points);
  const { length, width, dirX, dirZ, at } = frameOf(points);
  let tower = null;
  const put = (type, along, across, yaw, margin = 1, scale = 1) => {
    const spot = at(along, across);
    const free = !tower || exact.hypot(spot.x - tower.x, spot.z - tower.z) > (margin > 2 ? TOWER.apart : TOWER.room + 0.4);
    if (free && fits(spot, margin)) add.prop(type, spot.x, y, spot.z, yaw, scale);
    return spot;
  };
  const aisle = Math.min(4.6, width * 0.2);
  // At one end, beside the aisle; in a narrow square it may stand anywhere there is room.
  for (const across of [aisle + 1.4, -aisle - 1.4, aisle, -aisle, 0]) {
    for (let along = length / 2 - 3; along > -length / 2 && !tower; along -= 0.5) if (fits(at(along, across), TOWER.room)) tower = at(along, across);
  }
  if (tower) {
    tower.angle = exact.atan2(dirZ, dirX);
    planClockTower(tower, y, add);
    add.clockTower({ ...tower, y });
  }
  for (const side of [-1, 1]) {
    const inward = yawFacing(dirZ * side, -dirX * side);
    for (let along = -length / 2 + 4.5; along < length / 2 - 3; along += 3.7) {
      if (rng.chance(0.22)) continue;
      const across = side * (aisle + rng.range(-0.15, 0.15));
      const stand = at(along, across);
      if (!fits(stand, 2.6) || (tower && exact.hypot(stand.x - tower.x, stand.z - tower.z) < TOWER.apart)) continue;
      put('stall', along, across, inward + rng.range(-0.04, 0.04), 2.6);
      const behind = side * (aisle + 1.65);
      if (rng.chance(0.6)) put('crate', along + rng.range(-0.9, -0.3), behind, rng.range(0, 6.28));
      if (rng.chance(0.4)) put('crate', along + rng.range(0.4, 1), behind + side * rng.range(0, 0.3), rng.range(0, 6.28));
    }
    if (width / 2 < aisle + 5) continue;
    for (let along = -length / 2 + 5; along < length / 2 - 4; along += 9) {
      const across = side * (width / 2 - 1.8);
      put('planter', along, across, inward);
      put('bench', along + 3, across, inward);
      if (rng.chance(0.5)) put('tree', along + 6, across, rng.range(0, 6.28), 1, rng.range(0.8, 1.1));
      else if (rng.chance(0.5)) put('bin', along + 5, across, 0);
    }
  }
}

/** Bays along both long sides, some with a car, drawn on tarmac. */
export function dressCarPark(rng, points, add) {
  const fits = roomIn(points);
  const { length, width, dirX, dirZ, at } = frameOf(points);
  const [BAY, DEEP] = [2.7, 5];
  const single = width < 19;
  let parked = 0;
  for (const side of single ? [-1] : [-1, 1]) {
    const across = side * (width / 2 - DEEP / 2 - 1);
    for (let along = -length / 2 + 1.5; along < length / 2; along += BAY) {
      const ends = [at(along, across - DEEP / 2), at(along, across + DEEP / 2)];
      if (!ends.every((p) => fits(p, 0.3))) continue;
      const line = at(along, across);
      add.marking({ x: line.x, z: line.z, sx: DEEP, sz: 0.12, yaw: yawAlong(-dirZ, dirX), hex: WHITE, y: TARMAC_HEIGHT + 0.012 });
      const bay = [-1, 1].map((k) => at(along + BAY / 2, across + (k * DEEP) / 2));
      if (parked < MOST_PARKED && rng.chance(0.38) && bay.every((p) => fits(p, 0.3))) {
        const spot = at(along + BAY / 2, across);
        const way = rng.chance(0.7) ? side : -side;
        add.parked({ x: spot.x, y, z: spot.z, dirX: -dirZ * way, dirZ: dirX * way });
        parked += 1;
      }
    }
  }
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const spot = at(u * (length / 2 - 1.6), v * 1.6);
    if (fits(spot, 0.8)) add.prop('planter', spot.x, y, spot.z, yawAlong(dirX, dirZ));
  }
}

/**
 * A way through a block, wide enough for a car: what stands in it keeps to the walls.
 * @param {{ x: number, z: number, dirX: number, dirZ: number }} line its middle
 * @param {object[]} buildings those of the block
 */
export function dressAlley(rng, { x, z, dirX, dirZ }, inner, buildings, add) {
  const at = (along, across) => ({ x: x + dirX * along - dirZ * across, z: z + dirZ * along + dirX * across });
  const housed = (spot) => buildings.find((b) => insidePolygon(cornersOf(b, b.tiers[0]), spot.x, spot.z));
  const open = roomIn(inner);
  const steps = [];
  for (let s = -60; s <= 60; s += 1) if (open(at(s, 0), 0.5)) steps.push(s);
  if (steps.length < 8) return;
  const [from, to] = [steps[0], steps[steps.length - 1]];

  let side = rng.pick([-1, 1]);
  for (let s = from + 2.5; s < to - 2; s += rng.range(1.7, 3.4)) {
    if (rng.chance(0.3)) side = -side;
    const type = rng.pick(['bin', 'bin', 'bag', 'bag', 'crate', 'pallet', 'cableDrum', 'barrel']);
    const spot = at(s, side * (type === 'pallet' ? 1.95 : 2.05));
    if (!open(spot, 0.7)) continue;
    add.prop(type, spot.x, y, spot.z, type === 'crate' || type === 'pallet' ? yawAlong(dirX, dirZ) + rng.range(-0.15, 0.15) : rng.range(0, 6.28));
    if (type === 'bag' && rng.chance(0.6)) {
      const more = at(s + 0.6, side * 2.1);
      if (open(more, 0.7)) add.prop('bag', more.x, y, more.z, rng.range(0, 6.28), 0.85);
    }
  }
  for (let i = 0; i < 6; i++) {
    const spot = at(rng.range(from, to), rng.range(-2, 2));
    const size = rng.range(0.4, 1.4);
    add.decal(rng.pick(['oil', 'litter', 'leaves', 'paper']), spot.x, y + 0.012, spot.z, size, size, { yaw: rng.range(0, 6) });
  }
  for (let s = from + 5; s < to - 4; s += rng.range(5, 10)) {
    // From wall to wall, where both are high enough.
    const walls = [-1, 1].map((way) => {
      for (let across = 2; across < 3.6; across += 0.1) {
        const house = housed(at(s, way * across));
        if (house) return { across: way * across, top: house.tiers[house.tiers.length - 1].y + house.tiers[house.tiers.length - 1].h };
      }
      return null;
    });
    if (!walls[0] || !walls[1]) continue;
    const height = rng.range(WASHING.from, WASHING.to);
    if (Math.min(walls[0].top, walls[1].top) < height + 2 || !rng.chance(0.75)) continue;
    const spot = at(s, (walls[0].across + walls[1].across) / 2);
    add.prop('washing', spot.x, y + height, spot.z, yawAlong(-dirZ, dirX), (walls[1].across - walls[0].across) / WASHING.wide);
  }
}

/** Tables outside cafés and boards outside shops, on what the pavement leaves free. */
export function dressShops(rng, plan, add) {
  const { player, cars } = plan.spawn;
  const busy = [];
  for (const chunk of plan.chunks.values()) for (const p of chunk.props) if (p.y < 1) busy.push(p);
  const isFree = (x, z, room) => exact.hypot(player.x - x, player.z - z) > 4 && cars.every((c) => exact.hypot(c.x - x, c.z - z) > 3)
    && !busy.some((p) => Math.abs(p.x - x) < 4 && exact.hypot(p.x - x, p.z - z) < room + (p.type === 'busStop' ? 2 : 0.4));
  const put = (type, x, z, yaw, room) => {
    if (!isFree(x, z, room)) return;
    add.prop(type, x, y, z, yaw);
    busy.push({ type, x, z });
  };
  for (const chunk of plan.chunks.values()) {
    for (const b of chunk.buildings) {
      if (b.zone === 'sheds') continue;
      for (const { unit, x, z, outX, outZ, side } of shopSigns(b)) {
        if (!OPEN_SHOPS.has(unit)) continue;
        const roll = rng.next();
        const turn = rng.range(-0.2, 0.2);
        const lane = b.lanes?.includes(side); // an alley has to stay open
        const place = (along, out) => [x - outZ * along + outX * (out - 1.6), z + outX * along + outZ * (out - 1.6)];
        if (SEATED.has(unit) && roll < 0.3 && !lane) {
          for (const along of [-1.15, 1.15]) put('cafeTable', ...place(along, 0.95), yawAlong(-outZ, outX) + turn, 1.3);
        } else if (roll > 0.86) put('aBoard', ...place(1.3, lane ? 0.6 : 2), yawFacing(-outZ, outX) + turn, 0.8);
        else if (roll > 0.45 && (unit === 'grocery' || unit === 'hardware')) put('crate', ...place(-1.3, 0.45), yawAlong(-outZ, outX) + turn / 2, 0.8);
      }
    }
  }
}
