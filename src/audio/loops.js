import { createRng } from '../core/rng.js';
import { synthesiseEngine, synthesiseHum } from './loop-synth.js';
import { keepSound } from './sounds.js';
import { RATE } from './synth.js';

/**
 * Every sound without an end, for `createLoops` of the mixer. How loud each one plays is in spec.js.
 *
 * An engine is made at three speeds, each pulling and coasting. The game blends the two nearest and changes their
 * speed, so the pitch follows the engine while the pipe keeps its own sound. All three hold CYCLES cycles, which
 * keeps them in step.
 */
export const CYCLES = 28;
const evenly = (count, sizes = [1]) => Array.from({ length: count }, (_, i) => [i / count, sizes[i % sizes.length]]);

export const ENGINES = {
  /** Four cylinders in a plain family car: smooth, a little hollow, soft at the top. */
  saloon: {
    speeds: [950, 2300, 4600], fires: evenly(4, [1, 0.86, 0.95, 0.9]), burst: 0.0024, rough: 0.16,
    pipe: [[92, 2.2, 1], [205, 2.6, 0.9], [410, 3, 0.6], [760, 2.5, 0.28], [1500, 2, 0.1]], drive: 1.6, hiss: 0.07, dull: 900,
  },
  /** Six cylinders, free to breathe: tight, bright, a howl when it is pulled. */
  coupe: {
    speeds: [1150, 3000, 6000], fires: evenly(6, [1, 0.8, 0.92]), burst: 0.0014, rough: 0.12,
    pipe: [[128, 2, 0.45], [305, 3.2, 0.9], [620, 4, 1], [1180, 4, 0.95], [2300, 3, 0.6]], drive: 2.8, hiss: 0.14, dull: 1500,
  },
  /** Eight large cylinders that fire unevenly into each pipe: a slow, deep burble. */
  offroader: {
    speeds: [750, 1700, 3400], fires: evenly(8, [1, 0.42, 0.95, 0.9, 0.38, 1, 0.45, 0.5]), burst: 0.0038, rough: 0.24,
    pipe: [[62, 2, 1], [128, 2.4, 1], [262, 2.4, 0.9], [495, 2, 0.6], [980, 1.6, 0.2]], drive: 2.1, hiss: 0.05, dull: 650,
  },
};

const HUMS = {
  /** Straight-cut teeth of the reverse gear, at `REVERSE.speed`. */
  'gear-whine': { seconds: 1, noise: [300, 4000], tones: [[620, 60, 1], [1240, 70, 0.45], [1860, 70, 0.2]] },
  /** Two horns a third apart, rich in overtones, pressed through a small bell. */
  horn: { seconds: 0.5, noise: [300, 5000], tones: [[900, 1.2, 1]], steady: [[415, 0.9, 0.0], [523, 0.9, 2.4], [830, 0.75, 4.8], [1046, 0.7, 0.9], [1245, 0.6, 3.3], [1569, 0.55, 5.7], [2075, 0.35, 1.8], [2615, 0.3, 4.2], [3320, 0.16, 0.4]], drive: 2.4 },
  /** The police: a reedy pair of tones, a fifth apart. audio/siren.js lets it rise and fall. */
  siren: { seconds: 0.5, noise: [400, 4200], tones: [[1100, 1.4, 0.35]], steady: [[560, 1, 0], [840, 0.7, 2.1], [1120, 0.55, 4.4], [1680, 0.4, 1.2], [2240, 0.2, 3.5]], drive: 1.8 },
  /** Rubber on asphalt and paving. */
  'roll-hard': { seconds: 2, noise: [110, 1500], tones: [[170, 0.8, 1], [420, 0.7, 0.7], [900, 0.8, 0.35]], waver: 0.15 },
  /** Board after board, and the hollow space below. */
  'roll-planks': { seconds: 2, noise: [130, 1200], tones: [[210, 1.5, 1], [390, 1.5, 0.6]], knocks: [16, 176, 0.028, 1.1], drive: 1.2 },
  /** Grit and small stones, some of them against the floor of the car. */
  'roll-loose': { seconds: 2, noise: [260, 5200], tones: [[340, 0.8, 0.8], [1300, 0.6, 1], [3200, 0.7, 0.6]], grains: [140, 0.004, 0.75], waver: 0.2, drive: 1 },
  /** Rubber that slips and grips many times a second: a few unsteady tones and what is between them. */
  'slide-hard': { seconds: 1.7, noise: [450, 5000], tones: [[742, 34, 1], [985, 30, 0.8], [1484, 34, 0.5], [2230, 30, 0.25], [1200, 1, 0.25]], waver: 0.35, drive: 1.6 },
  /** Four wheels that plough. */
  'slide-loose': { seconds: 2, noise: [180, 4200], tones: [[260, 0.8, 0.9], [800, 0.6, 1], [2400, 0.6, 0.6]], grains: [420, 0.003, 0.6], waver: 0.45, drive: 1.4 },
  wind: { seconds: 2.4, noise: [160, 3600], tones: [[300, 0.7, 1], [760, 0.7, 0.6], [1900, 0.8, 0.3]], waver: 0.5 },
};

