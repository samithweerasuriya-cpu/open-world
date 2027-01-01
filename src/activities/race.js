import { nearStarts } from './near-starts.js';
import { HUNTED } from '../police/duty.js';
import { RACE } from '../config.js';
import { yawOf } from '../core/transform.js';
import { CAR_NAMES, COURSE_NAMES } from '../names.js';
import { LAYOUT_VERSION } from '../roads/road-network.js';
import { HANDLING_VERSION } from '../vehicles/handling.js';
import { rideHeight } from '../vehicles/car-physics.js';

/** Times are only compared when they were driven on the same streets, with the same handling. */
export const RACE_RULES = `${LAYOUT_VERSION}.${HANDLING_VERSION}`;

/** What a best time and a ghost are kept under: the car, with the course before it on every course but the first. */
export const recordKey = (course, car) => (course === 'loop' ? car : `${course}-${car}`);
const KEY = new RegExp(`^(?:(?:${Object.keys(COURSE_NAMES).join('|')})-)?[a-z]{1,30}$`);
/** Is this a name `recordKey` could have made? */
export const isRecordKey = (key) => typeof key === 'string' && KEY.test(key);

/** Best times by rules, city seed and car type, kept in the save. */
export function createRecords(save, seed, rules = RACE_RULES) {
  const all = () => {
    const stored = save.get('races', null);
    return stored && typeof stored === 'object' ? stored : {};
  };
  return {
    best(car) {
      const time = all()[rules]?.[seed]?.[car];
      return Number.isFinite(time) && time > 0 ? time : null;
    },
    /** @returns {boolean} true when it is a new best */
    submit(car, exactTime) {
      const time = roundTime(exactTime);
      save.sync?.(); // another tab may have a better one by now
      const best = this.best(car);
      if (best !== null && best <= time) return false;
      const races = all();
      this.stored = save.set('races', { ...races, [rules]: { ...races[rules], [seed]: { ...races[rules]?.[seed], [car]: time } } }) !== false;
      return true;
    },
    /** Whether the browser kept the last new best. */
    stored: true,
  };
}

/** Times count in milliseconds, wherever they are compared, stored or shown. */
export const roundTime = (seconds) => Math.round(seconds * 1000) / 1000;

export const NOT_KEPT = 'New best, but this browser could not store it: it is gone when the page closes';

/** Two times side by side: with thousandths when they would look the same without. @returns {[string, string]} */
export function formatPair(a, b) {
  const texts = [formatTime(a), formatTime(b)];
  return texts[0] === texts[1] ? [withThousandths(a), withThousandths(b)] : texts;
}
function withThousandths(seconds) {
  const thousandths = Math.round(seconds * 1000);
  return `${Math.floor(thousandths / 60000)}:${String(Math.floor(thousandths / 1000) % 60).padStart(2, '0')}.${String(thousandths % 1000).padStart(3, '0')}`;
}

/** 83.4 seconds as 1:23.4 */
export function formatTime(seconds) {
  const tenths = Math.floor(seconds * 10 + 1e-6);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
}

/**
 * Timed loop. Phases: idle, countdown, running, finished. R works as usual in a race: it
 * costs time and nothing else. Getting out does not stop the clock, but only the car that
 * started can pass checkpoints.
 */
