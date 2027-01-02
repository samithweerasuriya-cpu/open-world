import { nearStarts } from './near-starts.js';
import { HUNTED } from '../police/duty.js';
import { RUNS } from '../config.js';
import { streetAt } from '../ui/street-sign.js';
import { WORLD } from '../worlds/world.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { CAR_NAMES, PLACE_NAMES } from '../names.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { pointAlong } from '../roads/polyline.js';
import { CONTENT_VERSION } from '../world/city-plan.js';
import { formatPair, formatTime, NOT_KEPT, RACE_RULES, roundTime } from './race.js';

/** Results are only compared when they were made on the same streets, with the same handling and the same things to break. */
// Content 4 and 5 change scenery off the courses. Keep the records and shared links of 3.
export const RUN_RULES = `${RACE_RULES}.${CONTENT_VERSION <= 5 ? 3 : CONTENT_VERSION}`;

const less = (a, b) => a < b;
const more = (a, b) => a > b;
/** Which way is better and what is counted. The four speed traps have no start: driving past one is enough, see speed-traps.js. */
export const RUN_KINDS = {
  produce: { better: less, most: 3600, unit: 'time' },
  bay: { better: less, most: 3600, unit: 'time', boat: true },
  ferry: { better: less, most: 3600, unit: 'time', boat: true },
  cargo: { better: less, most: 3600, unit: 'time', pulls: true },
  delivery: { better: less, most: 3600, unit: 'time' },
  smash: { better: more, most: 9999, unit: 'things' },
  drift: { better: more, most: 999_999, unit: 'points', car: 'coupe' },
  tow: { better: less, most: 3600, unit: 'time', car: WORLD.workhorse },
  taxi: { better: less, most: 3600, unit: 'time', not: WORLD.workhorse },
  trapa: { better: more, most: 400, unit: 'speed' },
  trapb: { better: more, most: 400, unit: 'speed' },
  trapc: { better: more, most: 400, unit: 'speed' },
  trapd: { better: more, most: 400, unit: 'speed' },
};
/** What is strong enough for the container job. */
const PULLERS = [WORLD.harbour, WORLD.workhorse];
export const isTimed = (kind) => RUN_KINDS[kind].unit === 'time';

/** Is this something a run can end with? The save, its file and links keep nothing else. */
export const isResult = (kind, value) => Number.isFinite(value) && value > 0 && value <= RUN_KINDS[kind].most;

export const roadAt = (network, { x, z }) => {
  const lane = nearestLanePoint(network.graph, x, z);
  const { x: px, z: pz } = pointAlong(lane.edge, lane.along);
  return { x: px, z: pz };
};

/**
 * Where the activities begin and where the parcels go, the same for every visit to a city.
 * @param {{ seed: number, network: object }} plan
 * @param {{ type: string, name: string, x: number, z: number }[]} locations
 */
export function planRuns({ seed, network }, locations) {
  const rng = createRng(seed, 'runs');
  const spots = locations.filter((l) => l.type !== 'race').map((l) => ({ name: l.name, ...roadAt(network, l) }));
  const from = (type) => locations.find((l) => l.type === type);
  const begin = roadAt(network, from('grocery') ?? locations[0]);
  const stops = [];
  let here = begin;
  while (stops.length < RUNS.delivery.stops) {
    const open = spots.filter((s) => exact.hypot(s.x - here.x, s.z - here.z) > RUNS.delivery.apart && stops.every((t) => exact.hypot(s.x - t.x, s.z - t.z) > RUNS.delivery.apart) && exact.hypot(s.x - begin.x, s.z - begin.z) > RUNS.delivery.apart);
    if (open.length === 0) break;
    open.sort((a, b) => exact.hypot(a.x - here.x, a.z - here.z) - exact.hypot(b.x - here.x, b.z - here.z));
    here = open[rng.int(0, Math.min(2, open.length - 1))];
    stops.push(here);
  }
  const crowded = from('square') ?? from('diner') ?? locations[0];
  return { delivery: { start: begin, stops }, smash: { start: roadAt(network, crowded), stops: [] } };
}

