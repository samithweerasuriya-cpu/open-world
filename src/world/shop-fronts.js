import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { cornersOf, WALL_ENDS } from './footprint.js';

const SHOPS = ['grocery', 'laundry', 'diner', 'hardware', 'electronics', 'bakery', 'bar', 'shutter', 'taggedShutter', 'boarded'];
export const OPEN_SHOPS = new Set(['grocery', 'laundry', 'diner', 'hardware', 'electronics', 'bakery', 'bar']);
const QUAY_SHOPS = ['grocery', 'diner', 'bakery', 'bar', 'grocery'];
export const isShop = (unit) => SHOPS.includes(unit);
export const SIGN_COUNT = 32; // matches SHOP_NAMES

/** Ground-floor bays are about four metres wide. */
export const bayCount = (width) => Math.max(1, Math.round(width / 4));

/**
 * One wall of a building, in local terms: s metres along the wall from its middle, y up from the
 * tier's base, out metres from the wall. 0 north, 1 south, 2 east, 3 west.
 */
export function wallPlane(b, t, side) {
  const corners = cornersOf(b, t);
  const [from, to] = WALL_ENDS[side].map((i) => corners[i]);
  const width = exact.hypot(to.x - from.x, to.z - from.z);
  const [tx, tz] = [(to.x - from.x) / width, (to.z - from.z) / width]; // along the wall, left to right as seen from outside
  const [nx, nz] = [-tz, tx];
  const cx = (from.x + to.x) / 2;
  const cz = (from.z + to.z) / 2;
  return {
    width,
    at: (s, y, out) => [cx + tx * s + nx * out, t.y + y, cz + tz * s + nz * out],
  };
}

/** What fills each ground-floor bay. Streets get life; sides and backs get doors, bars and vents. */
export function groundUnits(b, t, side, count) {
  const rng = createRng('units', b.x.toFixed(2), b.z.toFixed(2), side);
  const front = b.fronts?.includes(side);
  const units = [];
  const residential = t.wall === 'brick' && b.zone !== 'sheds';
  for (let i = 0; i < count; i++) {
    if (!front) units.push(rng.pick(['service', 'barred', 'barred', 'boarded', 'service']));
    else if (b.zone === 'quay') units.push(rng.pick(QUAY_SHOPS));
    else if (b.zone === 'sheds') units.push(rng.pick(['dock', 'dock', 'garage', 'service', 'barred']));
    else if (residential) units.push(i === count >> 1 ? 'stoop' : rng.chance(0.18) ? rng.pick(SHOPS) : 'barred');
    else if (b.zone === 'downtown') units.push(i === count >> 1 ? 'lobby' : rng.pick(['lobby', 'grocery', 'diner', 'electronics', 'bakery', 'bar', 'shutter', 'hardware']));
    else units.push(rng.pick(SHOPS));
  }
  return units;
}

/**
 * The lamps that burn over the front doors of a building at night: { x, y, z }.
 * @param {{ height: number, out: number }} spec
 */
export function doorLamps(b, { height, out }) {
  const t = b.tiers[0];
  const lamps = [];
  for (const side of b.fronts ?? []) {
    const { width, at } = wallPlane(b, t, side);
    const count = bayCount(width);
    groundUnits(b, t, side, count).forEach((unit, i) => {
      if (unit !== 'stoop' && unit !== 'lobby') return;
      const [x, y, z] = at(((i + 0.5) * width) / count - width / 2, height, out);
      lamps.push({ x, y, z });
    });
  }
  return lamps;
}

/**
 * Every shop sign on a building, in the order the street-level mesh draws them. `name` is an
 * index into SHOP_NAMES, and (x, z) is the pavement in front of the door, (outX, outZ) points away from the
 * wall `side`.
 * @returns {{ unit: string, name: number, x: number, z: number, outX: number, outZ: number, side: number }[]}
 */
export function shopSigns(b) {
  const t = b.tiers[0];
  let name = createRng('street-level', b.x.toFixed(2), b.z.toFixed(2)).int(0, SIGN_COUNT - 1);
  const signs = [];
  for (let side = 0; side < 4; side++) {
    if (!b.fronts?.includes(side)) continue;
    const { width, at } = wallPlane(b, t, side);
    const count = bayCount(width);
    groundUnits(b, t, side, count).forEach((unit, i) => {
      if (!isShop(unit)) return;
      name = (name + 7) % SIGN_COUNT; // neighbours never match
      const s = ((i + 0.5) * width) / count - width / 2;
      const [x, , z] = at(s, 0, 1.6);
      const [x1, , z1] = at(s, 0, 2.6);
      signs.push({ unit, name, x, z, outX: x1 - x, outZ: z1 - z, side });
    });
  }
  return signs;
}
