import { RUNS, TRAPS } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { PLACE_NAMES } from '../names.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { roadAt } from './side-runs.js';

const apart = (a, b) => exact.hypot(a.x - b.x, a.z - b.z);

/** Where somebody waits for a car that stops at a point of the road: on the pavement beside it, facing the street. */
export function besideRoad(network, { x, z }, kerb) {
  const { segment, dirX, dirZ, across, x: cx, z: cz } = nearestRoad(network, x, z);
  const side = across < 0 ? -1 : 1;
  const out = side * (segment.half + kerb);
  return { x: cx - dirZ * out, z: cz + dirX * out, yaw: exact.atan2(-dirZ * side, dirX * side) };
}

/**
 * Slides, the tow job and the taxi rides: where they begin and where they lead. Planned after everything else, with random
 * streams of their own, so that nothing older moves.
 * @param {{ seed: number, network: object, parking: object[], spawn: object }} plan
 * @param {{ type: string, name: string, x: number, z: number }[]} locations all there are so far, with the starts of the races
 */
export function planMoreRuns({ seed, network, parking, spawn }, locations) {
  const taken = locations.filter((l) => l.type in { race: 1, delivery: 1, smash: 1 });
  const places = locations.filter((l) => !taken.includes(l));
  /** The road beside the first of these places that is clear of every other start. */
  const startAt = (types) => {
    const order = [...types.map((type) => places.find((l) => l.type === type)).filter(Boolean), ...places];
    const spot = order.map((l) => roadAt(network, l)).find((s) => taken.every((t) => apart(s, t) > RUNS.clear));
    taken.push(spot);
    return spot;
  };
  const drift = { start: startAt(['carPark', 'docks', 'park']), stops: [] };

  const tow = { start: startAt(['garage', 'factory', 'pawn']), stops: [], cars: [] };
  const kerb = parking.filter((p) => p.y === undefined && spawn.cars.every((c) => apart(c, p) > 9));
  const free = kerb.filter((p) => {
    const far = apart(p, tow.start);
    if (far < RUNS.tow.far[0] || far > RUNS.tow.far[1]) return false;
    // One end has to be open, or the truck cannot get to it.
    return [-1, 1].some((end) => parking.every((o) => o === p || exact.hypot(o.x - p.x - p.dirX * end * RUNS.tow.free / 2, o.z - p.z - p.dirZ * end * RUNS.tow.free / 2) > RUNS.tow.free / 2));
  });
  const towRng = createRng(seed, 'tow');
  while (tow.cars.length < RUNS.tow.choices && free.length) tow.cars.push(free.splice(towRng.int(0, free.length - 1), 1)[0]);

  const taxi = { start: startAt(['tower', 'coffee', 'clock']), stops: [] };
  const rng = createRng(seed, 'taxi');
  const spots = places.map((l) => ({ name: l.name, ...roadAt(network, l) }));
  let here = taxi.start;
  while (taxi.stops.length < RUNS.taxi.rides * 2) {
    const unused = spots.filter((s) => !taxi.stops.some((t) => t.name === s.name));
    // Somebody waits not far off; where they want to go is further.
    const open = unused.filter((s) => apart(s, here) > (taxi.stops.length % 2 ? RUNS.taxi.apart : RUNS.taxi.apart / 3));
    const from = open.length ? open : unused;
    from.sort((a, b) => apart(a, here) - apart(b, here));
    here = from[rng.int(0, Math.min(2, from.length - 1))];
    taxi.stops.push({ ...here, ...{ stand: besideRoad(network, here, RUNS.taxi.kerb) } });
  }
  return { drift, tow, taxi };
}

/**
 * Four speed traps, in the middle of long straight streets well apart from each other.
 * @returns {Record<'trapa' | 'trapb' | 'trapc' | 'trapd', { x: number, z: number, dirX: number, dirZ: number, half: number }>}
 */
export function planTraps({ seed, network }) {
  const rng = createRng(seed, 'traps');
  const { cityRect } = network;
  const streets = network.segments.map((segment) => {
    const [a, b] = [segment.points[0], segment.points[segment.points.length - 1]];
    const straight = exact.hypot(b.x - a.x, b.z - a.z);
    const at = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const middle = nearestRoad(network, at.x, at.z);
    return { segment, straight, bend: segment.length / straight - 1, x: middle.x, z: middle.z, dirX: middle.dirX, dirZ: middle.dirZ, half: middle.segment.half, own: middle.segment === segment };
  }).filter((s) => s.own && s.straight > TRAPS.street && s.bend < TRAPS.straight && s.x > cityRect.x0 - 20);
  streets.sort((a, b) => b.straight - a.straight || a.segment.id - b.segment.id);
  const chosen = [];
  for (const near of [1, 0.75, 0.5, 0.25]) {
    const long = streets.slice(0, 40);
    while (chosen.length < 4 && long.length) {
      const [street] = long.splice(rng.int(0, Math.min(7, long.length - 1)), 1);
      if (chosen.every((c) => apart(c, street) > TRAPS.apart * near)) chosen.push(street);
    }
  }
  return Object.fromEntries(chosen.slice(0, 4).map(({ x, z, dirX, dirZ, half }, i) => [`trap${'abcd'[i]}`, { x, z, dirX, dirZ, half }]));
}

/** The places of all this for the maps. */
export const moreLocations = (runs, traps) => [
  ...Object.entries(runs).map(([type, { start }]) => ({ id: type, type, name: PLACE_NAMES[type], x: start.x, z: start.z })),
  ...Object.entries(traps).map(([id, { x, z }]) => ({ id, type: 'trap', name: PLACE_NAMES[id], x, z })),
];
