import { CHIME } from '../config.js';
import { createRng } from '../core/rng.js';
import { RATE, synthesise } from './synth.js';

/**
 * Every sound: how it is made (see synth.js), how many variants, its level, and `gap`, the least time
 * between two of it. Levels are at full strength, and say little by themselves: how loud a sound is to the ear
 * also depends on its pitch and length. tests/loudness.js measures that, and audio.test.js keeps the order.
 */

/** A foot on each surface: the heel, what the ground answers, then the ball of the foot. */
const GROUND = {
  asphalt: {
    level: { step: 0.49, jump: 0.42, land: 0.57 }, seconds: 0.22,
    layers: [
      { modes: [[92, 0.022, 1]], drop: 0.6, level: 0.6 },
      { noise: [260, 2400], decay: 0.011, level: 0.8 },
      { grains: [1800, 7500], count: 16, over: 0.08, level: 0.24 },
      { noise: [420, 3600], at: 0.068, attack: 0.007, decay: 0.02, level: 0.34 },
      { grains: [2400, 9000], count: 10, over: 0.05, at: 0.07, level: 0.16 },
    ],
  },
  pavement: {
    level: { step: 0.49, jump: 0.45, land: 0.64 }, seconds: 0.2,
    layers: [
      { modes: [[128, 0.018, 1], [410, 0.012, 0.35]], drop: 0.5, level: 0.5 },
      { noise: [600, 4600], decay: 0.0075, level: 0.85 },
      { noise: [900, 5600], at: 0.074, attack: 0.004, decay: 0.014, level: 0.34 },
      { grains: [3000, 9000], count: 6, over: 0.06, at: 0.03, level: 0.1 },
    ],
  },
  planks: {
    level: { step: 0.54, jump: 0.54, land: 1 }, seconds: 0.34,
    layers: [
      { modes: [[104, 0.062, 1], [171, 0.05, 0.75], [266, 0.036, 0.5], [408, 0.024, 0.34], [655, 0.016, 0.2]], drop: 0.12, level: 0.85 },
      { noise: [350, 2600], decay: 0.008, level: 0.45 },
      { modes: [[118, 0.045, 1], [196, 0.036, 0.6], [330, 0.022, 0.4]], at: 0.078, level: 0.34 },
      { noise: [500, 3000], at: 0.078, attack: 0.004, decay: 0.014, level: 0.2 },
    ],
  },
  grass: {
    level: { step: 0.31, jump: 0.19, land: 0.44 }, seconds: 0.32,
    layers: [
      { modes: [[70, 0.028, 1]], drop: 0.4, level: 0.55 },
      { noise: [1300, 6500], attack: 0.022, decay: 0.038, level: 0.42 },
      { grains: [2200, 9500], count: 34, over: 0.15, decay: 0.0022, level: 0.38 },
      { noise: [1800, 7500], at: 0.1, attack: 0.03, decay: 0.03, level: 0.26 },
    ],
  },
  soil: {
    level: { step: 0.31, jump: 0.25, land: 0.46 }, seconds: 0.32,
    layers: [
      { modes: [[78, 0.026, 1]], drop: 0.5, level: 0.6 },
      { noise: [320, 2000], attack: 0.004, decay: 0.026, level: 0.5 },
      { grains: [700, 5200], count: 60, over: 0.13, decay: 0.0024, level: 0.75 },
      { grains: [900, 6500], count: 34, over: 0.1, at: 0.09, decay: 0.002, level: 0.42 },
    ],
  },
  sand: {
    level: { step: 0.23, jump: 0.19, land: 0.33 }, seconds: 0.36,
    layers: [
      { modes: [[60, 0.034, 1]], drop: 0.3, level: 0.5 },
      { noise: [420, 2300], attack: 0.018, decay: 0.05, level: 0.75 },
      { grains: [1200, 5200], count: 120, over: 0.2, decay: 0.0012, level: 0.26 },
      { noise: [700, 3200], at: 0.11, attack: 0.03, decay: 0.04, level: 0.34 },
    ],
  },
};

