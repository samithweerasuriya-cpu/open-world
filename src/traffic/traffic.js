import * as THREE from 'three';
import { TRAFFIC } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { yawOf } from '../core/transform.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { createJunctionRules } from '../roads/junction-rules.js';
import { closestOn, lengthsOf, pointAlong } from '../roads/polyline.js';
import { BODIES } from '../vehicles/car-models.js';
import { rideHeight } from '../vehicles/car-physics.js';
import { HANDLING } from '../vehicles/handling.js';
import { DRIVERS, follow, pickDriver, secondsFor, speedBefore } from './driver.js';
import { WORLD } from '../worlds/world.js';
import { createRoutes } from './routes.js';
import { createWay } from './way.js';

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const LOOK = 2; // metres between the points of the way that are searched for obstacles
const SEEN_AHEAD = 3; // seconds that drivers think ahead for somebody on foot
const SIDE_ROOM = 0.28; // metres kept free beside the car
const PAST = 0.03; // the same for the one that goes first out of a knot: past the other, never through it
const LET_IN = 45; // seconds somebody has given way before the others let them go first
const HOLD = 5; // seconds that whoever backed up out of a knot leaves the room to the others
const STOP_SHORT = 1.2; // metres before the end of a lane, behind the stop line
const LANE = 3.5;
const SIREN = { heard: 42, aside: 0.9, past: -2.2, slow: 5 }; // metres round it, metres to the kerb and to the middle, m/s of those who let it pass
/** The same people coming to a stop line: they roll up to it instead of keeping a distance in seconds. */
const STOPPING = Object.fromEntries(Object.entries(DRIVERS).map(([id, spec]) => [id, { ...spec, follow: 0.5 }]));
const clamp = (v, least, most) => Math.max(least, Math.min(most, v));

/** Share of the cars that are out at a time of day. @param {number} minutes after midnight */
export function busyAt(minutes) {
  const hour = (minutes / 60) % 24;
  const from = Math.floor(hour);
  const [a, b] = [TRAFFIC.busy[from], TRAFFIC.busy[(from + 1) % 24]];
  return a + (b - a) * (hour - from);
}

/**
 * Cars that drive through the city by themselves: they have somewhere to go, keep to lanes, lights and right of way, change lanes,
 * park, go round what stands in their way and turn back when a street is blocked. Near the player they are real cars with a body, driven
 * with pedals and wheel like the player's; further off the same car is moved along its way. They come and go only out of sight.
 */