/**
 * Beds of ambience. Kept even on purpose, since a swell in a loop comes back and is recognised; beds.js makes the swells.
 * None has highs, so they are kept at half the samples.
 */
const BED = {
  'city-hum': { seconds: 4.1, noise: [70, 900], tones: [[150, 0.8, 1], [330, 0.8, 0.8], [560, 0.9, 0.4]], steady: [[120, 0.09], [180, 0.04], [240, 0.07], [360, 0.03]] },
  'city-air': { seconds: 2.9, noise: [180, 2000], tones: [[320, 0.7, 1], [780, 0.7, 0.7], [1500, 0.7, 0.3]] },
  'sea-deep': { seconds: 4.7, noise: [70, 700], tones: [[130, 0.6, 1], [270, 0.6, 0.9], [480, 0.7, 0.5]] },
  'sea-near': { seconds: 3.7, noise: [350, 4200], tones: [[900, 0.5, 1], [2300, 0.5, 0.8]] },
  'air-low': { seconds: 4.3, noise: [100, 1100], tones: [[210, 0.7, 1], [450, 0.8, 0.6]] },
  'air-high': { seconds: 3.1, noise: [400, 3400], tones: [[720, 1.6, 1], [1180, 1.7, 0.6], [1900, 1.3, 0.35]] },
  rain: { seconds: 4.9, noise: [500, 5200], tones: [[1100, 0.5, 0.8], [2600, 0.5, 1]], grains: [260, 0.0022, 0.35] },
  industry: { seconds: 3.5, noise: [80, 600], tones: [[170, 0.8, 1], [390, 0.8, 0.6]], steady: [[97, 0.16], [146, 0.11], [194, 0.1], [291, 0.09], [437, 0.04]] },
};
const COARSE = 2;

/** The buffers of one engine, in the order `engineLoops` lists them: pulling and coasting, slow to fast. */
export const engineLoops = (type) => ENGINES[type].speeds.flatMap((_, i) => [`engine-${type}-${i}-pull`, `engine-${type}-${i}-coast`]);
export const LOOPS = [...Object.keys(ENGINES).flatMap(engineLoops), ...Object.keys(HUMS), ...Object.keys(BED)];

/**
 * Computes all loops, one at a time. Needs no Web Audio, so it also runs in a worker.
 * @returns {Generator<{ id: string, data: Float32Array, rate?: number, done: number }>} done: the share finished
 */
export function* computeLoops() {
  let made = 0;
  for (const [type, make] of Object.entries(ENGINES)) {
    for (const [i, rpm] of make.speeds.entries()) {
      for (const [part, data] of Object.entries(synthesiseEngine(make, rpm, CYCLES, createRng('engine', type)))) {
        yield { id: `engine-${type}-${i}-${part}`, data, done: ++made / LOOPS.length };
      }
    }
  }
  for (const [id, make] of Object.entries(HUMS)) yield { id, data: synthesiseHum(make, createRng('loop', id)), done: ++made / LOOPS.length };
  for (const [id, make] of Object.entries(BED)) {
    yield { id, data: synthesiseHum({ ...make, coarse: COARSE }, createRng('loop', id)), rate: RATE / COARSE, done: ++made / LOOPS.length };
  }
}

/**
 * @param {Record<string, AudioBuffer[]>} buffers filled in as they are made
 * @returns {Generator<number>} the share done
 */
export function* makeLoops(buffers) {
  for (const sound of computeLoops()) {
    keepSound(buffers, sound);
    yield sound.done;
  }
}