export function createRace(ctx, courses) {
  const { events, input, vehicles, player, entities, plan } = ctx;
  const startsHere = nearStarts(courses, RACE.startReach);
  const records = createRecords(ctx.save, plan.seed);
  const race = {
    courses,
    /** The course of this race, or of the start the player was at last. */
    courseId: 'loop',
    get course() {
      return courses[race.courseId];
    },
    records,
    /** The best time on this course. */
    bestOf(car) {
      return records.best(recordKey(race.courseId, car));
    },
    phase: 'idle',
    time: 0,
    index: 0,
    countdown: 0,
    vehicleId: null,
    car: null,
    best: null,
    before: null, // the best time until the last finish
    record: false,
    runs: 0, // starts so far
    /** Set by a challenge link: { course, car, time }. */
    challenge: null,
    result: null, // the last finished race, { course, car, time }
    get active() {
      return race.phase === 'countdown' || race.phase === 'running';
    },
    get target() {
      return race.active ? race.course.checkpoints[race.index] : null;
    },
    /** True when the player is at the start line. */
    atStart: false,

    /** Take the car of the challenge, wherever one stands, and start. */
    accept() {
      if (ctx.police?.hunting) return void ctx.hud.toast(HUNTED);
      const { course, car } = race.challenge;
      race.courseId = course;
      const own = player.state.vehicleId;
      if (own !== null && entities.get(own, 'vehicle').type === car) race.vehicleId = own;
      else {
        const waiting = ctx.owned?.waiting.find(([, v]) => v.type === car);
        race.vehicleId = vehicles.forChallenge(car);
        if (race.vehicleId === null && waiting) race.vehicleId = ctx.owned.takeOut(waiting[0], race.course.start);
        if (race.vehicleId === null) return void ctx.hud.toast('That car is unavailable in this city.');
        if (entities.get(race.vehicleId, 'vehicle').needsRepair) {
          ctx.navigation.set(578, -310);
          return void ctx.hud.toast('Repair the car in the barn first. Its location is on your map.', 6);
        }
      }
      race.phase = 'finished'; // so that `begin` takes that car
      race.begin();
    },
    begin() {
      if (ctx.police?.hunting) return void ctx.hud.toast(HUNTED);
      ctx.runs?.stop();
      const { start, points } = race.course;
      const id = race.active || race.phase === 'finished' ? race.vehicleId : player.state.vehicleId;
      if (id === null) return;
      if (player.state.vehicleId !== id) {
        if (player.state.vehicleId !== null) player.exitCar();
        ctx.world.preload(start.x, start.z);
        placeOnLine(id);
        vehicles.ensureBody(id);
        player.enterCar(id);
      } else placeOnLine(id);
      const { type } = entities.get(id, 'vehicle');
      const yaw = yawOf(start.dirX, start.dirZ);
      ctx.cameraRig.face(yaw);
      ctx.hud.flash();
      ctx.traffic?.close(ctx.traffic.waysOf(points));
      vehicles.holdStill(RACE.countdown);
      Object.assign(race, {
        runs: race.runs + 1, phase: 'countdown', time: 0, index: 0, countdown: RACE.countdown, vehicleId: id, car: type, best: race.bestOf(type), record: false,
      });
    },
    /** @param {string} [why] */
    quit(why = 'Race ended') {
      if (race.active) ctx.hud.toast(why, 4);
      race.stop();
    },
    /** End it without a message. */
    stop() {
      vehicles.holdStill(0);
      ctx.traffic?.close(null);
      race.phase = 'idle';
      race.vehicleId = null;
    },

    fixedUpdate(dt) {
      const { vehicleId } = player.state;
      const { x, z } = ctx.focus.position;
      race.atStart = false;
      if (!race.active) {
        for (const id of startsHere(x, z)) {
          if (Math.hypot(x - courses[id].start.x, z - courses[id].start.z) >= RACE.startReach) continue;
          race.atStart = true;
          if (id !== race.courseId) race.phase = 'idle'; // the result of another course has been read
          race.courseId = id;
        }
      }
      const { start, checkpoints } = race.course;
      if (race.phase !== 'idle' && input.wasPressed('restart_race')) return race.begin();
      if (race.atStart && vehicleId !== null && input.wasPressed('start_race')) {
        if (!ctx.police?.hunting) race.phase = 'idle';
        return race.begin();
      }
      if (race.phase === 'finished' && Math.hypot(x - start.x, z - start.z) > 60) race.phase = 'idle';
      if (race.phase === 'countdown') {
        race.countdown -= dt;
        if (vehicleId !== race.vehicleId) return race.quit();
        if (race.countdown <= 0) {
          race.phase = 'running';
          events.emit('race_started', { vehicleId: race.vehicleId, car: race.car, seed: plan.seed, course: race.courseId });
        }
        return undefined;
      }
      if (race.phase !== 'running') return undefined;
      race.time += dt;
      const target = checkpoints[race.index];
      const p = entities.get(race.vehicleId, 'transform').current.position;
      if (vehicleId !== race.vehicleId || Math.hypot(p.x - target.x, p.z - target.z) > target.radius) return undefined;
      race.index += 1;
      const state = { vehicleId: race.vehicleId, course: race.courseId, car: race.car, time: race.time, checkpoint: race.index, checkpoints: checkpoints.length };
      if (race.index < checkpoints.length) {
        events.emit('race_checkpoint_passed', state);
        return undefined;
      }
      race.index = checkpoints.length - 1;
      race.phase = 'finished';
      race.time = roundTime(race.time);
      race.before = race.bestOf(race.car);
      ctx.traffic?.close(null);
      race.record = records.submit(recordKey(race.courseId, race.car), race.time);
      race.best = race.bestOf(race.car);
      race.result = { course: race.courseId, car: race.car, time: race.time };
      if (race.record && !records.stored) ctx.hud.toast(NOT_KEPT, 6);
      events.emit('race_finished', { ...state, time: race.time, best: race.best, record: race.record });
      return undefined;
    },

    /** What the prompt at the bottom of the screen should say, or ''. */
    prompt() {
      if (!race.atStart || race.phase === 'finished') return '';
      if (ctx.police?.hunting) return HUNTED;
      if (player.state.vehicleId === null) return `Bring a car here to start ${COURSE_NAMES[race.courseId]}`;
      const { type } = entities.get(player.state.vehicleId, 'vehicle');
      const best = race.bestOf(type);
      return `${input.label('start_race')}  Start ${COURSE_NAMES[race.courseId]}${best === null ? '' : `   ${CAR_NAMES[type]} best ${formatTime(best)}`}`;
    },
  };

  function placeOnLine(id) {
    const { start } = race.course;
    // Move anything parked across the line out of the way.
    for (const [other] of entities.all('vehicle')) {
      const p = entities.get(other, 'transform').current.position;
      if (other !== id && Math.hypot(p.x - start.x, p.z - start.z) < 6) vehicles.returnHome(other);
    }
    vehicles.placeCar(id, start.x, rideHeight(entities.get(id, 'vehicle').type) + 0.1, start.z, yawOf(start.dirX, start.dirZ));
  }
  return race;
}