export function createTraffic(ctx, { sight, signals }) {
  const { plan, vehicles, entities, events, world } = ctx;
  const { network } = plan;
  const { segments } = network;
  const rules = createJunctionRules(network);
  const routes = createRoutes(network);
  const spots = routes.kerbPlaces([...plan.parking, ...plan.spawn.cars]);
  const rng = createRng(plan.seed, 'traffic');
  const closedWays = new Set();
  const closedJunctions = new Set();
  const isOpen = (way) => !closedWays.has(way);

  const cars = vehicles.spare.map((id) => {
    const vehicle = entities.get(id, 'vehicle');
    const { width, length, wheel } = BODIES[vehicle.type];
    return {
      id, vehicle, width, length, base: wheel.back - wheel.front, transform: entities.get(id, 'transform'),
      state: 'away', // away, drive, parked, leave or stunned
      driver: DRIVERS.normal, kind: 'normal', way: createWay(), route: [], goal: null, spot: null,
      v: 0, push: 0, steer: 0, yaw: 0, body: false,
      gap: Infinity, lead: 0, blocker: null, stop: Infinity, limit: 0, why: '',
      turn: null, turnIn: Infinity, committed: false, blink: 0, blinkFor: 0, changing: 0,
      failed: 0, hunt: null, urgent: null, aside: false, waited: 0, stuck: 0, honk: 0, quiet: 0, ignore: null, ignoreFor: 0, tried: 0, reverse: 0, waits: false, hold: 0, wait: 0, odd: 0, taste: 0, spare: 0,
      controls: { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false, wet: 0, slow: 0 },
    };
  });
  const byId = new Map(cars.map((car) => [car.id, car]));
  const active = []; // everything of the traffic that is out
  /** What a driver has to look out for: cars, whoever drives them, and people. */
  const others = [];
  const bodyOf = new Map();
  const stats = { spawned: 0, recycled: 0, turnedBack: 0, bypassed: 0, stuckMost: 0, thinkMs: 0 };

  let step = 0;
  let time = 0;
  let due = 0;
  let amount = 0; // cars of this level
  let share = null; // fixed share of them, for measuring; null follows the clock
  let started = false;
  let patrols = 0; // police cars that should be out
  let called = null; // and where they are called to
  const p = {};
  const q = {};
  const from = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const velocity = { x: 0, y: 0, z: 0 };

  // ---- what stands and moves around ----

  const measure = (body, x, z, dirX, dirZ, speed) => {
    body.x = x;
    body.z = z;
    body.dirX = dirX;
    body.dirZ = dirZ;
    body.speed = speed;
    if (Math.abs(speed) > 0.4) body.moved = time;
  };
  const noteCars = () => {
    for (const [id, vehicle] of entities.all('vehicle')) {
      let body = bodyOf.get(id);
      const mine = byId.get(id);
      const out = vehicle.slot.hidden;
      if (out) {
        if (body?.listed) {
          body.listed = false;
          others.splice(others.indexOf(body), 1);
        }
        continue;
      }
      if (!body) {
        const { width, length } = BODIES[vehicle.type];
        body = { id, vehicle, half: length / 2, wide: width / 2, person: null, car: mine ?? null, listed: false, x: 0, z: 0, dirX: 0, dirZ: 1, speed: 0, moved: time };
        bodyOf.set(id, body);
      }
      if (!body.listed) {
        body.listed = true;
        others.push(body);
      } else if (!mine && vehicle.car?.rigid.isSleeping() && step % 30) continue;
      const { position, rotation: r } = entities.get(id, 'transform').current;
      const fx = -2 * (r.x * r.z + r.w * r.y);
      const fz = -(1 - 2 * (r.x * r.x + r.y * r.y));
      const flat = Math.hypot(fx, fz) || 1;
      measure(body, position.x, position.z, fx / flat, fz / flat, mine && mine.state !== 'taken' ? mine.v : vehicle.speed);
    }
  };

  /**
   * The first thing on a way within `reach` metres of the front bumper.
   * @returns {number} metres to it, Infinity when the way is free; `seen.body` says what it is, `seen.speed` how fast it goes along the way
   */
  const seen = { body: null, speed: 0, side: 0 };
  const marks = Array.from({ length: 48 }, () => ({ x: 0, z: 0, dirX: 0, dirZ: 0 }));
  const search = (car, reach, room = SIDE_ROOM, still = false) => {
    const count = Math.min(marks.length, Math.ceil(reach / LOOK) + 1);
    const front = car.length / 2;
    for (let k = 0; k < count; k++) car.way.point(front + k * LOOK, marks[k]);
    let least = Infinity;
    seen.body = null;
    const mine = bodyOf.get(car.id);
    for (const body of others) {
      if (body === mine || (still && Math.abs(body.speed) > 0.5)) continue;
      const far = Math.hypot(body.x - mine.x, body.z - mine.z);
      if (far > reach + front + 6) continue;
      const beside = body === car.ignore && Math.abs(body.speed) < 0.3 ? PAST : room; // past one that stands, not one that moves off as well
      if ((body.x - mine.x) * mine.dirX + (body.z - mine.z) * mine.dirZ < 0) continue; // behind its own middle
      for (let k = 0; k < count && k * LOOK < least; k++) {
        const m = marks[k];
        const [dx, dz] = [body.x - m.x, body.z - m.z];
        let along = dx * m.dirX + dz * m.dirZ;
        let side = dz * m.dirX - dx * m.dirZ;
        if (body.person && body.speed > 0.3 && Math.abs(side) > car.width / 2 + beside) {
          // Somebody on foot who is not in the way yet: where will they be when the car is there?
          const seconds = Math.min(SEEN_AHEAD, (k * LOOK) / Math.max(car.v, 2.5) + 0.4) * body.speed;
          const nextSide = side + (body.dirZ * m.dirX - body.dirX * m.dirZ) * seconds;
          if (Math.abs(nextSide) < Math.abs(side) || nextSide * side < 0) {
            along += (body.dirX * m.dirX + body.dirZ * m.dirZ) * seconds;
            side = nextSide * side < 0 ? 0 : nextSide;
          }
        }
        const c = Math.abs(body.dirX * m.dirX + body.dirZ * m.dirZ);
        const s = Math.sqrt(Math.max(0, 1 - c * c));
        const ex = c * body.half + s * body.wide;
        if (Math.abs(along) > LOOK / 2 + ex || Math.abs(side) > car.width / 2 + beside + s * body.half + c * body.wide) continue;
        const gap = Math.max(0, k * LOOK + along - ex);
        if (gap < least) {
          least = gap;
          seen.body = body;
          seen.side = side;
          seen.speed = body.speed * (body.dirX * m.dirX + body.dirZ * m.dirZ);
        }
        break;
      }
    }
    return least;
  };

  /** Is a stretch of a line free of cars that are there or will be? */
  const isFree = (car, line, s, before, after) => {
    for (const body of others) {
      if (body.id === car.id) continue;
      if (Math.abs(body.x - bodyOf.get(car.id).x) > 60 || Math.abs(body.z - bodyOf.get(car.id).z) > 60) continue;
      closestOn(line, body.x, body.z, q);
      let { across } = q;
      let at = q.along;
      if (at < 0.01) {
        // Not on this line yet, still in the junction before it: measured along the line drawn back.
        const [dx, dz] = [body.x - q.x, body.z - q.z];
        at = dx * q.dirX + dz * q.dirZ;
        across = dz * q.dirX - dx * q.dirZ;
      } else if (q.distance > 3) continue;
      if (Math.abs(across) > 0.9 + body.wide + 0.3) continue;
      const along = body.speed * (body.dirX * q.dirX + body.dirZ * q.dirZ);
      const gap = at - s;
      if (gap >= 0 ? gap < after + body.half + Math.max(0, car.v - along) * 1.5 : -gap < before + body.half + Math.max(0, along - car.v) * 1.6 + along * 0.5) return false;
    }
    return true;
  };

  // ---- where to ----

  const wayHere = (car) => {
    for (let i = car.way.at; i >= 0; i--) if (car.way.pieces[i].kind === 'lane') return routes.wayOf(car.way.pieces[i]);
    return null;
  };
  /** The street nearest to a place. */
  const streetAt = (x, z) => {
    let best = null;
    for (const segment of segments) {
      const { distance } = closestOn(segment, x, z, q);
      if (!best || distance < best.distance) best = { distance, id: segment.id };
    }
    return best.id * 2;
  };
  /** The route of a police car: the quicker way to the street where somebody was seen, from either end; to search round it, any street near by. */
  const hurryTo = (car, start) => {
    const { x, z, around } = car.urgent;
    let list = null;
    if (!around) {
      const street = streetAt(x, z);
      let least = Infinity;
      for (const goal of [street, street + 1]) {
        const lane = routes.lanes[goal][0];
        if (!lane) continue;
        if (goal === start) {
          if (car.way.piece.kind === 'lane' && routes.wayOf(car.way.piece) === start && closestOn(lane, x, z, q).along < car.way.s - 5) continue; // it is behind
          list = null;
          break; // on this street already
        }
        const found = routes.find(start, goal, isOpen);
        const metres = found?.reduce((sum, way) => sum + routes.lanes[way][0].length, 0) ?? Infinity;
        if (metres < least) [least, list] = [metres, found];
      }
    }
    if (!list) {
      const near = [];
      for (const [lane] of routes.lanes) {
        if (!lane || !isOpen(routes.wayOf(lane)) || routes.wayOf(lane) === start) continue;
        const middle = lane.points[Math.floor(lane.points.length / 2)];
        if (Math.hypot(middle.x - x, middle.z - z) < Math.max(90, around)) near.push(routes.wayOf(lane));
      }
      if (near.length) list = routes.find(start, rng.pick(near), isOpen);
    }
    if (!list) return false;
    if (car.goal) car.goal.taken = false;
    car.goal = null;
    car.route = list;
    return true;
  };
  /** Forget what was planned beyond the next junction. */
  const forgetPlan = (car) => {
    const keep = car.way.piece.kind === 'lane' && !car.committed ? car.way.at + 1 : car.way.at + 2;
    if (car.way.pieces.length > keep) car.way.pieces.length = keep;
    if (car.way.pieces.at(-1).kind !== 'lane') car.way.pieces.push(routes.laneAfter(car.way.pieces.at(-1)));
    car.route = [];
  };
  /** A place further on, on the other side of the player if possible, so that trips lead past. */
  const chooseTrip = (car, start) => {
    if (car.urgent) return hurryTo(car, start);
    const { x, z } = ctx.focus.position;
    let best = null;
    const wantsSpot = car.spot === null && rng.chance(TRAFFIC.park.share);
    for (let i = 0; i < 6; i++) {
      const spot = wantsSpot ? rng.pick(spots) : null;
      // Room to drive out again: nobody else may stop just before or behind it.
      if (wantsSpot && (!spot || spots.some((other) => other.taken && other.lane === spot.lane && Math.abs(other.s - spot.s) < 15))) continue;
      const goal = spot ? spot.way : rng.int(0, routes.lanes.length - 1);
      const lane = routes.lanes[goal][0];
      if (!lane || goal === start || !isOpen(goal)) continue;
      const middle = pointAlong(lane, lane.length / 2);
      const here = car.transform.current.position;
      const away = exact.hypot(middle.x - here.x, middle.z - here.z);
      if (away < 90) continue;
      const t = clamp(((x - here.x) * (middle.x - here.x) + (z - here.z) * (middle.z - here.z)) / Math.max(1, exact.square(middle.x - here.x) + exact.square(middle.z - here.z)), 0, 1);
      const past = exact.hypot(here.x + (middle.x - here.x) * t - x, here.z + (middle.z - here.z) * t - z);
      const score = past + rng.range(0, 60) + Math.max(0, away - 420) * 0.5;
      if (!best || score < best.score) best = { score, goal, spot };
    }
    if (!best) return false;
    const taste = (way) => 1 + 0.35 * Math.abs(exact.sin(way * 12.9898 + car.taste));
    const list = routes.find(start, best.goal, isOpen, taste);
    if (!list) return false;
    if (car.goal) car.goal.taken = false;
    car.goal = best.spot;
    if (best.spot) best.spot.taken = true;
    car.route = list;
    return true;
  };
  /** Add pieces until the way reaches far enough. Stops where the car is in the wrong lane for its next turn. */
  const extend = (car, reach) => {
    const { way } = car;
    for (let guard = 0; guard < 12 && way.left < reach; guard++) {
      const last = way.pieces[way.pieces.length - 1];
      if (last.kind !== 'lane') return;
      if (car.goal && car.goal.lane === last && !car.route.length) return;
      const here = routes.wayOf(last);
      if (!car.route.length && !chooseTrip(car, here)) return;
      const link = routes.next[here].get(car.route[0]);
      if (!link) {
        car.route = [];
        if (!chooseTrip(car, here)) return;
        continue;
      }
      const turns = link.turns[last.laneIndex];
      if (!turns) return;
      const turn = turns.length > 1 ? turns[Math.floor(Math.abs(exact.sin(car.taste + turns[0].id)) * turns.length)] : turns[0];
      car.route.shift();
      way.pieces.push(turn, routes.laneAfter(turn));
    }
  };
  /** Take whatever turn this lane allows, and look for another way from there. */
  const takeAnyTurn = (car) => {
    const last = car.way.pieces[car.way.pieces.length - 1];
    const here = routes.wayOf(last);
    const possible = [];
    for (const [to, link] of routes.next[here]) if (isOpen(to) && link.turns[last.laneIndex]) possible.push([to, link.turns[last.laneIndex][0]]);
    if (!possible.length) return false;
    const [to, turn] = rng.pick(possible);
    car.way.pieces.push(turn, routes.laneAfter(turn));
    if (car.goal) car.goal.taken = false;
    car.goal = null;
    car.route = [];
    chooseTrip(car, to);
    return true;
  };

  // ---- right of way ----

  const noteTurn = (car) => {
    const { way } = car;
    let ahead = -way.s;
    for (let i = way.at; i < way.pieces.length; i++) {
      const piece = way.pieces[i];
      if (piece.kind === 'turn') {
        const turn = rules.turns.get(piece.id);
        if (turn !== car.turn) {
          car.turn = turn;
          car.committed = i === way.at;
          car.waited = 0;
        }
        car.turnIn = ahead;
        return;
      }
      ahead += piece.length;
    }
    car.turn = null;
    car.turnIn = Infinity;
    car.committed = false;
  };
  const span = (car, distance) => secondsFor(distance, Math.max(0, car.v), car.driver.push, Math.max(4, car.turn.edge.speed * car.driver.pace));
  /** The latest it can be gone: whoever comes fast slows down for the bend first. */
  const latest = (car, distance) => Math.max(span(car, distance), distance / (0.85 * Math.max(4, car.turn.edge.speed * car.driver.pace)));
  /** @returns {string} empty when the car may cross, else why it has to wait */
  const mayCross = (car) => {
    const { turn, driver } = car;
    if (closedJunctions.has(turn.junction) || !isOpen(routes.wayOf(routes.laneAfter(turn.edge)))) return 'street closed';
    const lamp = rules.lamp(turn, signals.time);
    const distance = car.turnIn - car.length / 2 - STOP_SHORT;
    const { urgent } = car; // the police with their siren on: through at red, but behind everybody who has green
    if (lamp === 'red' && !urgent) return 'red light';
    // At amber: on, when it is too late to stop, or for a left turn that has waited for the others all through green.
    if (lamp === 'amber' && !urgent && distance > (car.v * car.v) / (2 * driver.amber) && !(car.waited > 6 && turn.edge.turn === 'left')) return 'amber light';
    // The street behind the junction has to have room for the whole car.
    const exit = routes.laneAfter(turn.edge);
    const end = exit.points[0];
    for (const body of others) {
      if (body.id === car.id || Math.abs(body.x - end.x) > 14 || Math.abs(body.z - end.z) > 14 || body.speed > 2.5) continue;
      closestOn(exit, body.x, body.z, q);
      if (q.distance < 1.5 && q.along - body.half < car.length + 1.5 && body.dirX * q.dirX + body.dirZ * q.dirZ > 0.3) return 'no room behind the junction';
    }
    for (const { turn: other, a0, a1, b0, b1 } of rules.meets(turn)) {
      const t0 = span(car, car.turnIn + a0 - car.length / 2);
      const t1 = latest(car, car.turnIn + a1 + car.length / 2);
      for (const c of active) {
        if (c === car || c.turn !== other) continue;
        const leaves = c.turnIn + b1 + c.length / 2;
        if (leaves <= 0) continue;
        if (!c.committed) {
          // It has given way for very long, and this car can still stop: let it in.
          if (c.why === 'giving way' && c.waited > LET_IN && c.waited > car.waited && c.turnIn < 10 && distance > (car.v * car.v) / (2 * driver.brake) && rules.lamp(other, signals.time) !== 'red') return 'giving way';
          if (!(rules.yields(turn, other) || (urgent && lamp === 'red')) || rules.lamp(other, signals.time) === 'red' || c.turnIn > 70) continue;
          if (c.v < 0.5 && c.waited > 1) continue; // it waits itself
        }
        const u0 = span(c, c.turnIn + b0 - c.length / 2);
        const u1 = latest(c, leaves);
        const room = c.committed ? 0.6 : driver.gap * clamp(1 - car.waited / 40, 0.45, 1);
        if (t0 < u1 + room && u0 < t1 + room) return 'giving way';
      }
      // The player's car keeps to no rules: look where it is going.
      const own = vehicles.drivenId === null ? null : bodyOf.get(vehicles.drivenId);
      if (own && !own.car && own.speed > 3) {
        closestOn(other.edge, own.x + own.dirX * own.speed * 0.8, own.z + own.dirZ * own.speed * 0.8, q);
        if (q.distance < 2.5 && own.dirX * q.dirX + own.dirZ * q.dirZ > 0.5 && q.along < b1 + 2) return 'giving way';
      }
    }
    return '';
  };

  /** Under way in the junction, but slower than it meant to be: metres until it has to let somebody through after all. */
  const letThrough = (car) => {
    let least = Infinity;
    for (const { turn: other, a0, a1, b0, b1 } of rules.meets(car.turn)) {
      const left = car.turnIn + a0 - car.length / 2;
      if (left < Math.max(0.3, (car.v * car.v) / (2 * car.driver.amber)) || left > least || !rules.yields(car.turn, other)) continue;
      const t0 = span(car, left);
      const t1 = latest(car, car.turnIn + a1 + car.length / 2);
      for (const c of active) {
        if (c === car || c.turn !== other || !c.committed || c.v < 1) continue;
        const leaves = c.turnIn + b1 + c.length / 2;
        if (leaves <= 0) continue;
        if (t0 < latest(c, leaves) + 0.3 && span(c, Math.max(0, c.turnIn + b0 - c.length / 2)) < t1 + 0.3) least = left;
      }
    }
    return least;
  };

  // ---- decisions ----

  const laneOffset = (a, b) => (a.laneIndex - b.laneIndex) * LANE;
  const signal = (car, side, seconds) => {
    car.blink = side;
    car.blinkFor = seconds;
  };
  const changeLane = (car, to) => {
    const { way } = car;
    const old = way.piece;
    const here = entities.get(car.id, 'transform').current.position;
    closestOn(to, here.x, here.z, q);
    // What was planned after this lane goes back into the route.
    const back = way.pieces.slice(way.at + 1).filter((piece) => piece.kind === 'lane').map(routes.wayOf);
    car.route = [...back, ...car.route];
    way.pieces.length = way.at + 1;
    way.pieces[way.at] = to;
    way.s = q.along;
    const offset = way.across() + laneOffset(old, to);
    way.shifts.length = 0;
    way.shifts.push({ from: offset, to: offset, start: way.driven - 1, length: 0.5 });
    way.shift(0, Math.max(13, car.v * 2.4));
    car.changing = 0;
    signal(car, laneOffset(old, to) < 0 ? 1 : -1, 1.6);
  };
  /** Which lane it would rather be in: the one its next turn starts from, or the quicker one. */
  const wantLane = (car) => {
    const { way } = car;
    const piece = way.piece;
    if (piece.kind !== 'lane' || way.shifts.length > 1) return null;
    const lanes = routes.lanes[routes.wayOf(piece)];
    if (lanes.length < 2 || way.s < 6) return null;
    const next = way.pieces[way.at + 1] ? routes.wayOf(way.pieces[way.at + 2]) : car.route[0];
    const link = next === undefined ? null : routes.next[routes.wayOf(piece)].get(next);
    if (link && !link.turns[piece.laneIndex]) {
      let best = null;
      for (const lane of lanes) if (link.turns[lane.laneIndex] && (!best || Math.abs(lane.laneIndex - piece.laneIndex) < Math.abs(best.laneIndex - piece.laneIndex))) best = lane;
      return best && lanes[piece.laneIndex + Math.sign(best.laneIndex - piece.laneIndex)];
    }
    const slow = car.gap < 28 && car.lead < car.limit * 0.6 && car.lead < car.v + 1 && piece.length - way.s > 55 && car.why !== 'red light';
    if (!slow) return null;
    for (const lane of lanes) if (lane !== piece && Math.abs(lane.laneIndex - piece.laneIndex) === 1 && (!link || link.turns[lane.laneIndex])) return lane;
    return null;
  };

  /** Does anyone come the other way, so near that they would meet before `until` metres along the lane? */
  const isMet = (car, piece, middle, until) => {
    const seconds = (until - car.way.s) / 4;
    for (const body of others) {
      if (body.speed < 0.5) continue;
      closestOn(piece, body.x, body.z, q);
      if (middle + q.across > 0.9 || q.distance > 9 || body.dirX * q.dirX + body.dirZ * q.dirZ > -0.3) continue;
      if (q.along > car.way.s && q.along - until < body.speed * seconds + 8) return true;
    }
    return false;
  };
  /** Round something that will not move: past it on the left, or on the right where there is room, and back again. */
  const goRound = (car, body) => {
    const { way } = car;
    const piece = way.piece;
    if (piece.kind !== 'lane') return false;
    closestOn(piece, body.x, body.z, q);
    const c = Math.abs(body.dirX * q.dirX + body.dirZ * q.dirZ);
    const s = Math.sqrt(Math.max(0, 1 - c * c));
    const [reach, wide] = [c * body.half + s * body.wide, s * body.half + c * body.wide];
    const until = q.along + reach;
    const start = q.along - reach;
    if (until > piece.length - 5 || way.s + car.length / 2 > start) return false;
    const segment = segments[piece.segment];
    const middle = (piece.laneIndex + 0.5) * LANE;
    const need = wide + car.width / 2 + 0.55;
    const choices = [q.across - need, q.across + need].filter((o) => middle + o + car.width / 2 < segment.half - 0.1 && middle + o - car.width / 2 > -segment.half + 0.3);
    choices.sort((a, b) => Math.abs(a) - Math.abs(b));
    const front = way.s + car.length / 2;
    const rise = start - front + 0.8;
    if (rise < 5.5) {
      // Too close to steer round: back a little first, and the queue behind with it. Against something that will not move, not at all.
      const behind = rearBlocked(car);
      if (!behind || behind.car?.state === 'drive') {
        backUp(car, Math.min(6, 7 - rise));
        car.hold = 0;
      }
      return false;
    }
    const kept = way.shifts.map((item) => ({ ...item }));
    for (const offset of choices) {
      way.shift(offset, Math.min(12, rise));
      way.shift(0, 10, until - way.s + car.length / 2 + 0.6);
      const length = until - front + 8;
      const wrong = middle + offset < car.width / 2 + 0.2; // on the side of those who come the other way
      if (search(car, length) > length && !(wrong && isMet(car, piece, middle, until + 8))) {
        signal(car, offset < 0 ? -1 : 1, 2.5);
        stats.bypassed += 1;
        return true;
      }
      way.shifts = kept.map((item) => ({ ...item }));
    }
    return false;
  };
  /** Turn round in the street, when it leads nowhere any more. */
  const turnBack = (car) => {
    const { way } = car;
    const piece = way.piece;
    if (piece.kind !== 'lane') return false;
    const segment = segments[piece.segment];
    const back = routes.lanes[routes.wayOf(piece) ^ 1];
    const lane = back[back.length - 1];
    if (!lane || way.s < 14 || way.s > piece.length - 14) return false;
    const here = way.point(0, {});
    const t = { x: here.dirX, z: here.dirZ };
    const at = (ahead, left) => ({ x: here.x + t.x * ahead + t.z * left, z: here.z + t.z * ahead - t.x * left });
    const middle = (piece.laneIndex + 0.5) * LANE + way.across();
    const wide = middle + segment.half - 1.3; // from here to the far kerb
    const points = [at(-3, 0), at(0, 0)];
    const r = wide / 2;
    for (let i = 1; i <= 8; i++) points.push(at(1 + Math.sin((i / 8) * Math.PI) * r, r - Math.cos((i / 8) * Math.PI) * r));
    const end = points[points.length - 1];
    closestOn(lane, end.x, end.z, q);
    const join = Math.min(lane.length - 3, q.along + 9);
    if (join < 8) return false;
    const goal = pointAlong(lane, join);
    points.push({ x: goal.x, z: goal.z });
    const lengths = lengthsOf(points);
    const line = { kind: 'around', points, lengths, length: lengths[lengths.length - 1], speed: 3.5, id: -1 };
    if (!isFree(car, lane, q.along, 26, 16)) return false;
    // From the end of the turn on along the lane: a piece that starts there.
    const tail = [{ x: goal.x, z: goal.z }, ...lane.points.filter((_, i) => lane.lengths[i] > join + 0.5)];
    if (tail.length < 2) return false;
    const tailLengths = lengthsOf(tail);
    const old = [way.pieces, way.at, way.s, way.shifts];
    way.pieces = [line, { ...lane, points: tail, lengths: tailLengths, length: tailLengths[tail.length - 1] }];
    way.at = 0;
    way.s = 3;
    way.shifts = [];
    if (search(car, 24) < 14) {
      [way.pieces, way.at, way.s, way.shifts] = old;
      return false;
    }
    if (car.goal) car.goal.taken = false;
    car.goal = null;
    car.route = [];
    signal(car, -1, 4);
    stats.turnedBack += 1;
    return true;
  };

  const sound = (car, seconds, reason) => {
    if (car.quiet > 0) return;
    car.honk = seconds;
    car.quiet = TRAFFIC.horn.least + rng.range(0, 6);
    const { x, y, z } = car.transform.current.position;
    events.emit('horn_sounded', { vehicleId: car.id, reason, seconds, position: { x, y, z } });
  };

  const sirens = []; // cars with their siren on
  /** Is anybody in this lane between two places along it? */
  const isBusy = (car, lane, s0, s1) => {
    const mine = bodyOf.get(car.id);
    return others.some((body) => {
      if (body === mine || body.person || Math.abs(body.x - mine.x) > 50 || Math.abs(body.z - mine.z) > 50) return false;
      closestOn(lane, body.x, body.z, q);
      return q.across > -1.2 && q.across < 2 && q.distance < 3 && q.along > s0 && q.along < s1;
    });
  };
  /** Room for a siren: the others keep to the kerb and slow down, and whoever has it on passes them over the middle of the street. */
  const makeWay = (car) => {
    const { way } = car;
    const { piece } = way;
    if (car.urgent) {
      if (piece.kind !== 'lane') return;
      const busy = isBusy(car, piece, way.s, way.s + 14 + car.v * 1.5);
      // Too close behind somebody to steer out: back a little first.
      if (busy && car.v < 0.3 && car.gap < 4.5 && car.gap < car.stop && !car.reverse && Math.abs(way.across() - SIREN.past) > 0.3) {
        const behind = rearBlocked(car);
        if (!behind || behind.car?.state === 'drive') {
          backUp(car, 5.5 - car.gap);
          car.hold = 0;
          car.aside = false;
          way.shifts.length = Math.min(way.shifts.length, 1);
          return;
        }
      }
      if (car.reverse > 0) return;
      if (busy === car.aside || (busy && way.shifts.length > 1)) return;
      car.aside = busy;
      way.shift(busy ? SIREN.past : 0, Math.max(busy && car.gap < 9 ? 5.5 : 9, car.v * 0.9));
      return;
    }
    const mine = bodyOf.get(car.id);
    const near = sirens.some(({ id }) => {
      const body = bodyOf.get(id);
      if (!body) return false;
      const [dx, dz] = [body.x - mine.x, body.z - mine.z];
      return Math.hypot(dx, dz) < SIREN.heard && Math.abs(dz * mine.dirX - dx * mine.dirZ) < 9;
    });
    if (near) car.limit = Math.min(car.limit, SIREN.slow);
    if (near === car.aside || piece.kind !== 'lane' || (near && (way.shifts.length > 1 || piece.laneIndex < routes.lanes[routes.wayOf(piece)].length - 1))) return;
    car.aside = near;
    way.shift(near ? SIREN.aside : 0, 9);
  };

  /** Everything a driver decides ten times a second. */
  const think = (car) => {
    const { way, driver } = car;
    const wetness = ctx.weather?.wet ?? 0;
    const reach = clamp(16 + car.v * 3.2, 22, 78);
    if (car.state === 'drive') extend(car, reach + 12);
    noteTurn(car);

    // How fast: the street, the bends ahead, rain and haze.
    const pace = driver.pace * (1 - 0.14 * wetness) * (1 - 0.35 * (ctx.weather?.now.haze ?? 0));
    let limit = way.piece.speed * pace;
    let ahead = way.piece.length - way.s - car.length / 2;
    for (let i = way.at + 1; i < way.pieces.length && ahead < reach; i++) {
      limit = Math.min(limit, speedBefore(way.pieces[i].speed * Math.min(1, pace), ahead - 2, driver.brake * 0.8));
      ahead += way.pieces[i].length;
    }
    car.limit = car.urgent ? Math.min(limit, care(car)) : limit;
    if (car.urgent || sirens.length || car.aside) makeWay(car);

    car.gap = search(car, reach);
    car.blocker = seen.body;
    car.lead = car.blocker ? seen.speed : 0;

    car.stop = Infinity;
    car.why = '';
    const end = way.left - car.length / 2;
    if (car.turn && car.turnIn < car.length / 2 - 1.3) car.committed = true; // over the line already
    if (car.turn && !car.committed) {
      const distance = car.turnIn - car.length / 2 - STOP_SHORT;
      const needs = (car.v * car.v) / (2 * driver.brake) + 6;
      if (distance < needs + 14) {
        const why = mayCross(car);
        if (why) {
          car.why = why;
          if (distance > -2.5) car.stop = Math.max(0, distance);
        } else if (distance < needs) car.committed = true;
      }
    } else if (car.committed && car.turnIn > 0 && car.v < 0.2 && car.turnIn > car.length / 2) car.committed = false; // held up before the junction: ask again
    if (car.turn && car.committed) {
      const left = letThrough(car);
      if (left < Infinity) {
        car.why = 'giving way';
        car.stop = Math.min(car.stop, Math.max(0, left - 0.3));
      }
    }
    if (way.piece.kind === 'turn' || (car.turn && car.turnIn < 30)) {
      const { turn } = car.turn.edge;
      if (turn === 'left' || turn === 'around') signal(car, -1, 0.4);
      else if (turn === 'right') signal(car, 1, 0.4);
    }

    if (car.goal && way.piece === car.goal.lane && !car.route.length) {
      const left = car.goal.s - way.s;
      if (left < 32 && left > 0) signal(car, 1, 0.4);
      if (left < 13.5 && left > 8 && Math.abs(way.across()) < 0.05) way.shift(car.goal.across, left - 0.8);
      if (left < -1 || (left < 8 && way.across(left) < car.goal.across - 0.2)) giveUpSpot(car);
      else {
        car.stop = Math.min(car.stop, Math.max(0, left + 0.4));
        if (left < 0.9 && car.v < 0.15) return park(car);
      }
    } else if (end < 40 && way.pieces[way.pieces.length - 1].kind === 'lane' && !(car.goal && car.goal.lane === way.pieces[way.pieces.length - 1] && !car.route.length)) {
      // The way ends here: in the wrong lane for the next turn, or no street is open.
      const distance = end - STOP_SHORT;
      if (distance < 14 && !takeAnyTurn(car)) car.why = 'nowhere to go';
      if (car.why === 'nowhere to go' || distance < 14) car.stop = Math.min(car.stop, Math.max(0, distance));
    }

    const lies = car.blocker && isLying(car.blocker);
    car.spare = lies ? 5 : 0; // room to steer out
    if (lies && !car.reverse && car.gap < 26 && car.gap > 5 && goRound(car, car.blocker)) {
      car.gap = search(car, reach);
      car.blocker = seen.body;
      car.lead = car.blocker ? seen.speed : 0;
      car.spare = 0;
    } else if (car.state === 'drive' && !car.reverse) {
      const to = wantLane(car);
      if (to) {
        signal(car, to.laneIndex < way.piece.laneIndex ? -1 : 1, 0.5);
        car.changing += TRAFFIC.think / 60;
        const here = car.transform.current.position;
        closestOn(to, here.x, here.z, q);
        if (car.changing > 0.9 && (car.v > 1.5 || car.gap > 7) && isFree(car, to, q.along, 3.5, 4)) changeLane(car, to);
      } else car.changing = 0;
    }
    return standStill(car);
  };

  /**
   * Cars that wait for each other in a ring: a for b, b for c, c for a. None of them can go on until one makes room.
   * @returns {number} the highest id in the ring this car is part of, 0 when there is none
   */
  const ringOf = (car) => {
    let most = car.id;
    let next = car;
    for (let i = 0; i < 8; i++) {
      if (next.state !== 'drive' || next.why !== '' || next.reverse || next.gap > 9 || Math.abs(next.v) > 0.4) return 0;
      next = next.blocker?.car;
      if (!next) return 0;
      if (next === car) return most;
      most = Math.max(most, next.id);
    }
    return 0;
  };
  /** Back up to make room. Whoever stands close behind has to do it first. */
  const backUp = (car, metres) => {
    car.reverse = metres;
    car.hold = HOLD;
    let last = car;
    for (let i = 0; i < 8; i++) {
      const behind = rearBlocked(last)?.car;
      if (!behind || behind === car || behind.state !== 'drive' || behind.reverse || Math.abs(behind.v) > 0.4) return;
      behind.reverse = metres;
      behind.hold = HOLD;
      last = behind;
    }
  };

  /** What to do about standing still. */
  const standStill = (car) => {
    const { blocker, driver, way } = car;
    const seconds = TRAFFIC.think / 60;
    const standing = Math.abs(car.v) < 0.4;
    car.waited = standing && car.why ? car.waited + seconds : car.v > 2 ? 0 : car.waited;
    const held = car.gap < 9 && blocker;
    if (!standing || (!held && car.why !== 'nowhere to go' && car.why !== 'street closed' && car.why !== 'no room behind the junction')) {
      if (!standing) car.stuck = 0;
      if (car.v > 2) car.tried = 0;
      return;
    }
    const other = blocker?.car;
    const ring = held && other ? ringOf(car) : 0;
    const queueing = held && !ring && other && other.state === 'drive' && (other.why !== '' || (other.gap < 9 && other.blocker?.id !== car.id));
    if (queueing && other.why !== 'nowhere to go') {
      car.stuck = Math.min(car.stuck + seconds * 0.15, 30);
      return;
    }
    car.stuck += seconds;
    stats.stuckMost = Math.max(stats.stuckMost, car.stuck);
    if (car.stuck < driver.patience) return;
    const byPlayer = held && (blocker.id === vehicles.drivenId || blocker.person === ctx.player);
    if (byPlayer || (held && other?.state === 'drive')) sound(car, rng.range(...TRAFFIC.horn.seconds), 'blocked');
    if (held && (!other || other.state !== 'drive' || other.stuck > 9) && !car.reverse && goRound(car, blocker)) {
      car.stuck = 0;
      return;
    }
    const own = bodyOf.get(car.id);
    const inFront = held && blocker.dirX * own.dirX + blocker.dirZ * own.dirZ > 0.7; // the same way, so it is the one ahead that has to go
    if (held && other?.state === 'drive' && !inFront && car.id < other.id && car.stuck > driver.patience + 4) {
      car.ignore = blocker; // two who wait for each other: one of them goes first, slowly
      car.ignoreFor = 3;
      car.tried += 1;
      car.stuck = 0;
      return;
    }
    // Nobody gets through: the last of the ring makes room, and when that has not helped, whoever has tried to go first.
    if (ring && !car.reverse && (car.id === ring ? car.stuck > driver.patience + 9 : car.tried > 2)) {
      backUp(car, 4);
      car.stuck = driver.patience;
      car.tried = 0;
      return;
    }
    if (car.stuck > 22 && !car.reverse) {
      if (turnBack(car)) car.stuck = 0;
      else if (held && car.stuck > 30 && way.piece.kind === 'lane') {
        car.reverse = 5;
        car.stuck = 16;
      }
    }
  };

  /** Something that will stay where it is, and not a car that waits for a light. */
  const isLying = (body) => {
    if (body.car && body.car.state === 'drive') return body.car.stuck > 9;
    return time - body.moved > (body.id === vehicles.drivenId || body.person ? 8 : 3);
  };
  const giveUpSpot = (car) => {
    if (car.goal) car.goal.taken = false;
    car.goal = null;
    car.way.shift(0, 9);
    car.route = [];
  };
  const park = (car) => {
    car.state = 'parked';
    car.spot = car.goal;
    car.goal = null;
    car.wait = rng.range(...TRAFFIC.park.seconds);
    car.v = 0;
    car.blink = 0;
    car.vehicle.occupied = false;
    vehicles.setDriver(car.id, null);
  };
  const setOff = (car) => {
    signal(car, -1, 1);
    car.gap = search(car, 14);
    if (car.gap < 9 || !isFree(car, car.spot.lane, car.way.s, 14, 6)) {
      car.wait = 1.5;
      return;
    }
    car.state = 'drive';
    car.vehicle.occupied = true;
    car.spot.taken = false;
    car.way.shift(0, 11, 0.5);
    car.route = [];
    chooseTrip(car, car.spot.way);
    car.spot = null;
  };

  // ---- moving ----

  const wantedPush = (car) => {
    const { driver } = car;
    if (car.reverse > 0) return car.waits ? 2 : follow(driver, -car.v, 1.6) * -1;
    if (car.hold > 0) return -2;
    const limit = car.ignore ? Math.min(car.limit, 2) : car.limit;
    let push = follow(driver, car.v, limit, Math.max(0, car.gap - car.spare), car.lead);
    if (car.stop < Infinity) push = Math.min(push, follow(STOPPING[car.kind], car.v, limit, car.stop, 0, 0.35));
    return push;
  };

  /** Without a body: exactly along the way, front and rear axle each on the line. */
  const guide = (car, dt) => {
    car.push = wantedPush(car);
    const before = car.v;
    car.v += car.push * dt;
    if (car.reverse > 0) car.v = clamp(car.v, -1.8, 0);
    else if (car.v < 0 || (before < 0.3 && car.push <= 0)) car.v = Math.max(0, before < 0 ? car.v : 0);
    const rolled = car.v * dt;
    car.way.advance(rolled);
    const half = car.base / 2;
    car.way.point(half, p);
    car.way.point(-half, q);
    const yaw = yawOf(p.x - q.x, p.z - q.z);
    const middleX = (p.x + q.x) / 2;
    const middleZ = (p.z + q.z) / 2;
    const height = (x, z) => plan.terrain.road?.(x, z) ?? plan.terrain.height(x, z);
    const [front, back] = [height(p.x, p.z), height(q.x, q.z)];
    car.steer = clamp(angle(yawOf(p.dirX, p.dirZ) - yaw) * 1.6, -0.55, 0.55);
    car.yaw = yaw;
    from.set(middleX, (front + back) / 2 + rideHeight(car.vehicle.type), middleZ);
    spin.setFromAxisAngle(UP, yaw);
    if (Math.abs(front - back) > 0.01) spin.multiply(tilt.setFromAxisAngle(RIGHT, Math.atan2(front - back, car.base)));
    vehicles.guide(car.id, from, spin, car.steer, rolled);
    car.vehicle.speed = car.v;
  };
  const RIGHT = new THREE.Vector3(1, 0, 0);
  const tilt = new THREE.Quaternion();
  const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  /** With a body: pedals and wheel. */
  const drive = (car, dt) => {
    const { way, controls, vehicle } = car;
    const { position, rotation: r } = car.transform.current;
    car.v = vehicle.speed;
    way.point(0, p);
    const [dx, dz] = [position.x - p.x, position.z - p.z];
    const along = dx * p.dirX + dz * p.dirZ;
    const side = dz * p.dirX - dx * p.dirZ;
    way.advance(clamp(along, -1, 1.2));
    const fx = -2 * (r.x * r.z + r.w * r.y);
    const fz = -(1 - 2 * (r.x * r.x + r.y * r.y));
    const heading = fx * p.dirX + fz * p.dirZ;
    // Pushed off its way by something: stop, get over it, and find back.
    const up = 1 - 2 * (r.x * r.x + r.z * r.z);
    if ((Math.abs(side) > 2.4 || heading < 0.25 || up < 0.5 || Math.abs(along) > 4) && way.piece.kind !== 'around') car.odd += dt;
    else car.odd = 0;
    if (car.odd > 0.25) return stun(car, rng.range(3, 7));

    car.push = wantedPush(car);
    // Aim at a point ahead on the line, seen from the rear axle.
    const back = car.reverse > 0;
    const reach = back ? -5 : clamp(car.v * 0.75, 4.2, 13);
    way.point(reach, q);
    const rearX = position.x - (fx * car.base) / 2;
    const rearZ = position.z - (fz * car.base) / 2;
    const [tx, tz] = [q.x - rearX, q.z - rearZ];
    const far = Math.max(1.5, Math.hypot(tx, tz));
    const right = (tz * fx - tx * fz) / far;
    const turn = Math.atan((2 * car.base * right) / far);
    const h = HANDLING[vehicle.type];
    const top = h.topSpeed / 3.6;
    const lock = h.steerHigh + (h.steerLow - h.steerHigh) * (1 - clamp(Math.abs(car.v) / (top * 0.75), 0, 1)) ** 2;
    controls.steer = clamp(turn / (lock * DEG), -1, 1);
    controls.wet = ctx.weather?.wet ?? 0;
    controls.slow = 0;
    if (back) {
      controls.throttle = car.waits || car.v < -1.6 ? 0 : -0.35;
      controls.slow = car.waits ? 5 : car.v < -1.9 ? 2 : 0;
    } else if (car.push > 0) controls.throttle = clamp(car.push / (h.acceleration * Math.max(0.15, 1 - (car.v / top) ** 2)), 0, 1);
    else {
      controls.throttle = 0;
      controls.slow = car.v < 0.35 ? 5 : -car.push;
    }
    vehicles.setDriver(car.id, controls);
    return undefined;
  };
  const stun = (car, seconds) => {
    car.state = 'stunned';
    car.failed = 0; // times it could not find back
    car.wait = seconds;
    car.odd = 0;
    car.reverse = 0;
    car.hold = 0;
    car.v = 0;
    vehicles.setDriver(car.id, null);
  };
  /** After a knock: back on the way if the car stands so that it can, else it stays until nobody looks. */
  const recover = (car, [wide, straight] = [9, 0.35]) => {
    const { position, rotation: r } = car.transform.current;
    const fx = -2 * (r.x * r.z + r.w * r.y);
    const fz = -(1 - 2 * (r.x * r.x + r.y * r.y));
    car.wait = 2.5;
    car.failed += 1;
    if (1 - 2 * (r.x * r.x + r.z * r.z) < 0.7) return;
    let best = null;
    for (const lanes of routes.lanes) {
      for (const lane of lanes) {
        const [a, b] = [lane.points[0], lane.points[lane.points.length - 1]];
        if (Math.min(a.x, b.x) - 40 > position.x || Math.max(a.x, b.x) + 40 < position.x || Math.min(a.z, b.z) - 40 > position.z || Math.max(a.z, b.z) + 40 < position.z) continue;
        const found = closestOn(lane, position.x, position.z);
        if (found.distance > wide || found.along > lane.length - 9 || found.dirX * fx + found.dirZ * fz < straight) continue;
        if (!best || found.distance < best.distance) best = { ...found, lane };
      }
    }
    if (!best) return;
    car.way.begin(best.lane, best.along);
    car.aside = false;
    car.way.shifts.push({ from: best.across, to: best.across, start: car.way.driven - 1, length: 0.5 });
    car.way.shift(0, 12);
    car.route = [];
    giveUp(car);
    car.state = 'drive';
    car.stuck = 0;
    car.turn = null;
  };
  /** A police car that stood across the street, far off and without a body: it comes round into the lane, and does not jump there. */
  const comeRound = (car, dt) => {
    const { position, rotation: r } = car.transform.current;
    const [fx, fz] = [-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y))];
    const lane = nearestLanePoint(network.graph, position.x, position.z)?.edge;
    if (!lane || 1 - 2 * (r.x * r.x + r.z * r.z) < 0.7) return true;
    const { dirX, dirZ } = closestOn(lane, position.x, position.z);
    const side = dirX * fx + dirZ * fz < 0 ? -1 : 1; // the lanes of both directions are near
    const off = angle(yawOf(dirX * side, dirZ * side) - yawOf(fx, fz));
    if (Math.abs(off) < 0.35) return true;
    spin.setFromAxisAngle(UP, yawOf(fx, fz) + clamp(off, -0.8 * dt, 0.8 * dt));
    vehicles.guide(car.id, from.copy(position), spin, Math.sign(off) * 0.4, 0);
    return false;
  };
  let care = () => Infinity; // m/s at most past the people ahead, for a police car in a hurry
  let hunter = null; // police/chase.js drives a car that follows somebody by eye
  const giveUp = (car) => {
    if (car.goal) car.goal.taken = false;
    if (car.spot) car.spot.taken = false;
    car.goal = car.spot = null;
  };

  // ---- coming and going ----

  const setBody = (car, on) => {
    if (car.body === on) return;
    car.body = on;
    if (on) {
      velocity.x = -Math.sin(car.yaw) * car.v;
      velocity.z = -Math.cos(car.yaw) * car.v;
      vehicles.setGuided(car.id, false, car.state === 'drive' ? velocity : null, 0);
    } else {
      // On along the way from exactly where it is: what it is off the line goes back to nothing in a few metres.
      if (car.state === 'drive') {
        const { position } = car.transform.current;
        car.way.point(0, p);
        const side = (position.z - p.z) * p.dirX - (position.x - p.x) * p.dirZ;
        const wants = car.way.across(30);
        if (Math.abs(side) > 0.05 && car.way.shifts.length < 2) {
          const now = car.way.across() + side;
          car.way.shifts = [{ from: now, to: now, start: car.way.driven - 1, length: 0.5 }];
          car.way.shift(wants, 14);
        }
      }
      vehicles.setGuided(car.id, true);
    }
  };
  const vanish = (car) => {
    if (car.body) setBody(car, false);
    giveUp(car);
    vehicles.setDriver(car.id, null);
    vehicles.visuals.setHidden(car.vehicle.slot, true);
    ctx.damage?.mend(car.id);
    car.state = 'away';
    car.vehicle.guided = true;
    car.vehicle.occupied = false;
    car.turn = null;
    active.splice(active.indexOf(car), 1);
    stats.recycled += 1;
  };
  const place = (car, lane, s) => {
    Object.assign(car, { kind: pickDriver(rng.next), taste: rng.range(0, 100), route: [], goal: null, spot: null, reverse: 0, hold: 0, tried: 0, stuck: 0, waited: 0, ignore: null, honk: 0, quiet: rng.range(2, 6), blink: 0, blinkFor: 0, changing: 0, odd: 0, aside: false, turn: null, committed: false, gap: Infinity, stop: Infinity, why: '', wait: 0 });
    car.driver = DRIVERS[car.kind];
    car.vehicle.passenger = (car.id * 7 + Math.floor(car.taste)) % 4 === 0;
    car.way.begin(lane, s);
    car.state = 'drive';
    car.limit = lane.speed * car.driver.pace;
    car.v = Math.min(car.limit * 0.8, speedBefore(0, lane.length - s - car.length / 2 - 3, car.driver.brake * 0.7));
    vehicles.visuals.setHidden(car.vehicle.slot, false, rng.pick(BODIES[car.vehicle.type].colors));
    car.vehicle.occupied = true;
    car.vehicle.guided = true;
    car.body = false;
    active.push(car);
    const at = pointAlong(lane, s);
    vehicles.placeCar(car.id, at.x, rideHeight(car.vehicle.type) + (plan.terrain.road?.(at.x, at.z) ?? 0), at.z, yawOf(at.dirX, at.dirZ));
    guide(car, 0);
    vehicles.guide(car.id, from, spin, 0, 0); // twice: no sweep from where it was before
    noteCars();
    const gap = search(car, 40);
    if (gap < Infinity) car.v = Math.min(car.v, speedBefore(Math.max(0, seen.speed), gap - 4, car.driver.brake * 0.7));
    stats.spawned += 1;
  };
  /** @param {boolean} anywhere at the start of the game nobody has looked yet */
  const isPatrol = (car) => car.vehicle.type === WORLD.patrol;
  /** Police cars there should be now: all that are called, else at most one in four, or a quiet street would hold little else. */
  const patrolsNow = () => called ? patrols : Math.min(patrols, Math.floor(wanted() / 4));
  const countryLanes = network.graph.edges.filter((edge) => edge.kind === 'lane' && network.segments[edge.segment].region === 'east');
  const islandLanes = network.graph.edges.filter((edge) => edge.kind === 'lane' && network.segments[edge.segment].region === 'island');
  /** Lanes of the region the player is in, or null in the city. */
  const lanesOut = ({ x, z }) => x > 470 && countryLanes.length ? countryLanes : (x < -330 || z > 440) && islandLanes.length ? islandLanes : null;
  const spawn = (anywhere) => {
    // Police cars take the place of others: first, until enough of them are out.
    const away = cars.filter((car) => car.state === 'away');
    const missing = active.filter(isPatrol).length < patrolsNow();
    const theirs = missing ? away.filter(isPatrol) : [];
    const pool = theirs.length ? theirs : away.filter((car) => !isPatrol(car));
    if (!pool.length) return false;
    const centre = ctx.focus.position;
    const near = theirs.length && !anywhere ? called : null; // where it is needed: it comes from near by, and towards it
    for (let i = 0; i < (anywhere || near ? 40 : 8); i++) {
      const own = lanesOut(centre);
      const lane = own ? rng.pick(own) : network.graph.edges[rng.int(0, network.graph.edges.length - 1)];
      const s = rng.range(9, lane.length - 14);
      if (lane.kind !== 'lane' || lane.length < 26 || !isOpen(routes.wayOf(lane)) || !rng.chance(Math.min(1, lane.length / 90))) continue;
      const at = pointAlong(lane, s, 0, {});
      const far = Math.hypot(at.x - centre.x, at.z - centre.z);
      if (far > reachNow() || far < (anywhere ? 16 : TRAFFIC.close)) continue;
      if (near && (Math.hypot(at.x - near.x, at.z - near.z) > TRAFFIC.called || (near.x - at.x) * at.dirX + (near.z - at.z) * at.dirZ < 0)) continue;
      if (!anywhere && !sight.hidden(at.x, at.z)) continue;
      if (others.some((body) => Math.hypot(body.x - at.x, body.z - at.z) < 16 && (body.car ? body.car.state !== 'parked' : closestOn(lane, body.x, body.z).distance < 2.4))) continue;
      place(rng.pick(pool), lane, s);
      return true;
    }
    return false;
  };
  const reachNow = () => Math.min(TRAFFIC.reach, (ctx.quality?.viewDistance ?? 400) * 0.85);
  let emptied = false; // while one of the small activities runs, nobody new comes
  // Police that are called come at any hour, also when hardly anybody else is out.
  const wanted = () => emptied || !amount ? 0 : Math.max(called ? patrols : 0, Math.round(amount * (share ?? busyAt(ctx.clock.minutes)) * (lanesOut(ctx.focus.position) ? 0.32 : 1)));

  const population = () => {
    sight.aim(ctx.camera, ctx.quality.viewDistance);
    const centre = ctx.focus.position;
    let extra = active.length - wanted();
    // A police car that is called in takes the place of another one.
    let makeRoom = extra >= 0 && active.filter(isPatrol).length < patrolsNow() && cars.some((car) => isPatrol(car) && car.state === 'away');
    for (let i = active.length - 1; i >= 0; i--) {
      const car = active[i];
      const { x, z } = car.transform.current.position;
      const far = Math.hypot(x - centre.x, z - centre.z);
      const lost = far > reachNow() + 25 || (car.state === 'stunned' && car.failed > 0) || car.stuck > 28
        || (called && isPatrol(car) && Math.hypot(x - called.x, z - called.z) > TRAFFIC.called + 20); // another one is nearer
      if (car.id === vehicles.drivenId || car.hunt || car.state === 'block' || !(lost || extra > 0 || (makeRoom && !isPatrol(car))) || !sight.hidden(x, z)) continue;
      makeRoom = false;
      vanish(car);
      extra -= 1;
    }
    if (extra < 0) spawn(false);
  };

  const release = (id) => {
    const car = byId.get(id);
    if (!car || car.state === 'away' || car.state === 'taken') return;
    giveUp(car);
    vehicles.setDriver(id, null);
    car.vehicle.occupied = false;
    car.state = 'taken';
    active.splice(active.indexOf(car), 1);
  };
  /** A car the player took is not needed any more. @returns {boolean} whether it was one of the traffic */
  const takeBack = (id) => {
    const car = byId.get(id);
    if (car?.state !== 'taken') return false;
    car.body = !car.vehicle.guided;
    active.push(car);
    vanish(car);
    return true;
  };
  let hooked = null; // the car on the tow truck, or left where the ground went away under it: never taken back
  const stops = [
    events.on('vehicle_unloaded', ({ vehicleId }) => {
      const body = bodyOf.get(vehicleId);
      if (body?.listed) others.splice(others.indexOf(body), 1);
      bodyOf.delete(vehicleId);
    }),
    events.on('vehicle_entered', ({ vehicleId }) => {
      release(vehicleId);
      if (vehicleId === hooked) hooked = null;
    }),
    events.on('car_hooked', ({ vehicleId }) => (hooked = vehicleId)),
    events.on('car_unhooked', ({ reason }) => reason !== 'gone' && (hooked = null)),
  ];

  const run = (dt, bodies) => {
    const began = performance.now();
    step += 1;
    time += dt;
    noteCars();
    due -= dt;
    if (due <= 0) {
      due = 0.25;
      sirens.length = 0;
      for (const car of cars) if (car.vehicle.siren && !car.vehicle.slot.hidden) sirens.push(car);
      population();
      // Cars the player took and left come back to the traffic when nobody looks.
      for (const car of cars) {
        if (car.state !== 'taken' || car.id === vehicles.drivenId || vehicles.protectedCar?.(car.id) || car.id === hooked) continue;
        const { x, z } = car.transform.current.position;
        if (Math.hypot(x - ctx.focus.position.x, z - ctx.focus.position.z) < 150 || !sight.hidden(x, z)) continue;
        takeBack(car.id);
      }
    }
    const { x, z } = ctx.focus.position;
    for (const car of active) {
      const at = car.transform.current.position;
      const far = Math.hypot(at.x - x, at.z - z);
      const solid = bodies && world.isSolidAt(at.x, at.z);
      if (!car.body && solid && far < TRAFFIC.body[0]) setBody(car, true);
      else if (car.body && (!solid || far > TRAFFIC.body[1])) setBody(car, false);
      if ((step + car.id) % TRAFFIC.think === 0 && car.state === 'drive') think(car);
      if (car.state === 'drive') {
        car.gap -= (car.v - car.lead) * dt;
        car.stop -= car.v * dt;
        if (car.reverse > 0) {
          const behind = rearBlocked(car);
          car.waits = Boolean(behind?.car?.reverse); // the one behind is making room
          car.reverse = car.v < 0 && behind && !car.waits ? 0 : Math.max(0, car.reverse - Math.max(0, -car.v) * dt - dt * 0.2); // exactly 0 at the end: others ask whether it is
        } else if (car.hold > 0) car.hold -= dt;
        if (car.ignoreFor > 0 && (car.ignoreFor -= dt) <= 0) car.ignore = null;
        if (car.body) drive(car, dt);
        else guide(car, dt);
        // Somebody jumps out in front of it.
        if (car.push < -6.5 && car.v > 4 && car.blocker && !car.blocker.car) sound(car, 0.7, 'close');
      } else if (car.state === 'hunt') {
        if (car.body) hunter(car, dt);
        else if (!traffic.rejoin(car)) stun(car, 4);
      } else {
        car.wait -= dt;
        car.v = 0;
        if (car.wait <= 0 && car.state === 'parked') setOff(car);
        else if (car.wait <= 0 && car.state === 'stunned') {
          if (!isPatrol(car)) recover(car);
          else if (car.body || comeRound(car, dt)) recover(car, [13, 0.1]);
          else continue;
        }
        if (car.state !== 'hunt' && !car.body) vehicles.guide(car.id, car.transform.current.position, car.transform.current.rotation, 0, 0);
      }
      car.honk = Math.max(0, car.honk - dt);
      car.quiet = Math.max(0, car.quiet - dt);
      car.blinkFor -= dt;
      if (car.blinkFor <= 0) car.blink = 0;
    }
    stats.thinkMs += (performance.now() - began - stats.thinkMs) * 0.02;
  };
  /** Who or what stands so close behind that it cannot back up. */
  const rearBlocked = (car) => {
    const mine = bodyOf.get(car.id);
    return others.find((body) => {
      if (body === mine) return false;
      const [dx, dz] = [body.x - mine.x, body.z - mine.z];
      const behind = -(dx * mine.dirX + dz * mine.dirZ);
      return behind > 0 && behind < car.length / 2 + body.half + 1.2 && Math.abs(dz * mine.dirX - dx * mine.dirZ) < 1.9;
    });
  };

  let owed = 0;
  const traffic = {
    /** Somebody else has the car now, until nobody looks at it. */
    release,
    takeBack,
    rules, routes, cars, active, others, stats, spots,
    get time() {
      return time;
    },
    /** @param {number} most cars of this level, 0 for none */
    setAmount(most) {
      amount = Math.min(TRAFFIC.most, most);
      if (!amount) this.clear();
      else if (!started) this.fill();
    },
    /** @param {(car: object, dt: number) => void} drive one step of a car that is in the state `hunt` */
    setHunter(drive, slow = () => Infinity) {
      hunter = drive;
      care = slow;
    },
    /** Off the lanes: from now on the hunter drives it. It needs a body. */
    pursue(car) {
      giveUp(car);
      Object.assign(car, { state: 'hunt', reverse: 0, hold: 0, ignore: null, odd: 0, turn: null, committed: false, blink: 0 });
    },
    /**
     * Stands cars across a street, where nobody can see them come: neither where they are now nor where they will be.
     * @param {object[]} chosen police cars @param {{ x: number, z: number, yaw: number }[]} places @returns {boolean} whether they stand there
     */
    block(chosen, places) {
      const room = ({ x, z }) => sight.hidden(x, z) && !others.some((body) => !chosen.some((car) => car.id === body.id) && Math.hypot(body.x - x, body.z - z) < (body.person ? 4 : 7));
      if (!places.every(room) || !chosen.every((car) => car.state === 'away' || (active.includes(car) && sight.hidden(car.transform.current.position.x, car.transform.current.position.z)))) return false;
      chosen.forEach((car, i) => {
        if (car.state !== 'away') vanish(car);
        const { x, z, yaw } = places[i];
        Object.assign(car, { kind: 'normal', driver: DRIVERS.normal, route: [], v: 0, stuck: 0, reverse: 0, hold: 0, odd: 0, turn: null, committed: false, blink: 0, blocker: null, why: '', wait: 0, yaw, state: 'block', body: false });
        car.vehicle.occupied = car.vehicle.guided = true;
        vehicles.visuals.setHidden(car.vehicle.slot, false, rng.pick(BODIES[car.vehicle.type].colors));
        active.push(car);
        vehicles.placeCar(car.id, x, rideHeight(car.vehicle.type) + (plan.terrain.road?.(x, z) ?? 0), z, yaw);
        vehicles.guide(car.id, car.transform.current.position, car.transform.current.rotation, 0, 0);
        noteCars();
      });
      return true;
    },
    /** Back to the lanes from wherever it is. @returns {boolean} false when no lane is near that goes its way */
    rejoin(car) {
      recover(car, [13, 0.1]);
      if (car.state === 'drive') return true;
      car.wait = 0;
      if (!car.hunt) stun(car, 2);
      return false;
    },
    stun,
    /**
     * A police car on its way to somebody: faster, and through red lights. null: an ordinary one again.
     * @param {{ x: number, z: number, dirX: number, dirZ: number } | null} to @param {number} [around] metres to search round it
     */
    setUrgent(car, to, around = 0) {
      car.urgent = to && { x: to.x, z: to.z, dirX: to.dirX, dirZ: to.dirZ, around };
      car.kind = to ? 'police' : 'normal';
      car.driver = DRIVERS[car.kind];
      if (to && car.state === 'drive' && car.way.piece.kind !== 'around') forgetPlan(car);
    },
    /** @param {number} count police cars among the others, never on top of them @param {{ x: number, z: number } | null} [at] where they are called to */
    setPatrols(count, at = null) {
      patrols = count;
      called = at;
    },
    /** All of them out at once, whatever the hour: for measuring. null: by the clock again. */
    setShare(value) {
      share = value;
      this.fill();
    },
    fill() {
      if (!amount) return;
      started = true;
      noteCars();
      for (let i = active.length; i < wanted(); i++) spawn(true);
    },
    clear() {
      for (const car of [...active]) vanish(car);
      started = false;
      noteCars();
    },
    /** Somebody or something else that drivers have to look out for. `body`: { x, z, dirX, dirZ, speed, half, wide, person } */
    addOther(body) {
      others.push(body);
    },
    removeOther(body) {
      const i = others.indexOf(body);
      if (i >= 0) others.splice(i, 1);
    },
    /**
     * Keep streets free, for a race. Cars on them go at once; the rest find other ways or wait at the corner.
     * @param {{ ways: Set<number>, junctions: Set<number> } | null} streets
     */
    close(streets) {
      closedWays.clear();
      closedJunctions.clear();
      if (!streets) return;
      for (const way of streets.ways) closedWays.add(way);
      for (const junction of streets.junctions) closedJunctions.add(junction);
      for (const car of [...active]) {
        const turning = car.way.piece.kind === 'turn' ? rules.turns.get(car.way.piece.id) : null;
        const inside = turning && (closedJunctions.has(turning.junction) || !isOpen(routes.wayOf(routes.laneAfter(turning.edge))));
        const here = wayHere(car);
        if (inside || (here !== null && closedWays.has(here))) vanish(car);
        else {
          car.route = [];
          if (car.goal) giveUpSpot(car);
          // Forget what lies beyond the closed junction.
          const keep = car.way.piece.kind === 'lane' ? car.way.at + 1 : car.way.at + 2;
          if (car.way.pieces.length > keep) car.way.pieces.length = keep;
          car.committed = car.way.piece.kind === 'turn';
        }
      }
    },
    /** @param {number} segment of the road network */
    isClosed: (segment) => closedWays.has(segment * 2),
    /** The streets a line of points leads along, for `close`. */
    waysOf(points) {
      const streets = { ways: new Set(), junctions: new Set() };
      for (const { x, z } of points) {
        for (const segment of segments) {
          closestOn(segment, x, z, q);
          if (q.distance < 6 && q.along > 8 && q.along < segment.length - 8) for (const side of [0, 1]) streets.ways.add(segment.id * 2 + side);
        }
        network.junctions.forEach((junction, i) => Math.hypot(junction.x - x, junction.z - z) < 14 && streets.junctions.add(i));
      }
      return streets;
    },
    /** The cars there are leave as soon as nobody looks. */
    empty(on) {
      emptied = on;
    },
    release,
    fixedUpdate: (dt) => run(dt, true),
    /** In the start menu, where nothing else moves: the same traffic without bodies. */
    idle(dt) {
      owed = Math.min(owed + dt, 0.05);
      while (owed >= 1 / 60) {
        owed -= 1 / 60;
        run(1 / 60, false);
      }
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
  return traffic;
}
