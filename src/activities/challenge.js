import { CAR_NAMES, COURSE_NAMES } from '../names.js';
import { WORLD } from '../worlds/world.js';
import { RACE_RULES, recordKey } from './race.js';
import { isTimed, RUN_KINDS, RUN_RULES } from './side-runs.js';

/**
 * A challenge is an address: ?seed=7&race=coupe-83400-2-1, which is the city, the car, the time to beat in
 * milliseconds, and the versions of the streets and the handling it was driven with. It comes from a stranger,
 * so anything that does not fit exactly is ignored.
 */
/** Every course but the first has its name in front: ?race=short-coupe-41200-2-1. */
const FORM = /^(?:([a-z]{1,20})-)?([a-z]{1,20})-(\d{4,7})-(\d{1,4})-(\d{1,4})$/;
/** The small activities: ?seed=7&run=smash-23-2-1-1, a number, or thousandths of a second for what is timed. The last number is the version of the buildings and props. */
const RUN_FORM = /^([a-z]{1,20})-(\d{1,7})-(\d{1,4})-(\d{1,4})(?:-(\d{1,4}))?$/;
const SEED = /^-?\d{1,9}$/;
const TIME = { least: 20_000, most: 3_600_000 }; // milliseconds

/** @returns {string} the whole address, with nothing of the player's own settings in it */
export function challengeLink({ seed, course = 'loop', car, time }, base = window.location.href) {
  const url = new URL('./', base);
  url.search = `?seed=${seed}&race=${recordKey(course, car)}-${Math.round(time * 1000)}-${RACE_RULES.replace('.', '-')}`;
  return url.href;
}

/**
 * @param {string} search of an address
 * @returns {{ course: string, car: string, time: number, seed: number, current: boolean } | null} current: false when it was driven on
 *   other streets or with other handling, so its time means nothing here
 */
export function readChallenge(search) {
  const params = new URLSearchParams(search);
  const [, course = 'loop', car, ms, layout, handling] = FORM.exec(params.get('race') ?? '') ?? [];
  const seed = params.get('seed') ?? '1';
  if (!car || !SEED.test(seed) || Number(seed) === 0 || !Object.hasOwn(CAR_NAMES, car) || car === WORLD.patrol || !Object.hasOwn(COURSE_NAMES, course)) return null;
  if (Number(ms) < TIME.least || Number(ms) > TIME.most) return null;
  return { course, car, time: Number(ms) / 1000, seed: Number(seed), current: `${Number(layout)}.${Number(handling)}` === RACE_RULES };
}

/** @param {{ seed: number, kind: string, value: number }} run @returns {string} */
export function runLink({ seed, kind, value }, base = window.location.href) {
  const url = new URL('./', base);
  url.search = `?seed=${seed}&run=${kind}-${Math.round(isTimed(kind) ? value * 1000 : value)}-${RUN_RULES.replaceAll('.', '-')}`;
  return url.href;
}

/** @param {string} search of an address @returns {{ kind: string, value: number, seed: number, current: boolean } | null} */
export function readRunChallenge(search) {
  const params = new URLSearchParams(search);
  const [, kind, number, layout, handling, content] = RUN_FORM.exec(params.get('run') ?? '') ?? [];
  const seed = params.get('seed') ?? '1';
  if (!kind || !SEED.test(seed) || Number(seed) === 0 || !Object.hasOwn(RUN_KINDS, kind)) return null;
  const value = isTimed(kind) ? Number(number) / 1000 : Number(number);
  if (value < 1 || value > RUN_KINDS[kind].most) return null;
  return { kind, value, seed: Number(seed), current: `${Number(layout)}.${Number(handling)}.${Number(content)}` === RUN_RULES };
}