const change = (layer, { level = 1, pitch = 1, longer = 1, later = 0, softer = 1 }) => ({
  ...layer,
  level: layer.level * level,
  at: (layer.at ?? 0) + later,
  ...(layer.decay && { decay: layer.decay * longer }),
  ...(layer.attack && { attack: layer.attack * softer }),
  ...(layer.modes && { modes: layer.modes.map(([hz, decay, size]) => [hz * pitch, decay * longer, size]) }),
});
/** Both feet at once with the whole weight, one a moment later. */
const landing = ({ layers, seconds }) => ({
  seconds: seconds + 0.12,
  drive: 2,
  layers: [
    { modes: [[58, 0.05, 0.5], [164, 0.05, 1], [287, 0.042, 0.9], [436, 0.03, 0.6]], drop: 0.5, level: 1.1 },
    ...layers.map((layer) => change(layer, { pitch: 0.82, longer: 1.5, level: layer.modes ? 1.2 : 1 })),
    ...layers.map((layer) => change(layer, { pitch: 0.9, longer: 1.2, later: 0.026, level: 0.7 })),
  ],
});
/** Pushing off: no heel, more scrape. */
const pushing = ({ layers, seconds }) => ({
  seconds,
  layers: layers.map((layer) => (layer.modes ? change(layer, { level: 0.55 }) : change(layer, { softer: 2.5, longer: 1.4 }))),
});

export const SOUNDS = {};
for (const [surface, foot] of Object.entries(GROUND)) {
  const { level } = foot;
  SOUNDS[`step-${surface}`] = { make: foot, variants: 6, level: level.step };
  SOUNDS[`jump-${surface}`] = { make: pushing(foot), variants: 2, level: level.jump };
  SOUNDS[`land-${surface}`] = { make: landing(foot), variants: 3, level: level.land };
}