/** Best results by rules, city and kind, in the save. */
export function createRunRecords(save, seed, rules = RUN_RULES) {
  const all = () => {
    const stored = save.get('runs', null);
    return stored && typeof stored === 'object' ? stored : {};
  };
  return {
    best(kind) {
      const value = all()[rules]?.[seed]?.[kind];
      return isResult(kind, value) ? value : null;
    },
    /** @returns {boolean} true when it is a new best */
    submit(kind, exactValue) {
      const value = roundTime(exactValue);
      save.sync?.(); // another tab may have a better one by now
      const best = this.best(kind);
      if (!isResult(kind, value) || (best !== null && !RUN_KINDS[kind].better(value, best))) return false;
      const runs = all();
      this.stored = save.set('runs', { ...runs, [rules]: { ...runs[rules], [seed]: { ...runs[rules]?.[seed], [kind]: value } } }) !== false;
      return true;
    },
    /** Whether the browser kept the last new best. */
    stored: true,
  };
}

/**
 * Small things to do in a car: bring parcels round against the clock, break as much as possible in a minute, slide the
 * coupe, fetch a car with the tow truck, drive a taxi. One at a time, and never during the race. Driven with dry grip like
 * the race, so that results compare.
 */
export function createSideRuns(ctx, plans) {
  const { events, input, player, entities, race, plan } = ctx;
  const startsHere = nearStarts(plans, RUNS.startReach);
  const records = createRunRecords(ctx.save, plan.seed);
  let blocked = []; // props that could not be put back yet, because somebody stands there
  let due = 0;
  let rest = 0; // seconds since the slide ended
  let fetched = 0; // the marked car's `placements`
  const runs = {
    plans,
    records,
    phase: 'idle', // idle, running, finished
    kind: null,
    time: 0,
    index: 0,
    count: 0,
    /** Points of the slide that is not over yet. */
    slide: 0,
    /** The marked car of a tow job. */
    carId: null,
    record: false,
    best: null,
    before: null, // the best result until the last finish
    vehicleId: null,
    /** Set by a challenge link: { kind, value }. */
    challenge: null,
    result: null, // the last finished one, { kind, value }
    /** The kind whose start the player stands at, or null. */
    atStart: null,
    get active() {
      return runs.phase === 'running';
    },
    get target() {
      if (!runs.active) return null;
      if (runs.kind === 'tow') return runs.onHook ? plans.tow.start : entities.get(runs.carId, 'transform').render.position;
      if (runs.kind === 'cargo') return plans.cargo.bay;
      return plans[runs.kind].stops[runs.index] ?? null;
    },
    get targetRadius() {
      return runs.kind === 'tow' && !runs.onHook ? RUNS.tow.ring : runs.kind === 'bay' ? RUNS.bay.radius - 1.2 : runs.kind === 'cargo' ? RUNS.cargo.ring : runs.kind === 'ferry' ? RUNS.ferry.radius - 1.2 : RUNS.delivery.radius - 1.2;
    },
    get onHook() {
      return runs.carId !== null && ctx.towing.state.vehicleId === runs.carId;
    },
    /** True while the player drives another car than the one it began with. */
    get wrongCar() {
      return runs.active && runs.ownCar && player.state.vehicleId !== null && player.state.vehicleId !== runs.vehicleId;
    },
    /** Whether it can only go on in the car it began with. */
    get ownCar() {
      return runs.kind !== 'smash';
    },
    /** Seconds left, or null where the clock counts up. */
    get left() {
      const { seconds } = RUNS[runs.kind] ?? {};
      return seconds ? Math.max(0, seconds - runs.time) : null;
    },
    /** What to do now, in a few words. */
    task() {
      if (runs.kind === 'smash') return `${resultText('smash', runs.count)} broken`;
      if (runs.kind === 'drift') return runs.slide > 0 ? `${resultText('drift', runs.count)}, this slide ${Math.round(runs.slide)}` : resultText('drift', runs.count);
      if (runs.kind === 'tow') return runs.onHook ? 'Bring it to the yard and stop there' : 'Back up to the marked car and hook it up';
      if (runs.kind === 'bay') return runs.index < plans.bay.stops.length - 1 ? `Round ${runs.target.name} of ${plans.bay.stops.length - 1}` : 'Back to the start';
      if (runs.kind === 'cargo') return `${runs.index} of ${plans.cargo.boxes.length} containers in the yellow bay: push them, or pull with ${input.label('hook')}`;
      if (runs.kind === 'ferry') return `Crate ${runs.index + 1} of ${plans.ferry.stops.length} to ${runs.target.name}: stop there`;
      if (runs.kind === 'taxi') return `Passenger ${(runs.index >> 1) + 1} of ${plans.taxi.stops.length / 2}: stop ${runs.index % 2 ? 'at' : 'for them at'} ${runs.target.name}`;
      return `Parcel ${runs.index + 1} of ${plans[runs.kind].stops.length} to ${runs.target.name}: stop there`;
    },
    /** Why this car will not do, or ''. */
    refusal(kind) {
      if (ctx.police?.hunting) return HUNTED;
      const { car, not, boat, pulls } = RUN_KINDS[kind];
      if (boat) return '';
      const { type } = entities.get(player.state.vehicleId, 'vehicle');
      if (pulls && !PULLERS.includes(type)) return `${PLACE_NAMES[kind]} needs the ${PULLERS.map((id) => CAR_NAMES[id]).join(' or the ')}`;
      if (car && type !== car) return `${PLACE_NAMES[kind]} needs the ${CAR_NAMES[car]}${where(car)}`;
      return kind === 'taxi' && type === WORLD.bike.type ? `The ${CAR_NAMES[type]} has no room for ${PLACE_NAMES[kind]}` : not === type ? `The ${CAR_NAMES[not]} has no room for ${PLACE_NAMES[kind]}` : '';
    },
    begin(kind) {
      if (kind === 'tow' && !findCar()) return void ctx.hud.toast('The car of this job is not there now. Try again later.');
      Object.assign(runs, { phase: 'running', kind, time: 0, index: 0, count: 0, slide: 0, record: false, best: records.best(kind), vehicleId: player.state.vehicleId });
      if (race.phase === 'finished') race.stop();
      if (kind === 'smash') {
        // Everybody begins with a whole street, or two tries would not compare.
        ctx.hud.flash();
        blocked = ctx.world.propBodies.restore();
        due = 0;
      }
      events.emit('run_started', { kind, vehicleId: runs.vehicleId });
    },
    /** @param {string} [why] */
    quit(why = 'Stopped') {
      if (runs.active) ctx.hud.toast(why, 4);
      runs.stop();
    },
    stop() {
      Object.assign(runs, { phase: 'idle', kind: null, vehicleId: null, carId: null });
    },
    finish(value) {
      const { kind } = runs;
      runs.phase = 'finished';
      runs.before = records.best(kind);
      runs.record = records.submit(kind, value);
      if (runs.record && !records.stored) ctx.hud.toast(NOT_KEPT, 6);
      runs.best = records.best(kind);
      runs.time = 0; // from now on, how long the result is shown
      runs.result = value > 0 ? { kind, value } : runs.result;
      events.emit('run_finished', { kind, value, best: runs.best, record: runs.record });
    },
    fixedUpdate(dt) {
      const { vehicleId } = player.state;
      const { x, z } = ctx.focus.position;
      runs.atStart = null;
      ctx.traffic?.empty(runs.active);
      if (race.active) {
        if (runs.phase !== 'idle') runs.stop();
        return;
      }
      if (!runs.active && !ctx.garage?.claims) for (const kind of startsHere(x, z)) {
        const { start } = plans[kind];
        if (!race.atStart && exact.hypot(x - start.x, z - start.z) < RUNS.startReach) runs.atStart = kind;
      }
      if (runs.active && race.phase === 'idle' && input.wasPressed('restart_race')) return runs.quit(); // on foot too
      if ((vehicleId !== null || afloatAt(runs.atStart)) && runs.atStart && input.wasPressed('start_race') && !runs.refusal(runs.atStart)) return runs.begin(runs.atStart);
      if (runs.phase === 'finished') {
        const { start } = plans[runs.kind];
        runs.time += dt;
        if (runs.time > RUNS.shown && exact.hypot(x - start.x, z - start.z) > RUNS.startReach) runs.stop();
        return;
      }
      if (!runs.active) return;
      runs.time += dt;
      if (runs.kind === 'smash') {
        if (blocked.length && (due += dt) >= RUNS.tidyEvery) {
          due = 0;
          blocked = ctx.world.propBodies.restore(blocked);
        }
        if (runs.time >= RUNS.smash.seconds) runs.finish(runs.count);
        return;
      }
      if (runs.kind === 'drift') return slideOn(dt);
      if (runs.time >= RUN_KINDS[runs.kind].most) {
        ctx.hud.toast((runs.kind === 'delivery' || runs.kind === 'produce') ? 'Time is up: the parcels went back' : 'Time is up');
        return runs.stop();
      }
      if (runs.kind === 'tow') return tow();
      const { target } = runs;
      if (runs.kind === 'cargo') {
        // Out of the bay again is out: only what stands there counts.
        const count = ctx.cargo.inBay();
        if (count > runs.index) events.emit('run_step', { kind: 'cargo', step: count });
        runs.index = count;
        if (count === plans.cargo.boxes.length) runs.finish(roundTime(runs.time));
        return;
      }
      if (runs.kind === 'ferry') return ctx.boats.ride && Math.abs(ctx.boats.speed) < RUNS.ferry.slow ? roundBuoy(target, exact.hypot(x - target.x, z - target.z)) : undefined;
      if (runs.kind === 'bay') return ctx.boats.ride ? roundBuoy(target, exact.hypot(x - target.x, z - target.z)) : undefined;
      if (vehicleId !== runs.vehicleId || exact.hypot(x - target.x, z - target.z) > RUNS.delivery.radius) return;
      if (Math.abs(entities.get(vehicleId, 'vehicle').speed) > RUNS[runs.kind].slow) return;
      runs.index += 1;
      if (runs.index < plans[runs.kind].stops.length) {
        events.emit('run_step', { kind: runs.kind, step: runs.index });
        ctx.hud.toast((runs.kind === 'delivery' || runs.kind === 'produce') ? `Delivered. Next: ${runs.target.name}` : runs.index % 2 ? `To ${runs.target.name}, please` : `Thank you. The next one waits at ${runs.target.name}`);
        return;
      }
      const value = roundTime(runs.time);
      runs.index -= 1;
      runs.finish(value);
    },
    /** What the prompt at the bottom of the screen should say, or ''. */
    prompt() {
      const { atStart: kind } = runs;
      if (!kind || runs.active) return '';
      if (ctx.police?.hunting) return HUNTED;
      const { car } = RUN_KINDS[kind];
      if (RUN_KINDS[kind].boat && !afloatAt(kind)) return '';
      if (player.state.vehicleId === null && !afloatAt(kind)) return `Bring ${car ? `the ${CAR_NAMES[car]}${where(car)}` : 'a car'} here: ${PLACE_NAMES[kind].toLowerCase()}`;
      const refusal = runs.refusal(kind);
      if (refusal) return refusal;
      const best = records.best(kind);
      return `${input.label('start_race')}  ${PLACE_NAMES[kind]}${best === null ? '' : `   best ${resultText(kind, best)}`}`;
    },
  };
  /** Is this one driven in the boat, and the player in it? */
  function afloatAt(kind) {
    return Boolean(kind && RUN_KINDS[kind].boat && ctx.boats?.ride);
  }
  /** A buoy counts as soon as the boat is close. */
  function roundBuoy(target, far) {
    const { kind } = runs;
    if (far > RUNS[kind].radius) return;
    runs.index += 1;
    if (runs.index < plans[kind].stops.length) {
      events.emit('run_step', { kind, step: runs.index });
      if (kind === 'ferry') ctx.hud.toast(`Unloaded. Next: ${runs.target.name}`);
      return;
    }
    const value = roundTime(runs.time);
    runs.index -= 1;
    runs.finish(value);
  }
  /** The street the tow truck stands in: there is only one, and somebody new to the city has not seen it. */
  function where(type) {
    if (type !== WORLD.workhorse) return '';
    for (const [id, vehicle] of entities.all('vehicle')) {
      if (vehicle.type !== type) continue;
      const { x, z } = entities.get(id, 'transform').current.position;
      const street = streetAt(ctx.plan.network, x, z);
      return street ? ` from ${street}` : '';
    }
    return '';
  }
  /** The car of the tow job, back where it is parked. @returns {boolean} */
  function findCar() {
    for (const spot of plans.tow.cars) {
      for (const [id, vehicle] of entities.all('vehicle')) {
        if (vehicle.home?.x !== spot.x || vehicle.home.z !== spot.z || vehicle.type === WORLD.workhorse || vehicle.away || id === player.state.vehicleId) continue;
        if (ctx.towing.state.vehicleId === id) ctx.towing.release();
        ctx.vehicles.returnHome(id);
        runs.carId = id;
        fetched = vehicle.placements;
        return true;
      }
    }
    return false;
  }
  function tow() {
    const vehicle = entities.get(runs.carId, 'vehicle');
    const { x, y, z } = entities.get(runs.carId, 'transform').current.position;
    if (vehicle.placements !== fetched || plan.terrain.waterDepth(x, y - 0.5, z) > RUNS.tow.deep) return runs.quit('The car of this job is gone: that ends it');
    const { start } = plans.tow;
    if (runs.onHook && exact.hypot(x - start.x, z - start.z) < RUNS.tow.radius && Math.abs(vehicle.speed) < RUNS.tow.slow) runs.finish(runs.time);
    return undefined;
  }
  /** Sideways and fast is worth points. A slide counts when it ends well; whoever hits something loses it. */
  function slideOn(dt) {
    const car = player.state.vehicleId === runs.vehicleId ? ctx.vehicles.carOf(runs.vehicleId) : null;
    const { least, most, pace, worth, keep, seconds } = RUNS.drift;
    if (car && car.slip > least && car.slip < most && car.pace > pace) {
      runs.slide += car.slip * car.pace * worth * dt;
      rest = 0;
    } else if (runs.slide > 0 && (rest += dt) > keep) bank();
    if (runs.time < seconds) return;
    bank();
    runs.finish(runs.count);
  }
  function bank() {
    const points = Math.round(runs.slide);
    runs.slide = 0;
    if (points < RUNS.drift.small) return; // only a corner
    runs.count += points;
    events.emit('run_step', { kind: 'drift', step: runs.count });
  }
  events.on('vehicle_collided', ({ vehicleId, impulse }) => {
    if (!runs.active || runs.kind !== 'drift' || vehicleId !== runs.vehicleId || impulse < RUNS.drift.crash || runs.slide < RUNS.drift.small) return;
    runs.slide = 0;
    ctx.hud.toast('Hit something: that slide is lost');
  });
  events.on('prop_hit', ({ vehicleId }) => {
    if (runs.active && runs.kind === 'smash' && vehicleId !== null && vehicleId === player.state.vehicleId) {
      runs.count += 1;
      events.emit('run_step', { kind: 'smash', step: runs.count });
    }
  });
  events.on('vehicle_entered', () => {
    if (runs.wrongCar) ctx.hud.toast(`${(runs.kind === 'delivery' || runs.kind === 'produce') ? 'The parcels are in' : 'This only counts in'} the other car: ${CAR_NAMES[entities.get(runs.vehicleId, 'vehicle').type]}`);
  });
  events.on('player_knocked_out', () => runs.stop());
  return runs;
}

