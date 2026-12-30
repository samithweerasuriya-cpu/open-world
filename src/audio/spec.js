/** Every number that decides how the game sounds. Distances in metres, times in seconds. */

/**
 * voices: sounds at once. near: closer than this a sound is at full level. far: silent from here on.
 * quietest: below this level a sound is not started. update: time between moves of listener and sounds.
 * fade: time to silence and back, on pause, map and hidden tab. steal: a voice taken from another sound
 * fades out for this long first, or it would click. width: how far to the side a sound can move, 0 to 1.
 * louder: this much more strength may cut into the pause between two equal sounds.
 */
export const AUDIO = {
  voices: 32, near: 6, far: 140, quietest: 0.003, update: 1 / 15,
  fade: 0.25, steal: 0.012, width: 0.8, louder: 0.2,
};

/**
 * The limiter, in dB and seconds. It works before the volume, so nothing is ever louder than `ceiling`
 * times the volume the player set. trim: takes back the gain a browser's compressor adds by itself.
 */
export const LIMITER = { threshold: -9, knee: 6, ratio: 20, attack: 0.002, release: 0.15, trim: 0.63, ceiling: 0.8 };

/**
 * How strength, 0 to 1, changes a sound: `quiet` is the level at 0, and the lowpass goes from `dull` to
 * `bright` Hz. `air`: metres after which distance has halved that. pitch, level: random change either way.
 */
export const STRENGTH = { quiet: 0.1, dull: 1400, bright: 15000, air: 60, pitch: 0.05, level: 0.12 };

/** Everything from inside a car in first person. A low-pass at `inside` Hz, `outside` when open; seconds: from one to the other. */
export const CABIN = { inside: 1000, outside: 19000, seconds: 0.2 };

/**
 * Loops keep their voice and change every frame, in seconds. smooth: how quickly a change is followed; a jump
 * in level or pitch would click. fadeIn, fadeOut: the whole group. least: a change smaller than this share is not sent.
 */
export const LOOPING = { smooth: 0.035, fadeIn: 0.12, fadeOut: 0.3, least: 0.002 };

/**
 * walk, sprint, jump: strength of a step at that speed and of pushing off. slowest: m/s below which no step
 * sounds. air: seconds in the air that count. land: from and to in m/s straight down, least: strength at `from`.
 */
export const FEET = {
  walk: 0.4, sprint: 0.85, jump: 0.5, slowest: 0.6, air: 0.1, afterLanding: 0.18,
  land: { from: 2.8, to: 14, least: 0.2 },
};

/**
 * What a prop sounds like when something hits it; each name is a sound `hit-<name>`. Every type in
 * prop-behaviour.js that can be hit needs one; a test checks it.
 */
export const PROP_MATERIAL = {
  bin: 'tin', newsRed: 'box', newsBlue: 'box', newsGreen: 'box', barrel: 'drum', fence: 'tin', scrap: 'scrap', bag: 'rubbish', bench: 'wood',
  crate: 'slat', pallet: 'scrap', cableDrum: 'wood', aBoard: 'slat', cafeTable: 'box', stall: 'wood', planter: 'stone',
  lamp: 'pole', signal: 'pole', busPole: 'thin-pole', hydrant: 'iron', bollard: 'iron',
  tree: 'trunk', treeRust: 'trunk', rubble: 'stone', busStop: 'glass',
};

/** Heavy props are heard on the car as well: this share of the strength. */
export const PROP_THUMP = { lamp: 0.75, signal: 0.8, hydrant: 0.75, busPole: 0.4, bench: 0.6, barrel: 0.4, cafeTable: 0.42, stall: 0.9, planter: 0.92, cableDrum: 0.62, newsRed: 0.5, newsBlue: 0.5, newsGreen: 0.5 };

/**
 * From a speed in m/s to a strength: `least` at `from`, 1 at `to`, rising fast at first.
 * car: speed the car loses in one physics step. prop: speed at which a prop is hit. land: at which its middle comes down.
 * crash: from this strength a collision crunches instead of thumping.
 * apart: seconds without contact before touching again counts as a new hit; leaning and scraping is one hit.
 * reach: metres around the car in which a solid prop counts as the thing it ran into.
 */
export const HITS = {
  car: { from: 0.8, to: 14, least: 0.2 },
  prop: { from: 0.4, to: 24, least: 0.12 },
  land: { from: 1, to: 14, least: 0.1 },
  curve: 0.6, crash: 0.5, apart: 0.2, reach: 0.3,
};

/**
 * Engine speeds in turns a minute. gears: km/h of each at the redline. lazy: seconds the engine takes to follow;
 * a heavy one is slow. level: pulling and coasting at the redline. low: share of it left at idle. bright: Hz of the
 * low-pass coasting at idle, and pulling at the redline. recording: plays the engine of another car, slower.
 */