/** Something hard meets each material. Tubes and sheets ring with uneven overtones, wood and stone hardly ring. */
const HIT = {
  tin: {
    level: 0.36, seconds: 0.6,
    layers: [
      { modes: [[148, 0.035, 1], [283, 0.03, 0.8]], drop: 0.4, level: 0.5 },
      { modes: [[412, 0.07, 0.7], [655, 0.1, 1], [934, 0.085, 0.8], [1480, 0.065, 0.6], [2260, 0.045, 0.45], [3310, 0.03, 0.3]], level: 0.6 },
      { noise: [500, 6000], decay: 0.01, level: 0.6 },
      { grains: [1500, 8000], count: 20, over: 0.32, at: 0.03, decay: 0.003, level: 0.22 },
    ],
  },
  box: {
    level: 0.7, seconds: 0.5, drive: 1,
    layers: [
      { modes: [[96, 0.04, 1]], drop: 0.5, level: 0.5 },
      { modes: [[166, 0.06, 1], [248, 0.065, 0.9], [392, 0.055, 0.7], [612, 0.04, 0.5], [985, 0.035, 0.35], [1720, 0.025, 0.25]], level: 0.75 },
      { noise: [300, 4000], decay: 0.013, level: 0.6 },
      { modes: [[1240, 0.022, 1], [2110, 0.016, 0.7]], at: 0.07, level: 0.2 },
      { modes: [[1190, 0.02, 1], [2230, 0.014, 0.6]], at: 0.15, level: 0.1 },
    ],
  },
  drum: {
    level: 0.59, seconds: 1,
    layers: [
      { modes: [[118, 0.13, 1], [187, 0.15, 0.9], [296, 0.13, 0.7], [457, 0.1, 0.5], [702, 0.075, 0.35], [1130, 0.05, 0.25]], drop: 0.04, level: 0.85 },
      { noise: [250, 3000], decay: 0.013, level: 0.55 },
      { grains: [1200, 5000], count: 10, over: 0.3, at: 0.05, decay: 0.003, level: 0.1 },
    ],
  },
  scrap: {
    level: 0.35, seconds: 0.6,
    layers: [
      { modes: [[322, 0.018, 1], [545, 0.014, 0.7]], level: 0.6 },
      { modes: [[782, 0.04, 0.8], [1263, 0.055, 1], [1930, 0.045, 0.7], [2870, 0.03, 0.5], [4100, 0.02, 0.3]], at: 0.012, level: 0.5 },
      { modes: [[850, 0.035, 1], [1390, 0.045, 0.8], [2210, 0.03, 0.5]], at: 0.085, level: 0.3 },
      { modes: [[805, 0.03, 1], [1480, 0.03, 0.7], [2540, 0.02, 0.4]], at: 0.17, level: 0.16 },
      { noise: [600, 6500], decay: 0.012, level: 0.5 },
      { grains: [1800, 9000], count: 30, over: 0.36, decay: 0.002, level: 0.25 },
    ],
  },
  rubbish: {
    level: 0.35, seconds: 0.5,
    layers: [
      { modes: [[84, 0.03, 0.7], [196, 0.032, 1], [318, 0.026, 0.8]], drop: 0.4, level: 0.7 },
      { noise: [300, 2500], attack: 0.006, decay: 0.045, level: 0.6 },
      { grains: [1200, 7500], count: 80, over: 0.3, decay: 0.002, level: 0.5 },
    ],
  },
  wood: {
    level: 0.91, seconds: 0.45,
    layers: [
      { modes: [[186, 0.032, 1], [312, 0.028, 0.8], [497, 0.021, 0.6], [792, 0.015, 0.4], [1240, 0.01, 0.25]], drop: 0.1, level: 0.85 },
      { noise: [500, 4000], decay: 0.009, level: 0.5 },
      { modes: [[158, 0.028, 1], [274, 0.024, 0.7], [440, 0.017, 0.5]], at: 0.088, level: 0.42 },
      { grains: [1500, 7000], count: 16, over: 0.13, decay: 0.002, level: 0.2 },
    ],
  },
  slat: {
    level: 0.43, seconds: 0.4,
    layers: [
      { modes: [[322, 0.022, 1], [548, 0.019, 0.8], [871, 0.014, 0.6], [1390, 0.01, 0.4]], drop: 0.1, level: 0.8 },
      { noise: [900, 5200], decay: 0.007, level: 0.5 },
      { modes: [[286, 0.02, 1], [497, 0.016, 0.7]], at: 0.07, level: 0.45 },
      { grains: [2200, 8000], count: 12, over: 0.1, decay: 0.002, level: 0.2 },
    ],
  },
  pole: {
    level: 0.53, seconds: 1.5, drive: 1.5,
    layers: [
      { modes: [[62, 0.05, 0.4], [148, 0.05, 1], [312, 0.045, 0.9], [455, 0.03, 0.6]], drop: 0.4, level: 0.8 },
      { modes: [[97, 0.2, 0.6], [266, 0.3, 1], [519, 0.27, 0.75], [858, 0.2, 0.5], [1281, 0.14, 0.35], [1790, 0.1, 0.22], [2600, 0.06, 0.14]], level: 0.7 },
      { noise: [200, 3600], decay: 0.011, level: 0.7 },
      { grains: [2600, 10000], count: 22, over: 0.4, at: 0.05, decay: 0.002, level: 0.1 },
    ],
  },
  'thin-pole': {
    level: 0.38, seconds: 0.9,
    layers: [
      { modes: [[206, 0.12, 0.6], [566, 0.18, 1], [1109, 0.14, 0.65], [1832, 0.095, 0.4], [2735, 0.06, 0.25]], level: 0.7 },
      { modes: [[90, 0.03, 0.6], [238, 0.034, 1], [370, 0.026, 0.7]], drop: 0.4, level: 0.6 },
      { noise: [500, 5000], decay: 0.008, level: 0.6 },
    ],
  },
  iron: {
    level: 0.46, seconds: 0.45, drive: 1.5,
    layers: [
      { modes: [[88, 0.04, 0.5], [205, 0.042, 1], [318, 0.036, 0.9], [470, 0.026, 0.6]], drop: 0.4, level: 0.9 },
      { modes: [[342, 0.036, 1], [761, 0.042, 0.8], [1290, 0.036, 0.55], [2142, 0.024, 0.35], [3350, 0.014, 0.2]], level: 0.6 },
      { noise: [250, 3200], decay: 0.011, level: 0.65 },
    ],
  },
  trunk: {
    level: 0.6, seconds: 0.8, drive: 1.5,
    layers: [
      { modes: [[92, 0.042, 0.6], [177, 0.045, 1], [296, 0.042, 1], [443, 0.032, 0.7], [640, 0.02, 0.4]], drop: 0.2, level: 1 },
      { noise: [250, 1800], decay: 0.022, level: 0.5 },
      { noise: [2400, 8000], at: 0.05, attack: 0.07, decay: 0.1, level: 0.12 },
      { grains: [2600, 9500], count: 45, over: 0.55, at: 0.06, decay: 0.0018, level: 0.12 },
    ],
  },
  stone: {
    level: 0.6, seconds: 0.55,
    layers: [
      { modes: [[138, 0.03, 0.8], [274, 0.03, 1], [420, 0.022, 0.7]], drop: 0.3, level: 0.7 },
      { noise: [300, 3000], decay: 0.013, level: 0.75 },
      { grains: [600, 4800], count: 48, over: 0.36, at: 0.02, decay: 0.004, level: 0.45 },
    ],
  },
  glass: {
    level: 0.68, seconds: 0.6,
    layers: [
      { modes: [[112, 0.045, 1], [243, 0.045, 0.7], [392, 0.036, 0.5]], drop: 0.3, level: 0.7 },
      { modes: [[522, 0.05, 0.8], [1184, 0.07, 1], [2042, 0.06, 0.7], [3125, 0.045, 0.45], [4700, 0.028, 0.3]], level: 0.4 },
      { noise: [400, 5000], decay: 0.01, level: 0.5 },
      { modes: [[1150, 0.03, 1], [2100, 0.022, 0.7], [3300, 0.016, 0.4]], at: 0.062, level: 0.22 },
      { modes: [[1210, 0.028, 1], [1990, 0.02, 0.7], [3480, 0.014, 0.4]], at: 0.13, level: 0.12 },
    ],
  },
  'car-bump': {
    level: 0.49, seconds: 0.45, drive: 1.5,
    layers: [
      { modes: [[66, 0.048, 0.6], [111, 0.042, 0.8], [186, 0.042, 1], [297, 0.038, 0.9], [431, 0.028, 0.6]], drop: 0.3, level: 0.95 },
      { noise: [180, 1500], attack: 0.002, decay: 0.026, level: 0.55 },
      { grains: [900, 4500], count: 14, over: 0.13, at: 0.01, decay: 0.003, level: 0.14 },
    ],
  },
  'car-crash': {
    level: 0.53, seconds: 1.4, drive: 1.5,
    layers: [
      { modes: [[47, 0.08, 0.7], [81, 0.07, 0.9], [148, 0.06, 1], [263, 0.055, 0.9], [402, 0.045, 0.7]], drop: 0.6, level: 1 },
      { noise: [150, 2600], attack: 0.002, decay: 0.075, level: 0.75 },
      { grains: [400, 5000], count: 150, over: 0.4, decay: 0.006, level: 0.55 },
      { modes: [[311, 0.07, 1], [523, 0.06, 0.8], [870, 0.05, 0.6], [1392, 0.036, 0.45], [2240, 0.026, 0.3]], at: 0.014, level: 0.35 },
      { modes: [[274, 0.05, 1], [468, 0.045, 0.7], [1010, 0.03, 0.4]], at: 0.12, level: 0.16 },
      { grains: [2400, 10500], count: 50, over: 1, at: 0.12, decay: 0.0028, level: 0.16 },
    ],
  },
};
const PAUSE = 0.08; // between two equal hits, so a row of bins does not become one harsh noise
const CAR_PAUSE = 0.25;
for (const [material, { level, ...make }] of Object.entries(HIT)) {
  SOUNDS[`hit-${material}`] = { make, variants: material === 'car-crash' ? 4 : 3, level, gap: material.startsWith('car') ? CAR_PAUSE : PAUSE };
}