/** 83.4 seconds as 1:23.4, a count as "31 things". */
export function resultText(kind, value) {
  const { unit } = RUN_KINDS[kind];
  if (unit === 'things') return `${value} ${value === 1 ? 'thing' : 'things'}`;
  if (unit === 'points') return `${value} points`;
  if (unit === 'speed') return `${value} km/h`;
  return formatTime(value);
}

/** A result and the one to beat, told apart when they are close. @returns {[string, string]} */
export const resultPair = (kind, a, b) => (isTimed(kind) ? formatPair(a, b) : [resultText(kind, a), resultText(kind, b)]);

const CHALLENGES = {
  ferry: (aim) => `take the crates across the channel in under ${aim}`,
  cargo: (aim) => `move the containers in under ${aim}`,
  bay: (aim) => `take the motorboat round the buoys in under ${aim}`,
  produce: (aim) => `finish the farm deliveries in under ${aim}`,
  delivery: (aim) => `deliver the parcels in under ${aim}`,
  smash: (aim) => `break more than ${aim} in ${RUNS.smash.seconds} seconds`,
  drift: (aim) => `slide for more than ${aim} in ${RUNS.drift.seconds} seconds`,
  tow: (aim) => `fetch the marked car in under ${aim}`,
  taxi: (aim) => `drive the three passengers in under ${aim}`,
};
/** @param {{ kind: string, value: number }} challenge */
export const challengeText = ({ kind, value }) => (CHALLENGES[kind] ?? ((aim) => `pass ${PLACE_NAMES[kind]} at more than ${aim}`))(resultText(kind, value));