export const ENGINE = {
  saloon: { idle: 780, redline: 6000, gears: [48, 82, 118, 150, 230], lazy: 0.09, level: { pull: 0.36, coast: 0.2 }, low: 0.4, bright: [900, 6500] },
  coupe: { idle: 950, redline: 7400, gears: [62, 98, 135, 172, 202, 300], lazy: 0.05, level: { pull: 0.18, coast: 0.105 }, low: 0.45, bright: [1200, 9500] },
  offroader: { idle: 620, redline: 4500, gears: [40, 72, 108, 133, 200], lazy: 0.14, level: { pull: 0.34, coast: 0.19 }, low: 0.6, bright: [700, 5000] },
  towtruck: { recording: 'offroader', idle: 540, redline: 3400, gears: [32, 52, 76, 100, 168], lazy: 0.16, level: { pull: 0.36, coast: 0.16 }, low: 0.62, bright: [500, 4600] },
};

/**
 * early, late: share of the redline at which it changes up, gently driven and at full throttle. down: it changes down
 * when the lower gear would turn slower than this share of that. pause: seconds between two changes.
 * keep: seconds before it goes back on a change, unless the throttle is pressed beyond `firm` for `insist` seconds, or the
 * engine would turn faster than `late` or slower than `low` times idle, or it brakes. stand: km/h below which it is back in first. shift: seconds
 * without pull during one. answer: seconds until it pulls. launch: share of the redline at which the clutch slips when
 * it moves off, until `launchUntil` km/h. flare: times idle, just after starting. settle: share of its effort that is
 * gone at top speed. hush: share of the level that is gone there, pulling and coasting, since
 * top speed is held for a long time. calm: seconds until the gearbox believes that the driver has eased off, so it does not change
 * with every touch of the key. crank: seconds of the starter. off: seconds to stand still.
 */
export const GEARBOX = {
  early: 0.42, late: 0.93, down: 0.45, pause: 0.55, keep: 10, firm: 0.9, insist: 3, low: 1.1, stand: 4, shift: 0.16, answer: 0.07, calm: 2,
  launch: 0.42, launchUntil: 22, flare: 1.9, settle: 0.5, hush: { pull: 0.12, coast: 0.4 }, crank: 0.42, off: 0.4,
};

/** The horn of each car: pitch against the recording, level, and Hz of the low-pass. on, off: seconds. */
export const HORN = {
  saloon: { rate: 1, level: 0.2, cutoff: 5200 }, coupe: { rate: 1.12, level: 0.18, cutoff: 6500 }, offroader: { rate: 0.79, level: 0.24, cutoff: 3600 }, towtruck: { rate: 0.66, level: 0.27, cutoff: 3000 },
  on: 0.015, off: 0.06,
};

/** The winch of the tow truck, from the whine of the reverse gear. in, out: pitch, level, and Hz of the low-pass. hook: strengths of taking hold and letting go. */
export const WINCH = {
  in: { rate: 0.46, level: 0.075, cutoff: 1900 }, out: { rate: 0.55, level: 0.05, cutoff: 1700 }, on: 0.08, off: 0.12,
  hook: { car_hooked: 0.45, car_unhooked: 0.3 },
};

/**
 * Other people's cars. voices: how many are heard at once. near: metres within which one is at full level, far: silent from here on;
 * the horn carries further. engine, roll: levels.
 */
export const PASSING = { voices: { phone: 2, other: 4 }, near: 5, far: 70, hornNear: 10, hornFar: 160, engine: 0.16, roll: 0.13 };

/** The whine of the reverse gear, made as it sounds at `speed` km/h. */
export const REVERSE = { speed: 25, level: 0.02 };

/**
 * Tyres. roll: for each surface which loop, its level at `full` km/h, and Hz of the low-pass there. A slide starts at
 * `slide.from` degrees between where the car points and where it goes, and is at its loudest from `slide.to`;
 * locked: share of that with the handbrake on and the car going straight. pace: m/s from which speed no longer
 * makes a slide louder. A quick corner reaches 6 to 9 degrees without sliding. quick, slow: seconds until a slide is heard, and until it is gone.
 */
export const TYRES = {
  full: 110,
  roll: {
    asphalt: { loop: 'roll-hard', level: 0.028, cutoff: 2600 },
    pavement: { loop: 'roll-hard', level: 0.034, cutoff: 3400 },
    planks: { loop: 'roll-planks', level: 0.066, cutoff: 3600 },
    grass: { loop: 'roll-loose', level: 0.075, cutoff: 1500 },
    soil: { loop: 'roll-loose', level: 0.075, cutoff: 6000 },
    sand: { loop: 'roll-loose', level: 0.065, cutoff: 2200 },
  },
  change: 0.12, // seconds from one surface to the next
  slide: { from: 9, to: 32, locked: 0.55, pace: 12, hard: 0.108, loose: 0.11, quick: 0.05, slow: 0.14 },
};

/** Wind around the car: from and to in km/h, its level at `to`, and Hz of the low-pass at both ends. */
export const WIND = { from: 60, to: 190, level: 0.054, bright: [500, 3200] };

/**
 * Ambience in general. change: seconds in which most of a new place has blended in. least: a smaller share is silence.
 * fade: seconds to start and stop a bed. uneven: how far the top and bottom of a swell may differ from the last one.
 * pitch: how much a swell also moves the pitch.
 */