/** What a car does besides driving. */
SOUNDS['car-starter'] = {
  level: 0.2, variants: 2, gap: 0.3,
  make: {
    seconds: 0.5,
    layers: [
      { noise: [500, 3200], attack: 0.03, decay: 0.16, level: 0.22 },
      { modes: [[196, 0.16, 1], [392, 0.14, 0.7], [788, 0.12, 0.6], [1180, 0.1, 0.35]], attack: 0.02, level: 0.3 },
      // The starter turns the engine over: one push for each cylinder that is pressed together.
      ...[0, 0.1, 0.2, 0.3].map((at) => ({ modes: [[88, 0.03, 0.8], [232, 0.026, 1], [418, 0.02, 0.6]], at, attack: 0.012, level: 0.5 })),
      ...[0.05, 0.15, 0.25].map((at) => ({ noise: [300, 1800], at, attack: 0.012, decay: 0.018, level: 0.25 })),
    ],
  },
};
/** The handle, then the latch lets go and the hinge moves. */
SOUNDS['car-door-open'] = {
  level: 0.2, variants: 3,
  make: {
    seconds: 0.4,
    layers: [
      { modes: [[620, 0.012, 1], [1340, 0.01, 0.8], [2650, 0.007, 0.5]], level: 0.3 },
      { modes: [[182, 0.03, 0.8], [336, 0.024, 1], [890, 0.014, 0.6], [1720, 0.01, 0.4]], at: 0.055, drop: 0.15, level: 0.7 },
      { noise: [500, 4200], at: 0.055, decay: 0.01, level: 0.4 },
      { noise: [300, 1600], at: 0.09, attack: 0.06, decay: 0.05, level: 0.1 },
    ],
  },
};
/** A heavy, padded thump with the latch on top; the sheet metal hardly rings. */
SOUNDS['car-door-shut'] = {
  level: 0.3, variants: 3,
  make: {
    seconds: 0.45, drive: 1.5,
    layers: [
      { modes: [[74, 0.045, 0.7], [138, 0.042, 1], [236, 0.034, 0.9], [372, 0.024, 0.6]], drop: 0.35, level: 1 },
      { noise: [180, 2200], decay: 0.013, level: 0.6 },
      { modes: [[710, 0.014, 1], [1480, 0.011, 0.7], [2380, 0.008, 0.4]], at: 0.012, level: 0.28 },
      { modes: [[208, 0.03, 1], [455, 0.022, 0.6]], at: 0.055, level: 0.18 },
    ],
  },
};

