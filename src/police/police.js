import { POLICE } from '../config.js';
import { createWanted } from './wanted.js';

/** What the police do now, and what can follow. Everything can also end at once, see `end`. */
export const PHASES = {
  clear: ['report', 'chase', 'search'],
  report: ['clear', 'chase', 'search', 'cooling'], // somebody is on the phone
  chase: ['search', 'arrest', 'clear'], // a police car sees the player
  search: ['chase', 'cooling', 'arrest', 'clear'], // they know where the player was
  cooling: ['chase', 'search', 'report', 'clear'], // nobody looks any more, the level falls step by step
  arrest: ['clear'],
};

/**
 * The one state of the police. Other parts read it or send it what they know, with `calls`, `hear`, `see` and `end`; none of them changes
 * it directly. It moves on only in physics steps, so nothing happens while the game stands still.
 */
export function createPolice(ctx) {
  const { events } = ctx;
  const wanted = createWanted();
  let phase = 'clear';
  let since = 0; // seconds in this phase
  let calling = 0; // people on the phone
  let outside = false; // the player has left the search area
  let lastSeen = null; // { x, z, dirX, dirZ, speed, car, at, seconds }: all that the police know
  let now = 0; // seconds; every observation has the time when it was made
  let ended = -1; // when everything last ended at once
  const endings = [];

  const area = { x: 0, z: 0, r: 0 };
  const tellLevel = (before, reason) => {
    if (wanted.level !== before) events.emit('wanted_level_changed', { level: wanted.level, before, reason });
  };
  const go = (next, reason) => {
    if (next === phase) return;
    if (!PHASES[phase].includes(next)) throw new Error(`police: ${phase} cannot become ${next}`);
    const before = phase;
    phase = next;
    since = 0;
    events.emit('police_phase_changed', { phase, before, level: wanted.level, reason });
  };
  const note = ({ x, z, dirX = 0, dirZ = 0, speed = 0, car = null, at = now }) => {
    lastSeen = { x, z, dirX, dirZ, speed, car, at, seconds: now - at };
  };
  const quiet = (reason) => {
    const before = wanted.level;
    wanted.clear();
    lastSeen = null;
    go('clear', reason);
    tellLevel(before, reason);
    if (calling > 0) go('report', 'call');
  };

  const police = {
    /** False with the setting off, and while a race or a small activity runs: nothing counts then. */
    enabled: true,
    /** What somebody who sees the player now can tell: the direction, and the car. */
    look: () => ({ dirX: 0, dirZ: 0, car: null }),
    get phase() {
      return phase;
    },
    get level() {
      return wanted.level;
    },
    /** What they know of the player: the last place, direction and car, and how many seconds ago. Not where the player is. */
    get lastSeen() {
      return lastSeen;
    },
    /** Where they look for the player, smaller with time, or null. */
    get area() {
      if (phase !== 'search') return null;
      const { from, least } = POLICE.area;
      area.x = lastSeen.x;
      area.z = lastSeen.z;
      area.r = from[wanted.level - 1] * (1 - (1 - least) * Math.min(1, since / POLICE.search[wanted.level - 1]));
      return area;
    },
    /** @param {boolean} away whether the player is outside that area */
    leaves(away) {
      outside = away;
    },
    /** They have no idea any more whom to look for, as after a respray. */
    lose(reason) {
      if (phase === 'search') go('cooling', reason);
    },
    get seconds() {
      return since;
    },
    /** The clock of all observations, in seconds. */
    get now() {
      return now;
    },
    /** True while the player is hunted: activities cannot start then. */
    get hunting() {
      return phase === 'chase' || phase === 'search' || phase === 'arrest';
    },
    /** @param {number} people how many are on the phone now */
    calls(people) {
      if (!police.enabled) return;
      calling = people;
      if (people > 0 && (phase === 'clear' || phase === 'cooling')) go('report', 'call');
      else if (people === 0 && phase === 'report') {
        go(wanted.level ? 'cooling' : 'clear', 'call stopped');
      }
    },
    /**
     * A crime is known. One that happened before the player was last seen raises the level, but tells nothing new about where they are.
     * @param {{ crime: string, x: number, z: number, dirX?: number, dirZ?: number, car?: object, at?: number }} report at: when it happened, on the clock `now`
     * @param {boolean} seen by the police themselves
     */
    hear(report, seen = false) {
      const { at = now } = report;
      if (phase === 'arrest' || !police.enabled || at < ended) return;
      const before = wanted.level;
      wanted.add(report.crime);
      events.emit('crime_reported', { crime: report.crime, byPolice: seen, position: { x: report.x, y: 0, z: report.z } });
      if (lastSeen && at < lastSeen.at) return void tellLevel(before, report.crime);
      note(report);
      if (seen || phase !== 'chase') since = 0;
      if (phase !== 'chase') go(seen ? 'chase' : 'search', report.crime);
      tellLevel(before, report.crime);
    },
    /** A police car sees the player. */
    see(place) {
      if (!wanted.level || phase === 'arrest' || phase === 'clear') return;
      note(place);
      go('chase', 'seen');
      since = 0;
    },
    arrest() {
      if (phase === 'chase' || phase === 'search') go('arrest', 'caught');
    },
    /** Everything is over at once. @param {string} reason 'arrest' | 'knockout' | 'activity' | 'off' */
    end(reason) {
      calling = 0;
      ended = now;
      for (const forget of endings) forget();
      if (phase !== 'clear' || wanted.level) quiet(reason);
    },
    /** @param {() => void} forget called at each such end, for whatever somebody else still knows */
    whenEnded(forget) {
      endings.push(forget);
    },
    fixedUpdate(dt) {
      now += dt;
      since += phase === 'search' && outside ? 2 * dt : dt;
      if (lastSeen) lastSeen.seconds += dt;
      if (phase === 'chase' && since > POLICE.lost) go('search', 'lost');
      else if (phase === 'search' && since > POLICE.search[wanted.level - 1]) go('cooling', 'not found');
      else if (phase === 'cooling' && since > POLICE.cool) {
        const before = wanted.level;
        wanted.lower();
        since = 0;
        tellLevel(before, 'time');
        if (!wanted.level) quiet('time');
      }
    },
  };
  events.on('player_knocked_out', () => police.end('knockout'));
  return police;
}
