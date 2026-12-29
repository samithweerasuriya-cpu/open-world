import { RUNS } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { CAR_NAMES, PLACE_NAMES } from '../names.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { pointAlong } from '../roads/polyline.js';
import { CONTENT_VERSION } from '../world/city-plan.js';
import { formatPair, formatTime, NOT_KEPT, RACE_RULES, roundTime } from './race.js';

/** Results are only compared when they were made on the same streets, with the same handling and the same things to break. */
export const RUN_RULES = `${RACE_RULES}.${CONTENT_VERSION}`;

/** Which way is better: a delivery round is timed, breaking things is counted. */
export const RUN_KINDS = { delivery: { better: (a, b) => a < b, most: 3600 }, smash: { better: (a, b) => a > b, most: 9999 } };

/** Is this something a run can end with? The save, its file and links keep nothing else. */
export const isResult = (kind, value) => Number.isFinite(value) && value > 0 && value <= RUN_KINDS[kind].most;

const roadAt = (network, { x, z }) => {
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
 * Two small things to do in any car: bring parcels round against the clock, and break as much as possible in a
 * minute. One at a time, and never during the race. Driven with dry grip like the race, so that results compare.
 */
export function createSideRuns(ctx, plans) {
  const { events, input, player, entities, race, plan } = ctx;
  const records = createRunRecords(ctx.save, plan.seed);
  let blocked = []; // props that could not be put back yet, because somebody stands there
  let due = 0;
  const runs = {
    plans,
    records,
    phase: 'idle', // idle, running, finished
    kind: null,
    time: 0,
    index: 0,
    count: 0,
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
      return runs.active ? plans[runs.kind].stops[runs.index] ?? null : null;
    },
    /** True while the player drives another car than the one the round began with: parcels need that one. */
    get wrongCar() {
      return runs.active && runs.kind === 'delivery' && player.state.vehicleId !== null && player.state.vehicleId !== runs.vehicleId;
    },
    get left() {
      return Math.max(0, RUNS.smash.seconds - runs.time);
    },
    begin(kind) {
      Object.assign(runs, { phase: 'running', kind, time: 0, index: 0, count: 0, record: false, best: records.best(kind), vehicleId: player.state.vehicleId });
      if (race.phase === 'finished') race.stop();
      if (kind === 'smash') {
        // Everybody begins with a whole street, or two tries would not compare.
        ctx.hud.flash();
        blocked = ctx.world.propBodies.restore();
        due = 0;
      }
      events.emit('run_started', { kind, vehicleId: runs.vehicleId });
    },
    quit() {
      if (runs.active) ctx.hud.toast('Stopped');
      runs.stop();
    },
    stop() {
      Object.assign(runs, { phase: 'idle', kind: null, vehicleId: null });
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
      if (!runs.active) for (const kind in plans) {
        const { start } = plans[kind];
        if (!race.atStart && exact.hypot(x - start.x, z - start.z) < RUNS.startReach) runs.atStart = kind;
      }
      if (runs.active && race.phase === 'idle' && input.wasPressed('restart_race')) return runs.quit(); // on foot too
      if (vehicleId !== null && runs.atStart && input.wasPressed('start_race')) return runs.begin(runs.atStart);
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
      if (runs.time >= RUN_KINDS.delivery.most) {
        ctx.hud.toast('Time is up: the parcels went back');
        return runs.stop();
      }
      const { target } = runs;
      if (vehicleId !== runs.vehicleId || exact.hypot(x - target.x, z - target.z) > RUNS.delivery.radius) return;
      if (Math.abs(entities.get(vehicleId, 'vehicle').speed) > RUNS.delivery.slow) return;
      runs.index += 1;
      if (runs.index < plans.delivery.stops.length) {
        events.emit('run_step', { kind: runs.kind, step: runs.index });
        ctx.hud.toast(`Delivered. Next: ${runs.target.name}`);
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
      if (player.state.vehicleId === null) return `Bring a car here: ${PLACE_NAMES[kind].toLowerCase()}`;
      const best = records.best(kind);
      return `${input.label('start_race')}  ${PLACE_NAMES[kind]}${best === null ? '' : `   best ${resultText(kind, best)}`}`;
    },
  };
  events.on('prop_hit', ({ vehicleId }) => {
    if (runs.active && runs.kind === 'smash' && vehicleId !== null && vehicleId === player.state.vehicleId) {
      runs.count += 1;
      events.emit('run_step', { kind: 'smash', step: runs.count });
    }
  });
  events.on('vehicle_entered', () => {
    if (runs.wrongCar) ctx.hud.toast(`The parcels are in the other car: ${CAR_NAMES[entities.get(runs.vehicleId, 'vehicle').type]}`);
  });
  events.on('player_knocked_out', () => runs.stop());
  return runs;
}

/** 83.4 seconds as 1:23.4, a count as "31 things". */
export function resultText(kind, value) {
  if (kind === 'smash') return `${value} ${value === 1 ? 'thing' : 'things'}`;
  return formatTime(value);
}

/** A result and the one to beat, told apart when they are close. @returns {[string, string]} */
export const resultPair = (kind, a, b) => (kind === 'smash' ? [resultText(kind, a), resultText(kind, b)] : formatPair(a, b));

/** @param {{ kind: string, value: number }} challenge */
export const challengeText = ({ kind, value }) => (kind === 'smash' ? `break more than ${resultText(kind, value)} in ${RUNS.smash.seconds} seconds` : `deliver the parcels in under ${resultText(kind, value)}`);