/** Out of breath, through the mouth. */
SOUNDS['breath-in'] = {
  level: 0.036, variants: 3,
  make: {
    seconds: 0.5, vary: 0.1,
    layers: [
      { noise: [900, 4200], attack: 0.2, decay: 0.05, level: 0.7 },
      { noise: [1500, 2300], attack: 0.22, decay: 0.045, level: 0.4 },
    ],
  },
};
SOUNDS['breath-out'] = {
  level: 0.045, variants: 3,
  make: {
    seconds: 0.6, vary: 0.1,
    layers: [
      { noise: [380, 1900], attack: 0.07, decay: 0.1, level: 0.8 },
      { noise: [650, 1150], attack: 0.06, decay: 0.09, level: 0.5 },
    ],
  },
};

/** Clicks and signals: always exactly the same. */
const signal = (id, level, seconds, layers) => (SOUNDS[id] = { bus: 'interface', exact: true, variants: 1, level, make: { seconds, vary: 0, layers } });
const bell = (hz, long, at = 0, level = 0.8) => ({ modes: [[hz, long, 1], [hz * 2, long * 0.6, 0.28], [hz * 3, long * 0.35, 0.1]], at, attack: 0.006, level });
signal('ui-click', 0.045, 0.06, [
  { modes: [[1150, 0.007, 1], [2300, 0.004, 0.4]], level: 0.7 },
  { noise: [900, 5000], decay: 0.002, level: 0.4 },
]);
signal('race-count', 0.05, 0.3, [bell(523, 0.05)]);
signal('race-go', 0.05, 0.7, [bell(1047, 0.12), bell(784, 0.1, 0, 0.35)]);
signal('race-checkpoint', 0.05, 0.5, [bell(784, 0.05), bell(1175, 0.09, 0.09)]);
signal('race-finish', 0.05, 1.3, [bell(784, 0.08), bell(988, 0.08, 0.13), bell(1175, 0.09, 0.26), bell(1568, 0.2, 0.39)]);

/** The chime of the ice cream van: one small steel tongue, struck at the pitch of each note. */
SOUNDS.chime = { bus: 'effects', exact: true, variants: 1, level: 0.075, near: 12, far: 150, make: { seconds: 0.4, vary: 0, layers: [
  { modes: [[CHIME.notes.c, 0.1, 1], [CHIME.notes.c * 2.76, 0.05, 0.22], [CHIME.notes.c * 5.4, 0.018, 0.09]], attack: 0.002, level: 0.8 },
] } };