export const SWAY = { change: 1.6, least: 0.004, fade: 1, uneven: 0.45, pitch: 0.08 };

/**
 * The bed of each place, see places.js. Every part is a loop that swells by itself: up, down: seconds, shortest and longest;
 * low: share left of the level at the bottom; bright: Hz of the low-pass at the bottom and at the top. only: heard
 * by the share of this instead. Two parts of a bed never have loops of equal length.
 */
const LONG = { up: [5, 11], down: [6, 14] };
const GUSTS = { up: [1.6, 5], down: [2.5, 8] };
export const BEDS = {
  /** Roof fans and mains hum behind the walls. */
  city: [
    { loop: 'city-hum', level: 0.021, low: 0.75, bright: [700, 1100], sway: LONG },
    { loop: 'city-air', level: 0.0125, low: 0.6, bright: [900, 2000], sway: LONG },
  ],
  /** Each swell of the second part is a wave that runs up the beach. */
  waves: [
    { loop: 'sea-deep', level: 0.024, low: 0.45, bright: [350, 800], sway: { up: [2, 4.5], down: [3, 6] } },
    { loop: 'sea-near', level: 0.016, low: 0.1, bright: [900, 4600], sway: { up: [1.1, 2.4], down: [2.6, 5.2] } },
  ],
  boardwalk: [
    { loop: 'air-low', level: 0.02, low: 0.35, bright: [400, 1100], sway: GUSTS },
    { loop: 'air-high', level: 0.01, low: 0.15, bright: [900, 3000], sway: GUSTS },
  ],
  /** Everywhere, by how hard it rains. */
  rain: [
    { loop: 'rain', level: 0.026, low: 0.75, bright: [2200, 5200], sway: LONG },
    { loop: 'sea-near', level: 0.0074, low: 0.4, bright: [900, 1900], speed: 0.8, sway: GUSTS },
  ],
  /** Slower and lower than by the sea. */
  wasteland: [
    { loop: 'air-low', level: 0.022, low: 0.3, bright: [300, 900], speed: 0.8, sway: { up: [3, 7], down: [4, 10] } },
    { loop: 'air-high', level: 0.01, low: 0.05, bright: [600, 2200], speed: 0.76, sway: { up: [2.5, 6], down: [3, 9] } },
    { loop: 'industry', level: 0.017, low: 0.55, bright: [350, 700], only: 'industry', sway: LONG },
  ],
};

/**
 * Single sounds of the ambience. every: seconds between two of a kind, shortest and longest; counted only while
 * playing. first: the first one comes after this share of such a pause at the least. least: share of its place that is needed.
 * height: metres. look: seconds until it looks again when nothing is near.
 */
export const AROUND = {
  first: 0.4, look: 1, strength: [0.7, 1],
  /** One bird calls a few times; ahead: metres towards the sea and along the shore. */
  gull: { every: [16, 50], least: 0.15, calls: [1, 3], pause: [0.5, 1.3], ahead: 45, along: 60, height: [8, 20] },
  /** out: metres beyond the shore. */
  horn: { every: [170, 420], out: 280, along: 220 },
  siren: { every: [240, 600], away: [340, 460] },
  clank: { every: [11, 40], least: 0.25, away: [80, 190] },
  /** one: a buzzing sign on one of so many buildings. */
  sign: { every: [5, 16], one: 7, height: 3.2 },
  steam: { every: [3, 9], height: 0.3 },
  /** The clock tower strikes the hour: seconds between two strikes; jump: minutes of the game that pass at once when the time is set. */
  bell: { height: 19.5, every: 1.9, jump: 30 },
};

/**
 * Breath. from: share of stamina below which it is heard, until: above which it is not again. slow, fast: seconds from
 * one breath in to the next, at `from` and with nothing left. in: share of that until it goes out. strength: at both ends.
 */
export const BREATH = { from: 0.35, until: 0.6, slow: 1.7, fast: 0.95, in: 0.42, strength: [0.45, 1] };

/**
 * Music. level: of a piece at full volume, before the slider. quiet: seconds between two pieces, from and to, in the menu and in
 * the city. first: seconds before the first one. fade: seconds; pause is as quick as for every other sound. rain: share of the level a storm takes.
 * ahead: seconds before it is due that a piece is made. every: seconds between two looks. by: keeps every so many samples, on phones and elsewhere.
 * city: hours of the evening and the early morning; calm: m/s at which it may begin, and hurried: beyond which it leaves
 * after `patience` seconds.
 */
export const MUSIC = {
  level: 0.3, quiet: { 'last-ferry': [6, 9], 'grey-water': [120, 300] }, first: { 'last-ferry': 0.5, 'grey-water': 25 },
  fade: { in: 2.5, out: 3, level: 2, pause: 0.25 }, rain: 0.5, ahead: 6, every: 0.25, by: { phone: 2, other: 1 },
  city: { hours: [19.5, 6], calm: 17, hurried: 24, patience: 5 },
};