/** Ambience: what is heard now and then, see around.js. near, far: metres, as in AUDIO. What comes minutes apart needs only one variant. */
const ambient = (id, sound) => (SOUNDS[id] = { bus: 'ambience', ...sound });
const CRY = [1, 0.75, 0.55, 0.3, 0.16, 0.08];
/** A long cry that breaks, two short ones, and a mew. */
[
  [{ glide: [[0, 820], [0.07, 1380], [0.2, 1300], [0.42, 930]], swell: [[0, 0], [0.05, 0.8], [0.18, 1], [0.44, 0]] }],
  [{ glide: [[0, 900], [0.05, 1280], [0.2, 1010]], swell: [[0, 0], [0.04, 1], [0.12, 0.8], [0.22, 0]] },
    { glide: [[0, 880], [0.05, 1240], [0.2, 960]], swell: [[0, 0], [0.04, 0.9], [0.12, 0.7], [0.22, 0]], at: 0.27 }],
  [{ glide: [[0, 760], [0.16, 1120], [0.45, 1060], [0.7, 780]], swell: [[0, 0], [0.12, 0.7], [0.4, 1], [0.72, 0]] }],
].forEach((calls, i) => ambient(`gull-${i}`, {
  level: 0.021, variants: 2, near: 25, far: 230,
  make: {
    seconds: 1.05, vary: 0.05, echo: [[0.11, 0.2, 1800], [0.19, 0.12, 1200]],
    layers: calls.map((call) => ({ overtones: CRY, tremble: [31, 0.22], rasp: 0.5, level: 0.8, ...call })),
  },
}));
/** People in the street, without words: a shout in two or three beats, and a breath caught in fright. low and high: the voice. */
for (const [voice, pitch] of [['low', 1], ['high', 1.72]]) {
  const call = (from, top, to, at, long) => ({
    glide: [[0, from * pitch], [long * 0.25, top * pitch], [long, to * pitch]], swell: [[0, 0], [long * 0.15, 0.9], [long * 0.6, 1], [long, 0]],
    overtones: voice === 'low' ? [0.6, 0.9, 1, 0.8, 0.5, 0.42, 0.2, 0.1] : [0.8, 1, 0.7, 0.35, 0.2, 0.1], tremble: [6, 0.08], rasp: 0.28, at, level: 0.8,
  });
  SOUNDS[`shout-${voice}`] = {
    bus: 'effects', level: 0.075, variants: 2, near: 5, far: 70,
    make: { seconds: 0.95, vary: 0.12, drive: 1.1, coarse: 4, echo: [[0.09, 0.14, 1500]], layers: [call(150, 235, 180, 0, 0.26), call(175, 250, 135, 0.34, 0.5)] },
  };
  SOUNDS[`gasp-${voice}`] = {
    bus: 'effects', level: 0.05, variants: 2, near: 4, far: 45,
    make: { seconds: 0.45, vary: 0.12, coarse: 2, layers: [call(190, 310, 240, 0.02, 0.3), { noise: [700, 3200], attack: 0.05, decay: 0.09, level: 0.35 }] },
  };
}
/** Two notes that do not quite fit, over open water. */
ambient('ship-horn', {
  level: 0.062, variants: 1, near: 220, far: 1100,
  make: {
    seconds: 4.6, vary: 0.02, drive: 1.2, coarse: 4, echo: [[0.55, 0.3, 500], [1.15, 0.18, 350]],
    layers: [
      { glide: [[0, 116], [0.35, 124], [2.6, 124], [3.1, 118]], swell: [[0, 0], [0.45, 0.8], [1.2, 1], [2.5, 0.9], [3.2, 0]], overtones: [0.8, 1, 0.8, 0.55, 0.4, 0.25, 0.14, 0.08], level: 0.8 },
      { glide: [[0, 146], [0.4, 156], [2.5, 156], [3, 149]], swell: [[0, 0], [0.6, 0.7], [1.2, 1], [2.4, 0.9], [3.1, 0]], overtones: [0.7, 1, 0.6, 0.4, 0.25, 0.12], level: 0.6 },
    ],
  },
});
/** Rises and sinks twice, streets away; most of it arrives by way of the walls. */
ambient('far-siren', {
  level: 0.05, variants: 1, near: 160, far: 900,
  make: {
    seconds: 6.4, vary: 0.05, coarse: 2, echo: [[0.23, 0.6, 900], [0.41, 0.45, 750], [0.77, 0.3, 600]],
    layers: [{ glide: [[0, 520], [1.5, 980], [2.9, 610], [4.2, 960], [5.8, 540]], swell: [[0, 0], [1.4, 0.8], [3, 1], [4.4, 0.6], [5.8, 0]], overtones: [1, 0.3, 0.16, 0.06], level: 0.8 }],
  },
});
/** Something heavy is put down in a yard. */
ambient('far-clank', {
  level: 0.045, variants: 3, near: 60, far: 420,
  make: {
    seconds: 1.5, vary: 0.12, coarse: 4, echo: [[0.13, 0.5, 900], [0.31, 0.35, 700], [0.52, 0.2, 500]],
    layers: [
      { modes: [[143, 0.1, 0.8], [262, 0.13, 1], [411, 0.1, 0.8], [688, 0.07, 0.5], [1130, 0.05, 0.25]], attack: 0.004, level: 0.8 },
      { modes: [[151, 0.08, 0.8], [282, 0.1, 1], [453, 0.08, 0.6]], at: 0.17, attack: 0.004, level: 0.35 },
      { noise: [200, 1500], attack: 0.004, decay: 0.03, level: 0.35 },
    ],
  },
});
/** The transformer of an old sign, with a loose contact. */
ambient('sign-buzz', {
  level: 0.05, variants: 2, gap: 1, near: 2.5, far: 20,
  make: {
    seconds: 1.5, vary: 0.02,
    layers: [
      { glide: [[0, 120], [1.4, 120]], swell: [[0, 0], [0.06, 0.8], [0.5, 1], [0.56, 0.35], [0.66, 0.9], [1.2, 0.8], [1.4, 0]], overtones: [0.5, 1, 0.35, 0.8, 0.3, 0.6, 0.25, 0.45, 0.2, 0.3], rasp: 0.25, level: 0.8 },
      { grains: [1800, 7000], count: 14, over: 1.1, at: 0.1, decay: 0.002, level: 0.25 },
    ],
  },
});
/** A breath of steam from under the street. */
ambient('steam', {
  level: 0.022, variants: 3, near: 5, far: 28,
  make: {
    seconds: 2.2, vary: 0.12, coarse: 2,
    layers: [
      { noise: [500, 3800], attack: 0.55, decay: 0.26, level: 0.8 },
      { noise: [180, 900], attack: 0.4, decay: 0.24, level: 0.35 },
    ],
  },
});

/** The bell in the clock tower: the hum an octave below the note, the note, and a third that makes it a bell. */
ambient('tower-bell', {
  level: 0.041, variants: 1, gap: 1, near: 45, far: 420,
  make: {
    seconds: 4.2, vary: 0, coarse: 2, echo: [[0.19, 0.22, 900], [0.47, 0.14, 600]],
    layers: [
      { modes: [[196, 1.1, 0.5], [392, 0.85, 1], [466, 0.7, 0.62], [588, 0.45, 0.4], [784, 0.5, 0.62], [1046, 0.25, 0.3], [1180, 0.22, 0.26], [1610, 0.14, 0.18]], attack: 0.002, level: 1 },
      { noise: [900, 3200], attack: 0.001, decay: 0.012, level: 0.22 },
    ],
  },
});

/** Thunder: a crack that rolls away. The nearer the flash, the stronger it is played. */
ambient('thunder', {
  level: 0.45, variants: 3, gap: 2,
  make: {
    seconds: 5.2, vary: 0.2, coarse: 4, echo: [[0.42, 0.6, 420], [0.95, 0.45, 300], [1.7, 0.35, 240]],
    layers: [
      { noise: [60, 900], attack: 0.05, decay: 0.22, level: 0.8 },
      { noise: [40, 260], at: 0.12, attack: 0.3, decay: 0.75, level: 1 },
      { noise: [40, 180], at: 1.1, attack: 0.5, decay: 0.8, level: 0.6 },
    ],
  },
});

/**
 * Computes all sounds, one variant at a time. Needs no Web Audio, so it also runs in a worker.
 * @returns {Generator<{ id: string, data: Float32Array, rate: number, done: number }>} done: the share finished
 */
export function* computeSounds() {
  const ids = Object.keys(SOUNDS);
  for (const [n, id] of ids.entries()) {
    const { make, variants } = SOUNDS[id];
    for (let i = 0; i < variants; i++) {
      yield { id, data: synthesise(make, createRng('sound', id, i)), rate: RATE / (make.coarse ?? 1), done: (n + (i + 1) / variants) / ids.length };
    }
  }
}

/** Keep a computed sound for playing: another variant if there is one with that id. */
export function keepSound(buffers, { id, data, rate = RATE }) {
  const buffer = new AudioBuffer({ length: data.length, sampleRate: rate });
  buffer.copyToChannel(data, 0);
  (buffers[id] ??= []).push(buffer);
}

/**
 * @param {Record<string, AudioBuffer[]>} buffers filled in as they are made
 * @returns {Generator<number>} the share done
 */
export function* makeSounds(buffers) {
  for (const sound of computeSounds()) {
    keepSound(buffers, sound);
    yield sound.done;
  }
}
