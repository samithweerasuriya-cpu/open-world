/**
 * All car handling values. Edit, save, reload the page. Display names are in names.js.
 *
 * With ?debug=1 you can also change most of them live from the console, for example
 *   openWorld.handling.coupe.rearGrip = 0.9
 * (mass, centre of mass and suspension need a reload).
 *
 * How to change the feel:
 *   more tail-out        lower rearGrip, or lower handbrakeGrip
 *   less twitchy         lower steerHigh, or lower steerSpeed
 *   more planted         raise frontGrip and rearGrip together, or raise downforce
 *   softer ride          lower suspension.stiffness (raise restLength and travel to match)
 *   slower weight shift  lower suspension.compression and relaxation
 *   more lean            raise bodyRoll
 *   standard driving     `standard` replaces values of the same name that classic uses, and LOAD.loss says how much moving weight counts
 */

/** Raise when a value below or the race course changes, so that older best times are no longer compared. 1 was classic driving, 2 is the standard. */
export const HANDLING_VERSION = 2;
// From here to HANDLING: only for standard driving, not for classic, see driving-mode.js. The sound uses GEARBOX too.

/**
 * How every gearbox works. In the automatic, kick: held down for `after` seconds, an engine below the share `weak` of its redline
 * takes a lower gear, if that one turns below the share `below`.
 * force: what an engine gives at these shares of its redline, against the car's `acceleration`; limit: beyond this one it cuts out.
 * early, late: share of the redline at which it changes up, gently driven and at full throttle. down: it changes down
 * when the lower gear would turn slower than this share of that. pause: seconds between two changes.
 * keep: seconds before it goes back on a change, unless the throttle is pressed beyond `firm` for `insist` seconds, or the
 * engine would turn faster than `late` or slower than `low` times idle, or it brakes. stand: km/h below which it is back in first. shift: seconds of one, during which
 * the engine pulls with only `slack` of its force. answer: seconds until it pulls. launch: share of the redline at which the clutch slips when
 * it moves off, until `launchUntil` km/h. flare: times idle, just after starting. settle: share of its effort that is
 * gone at top speed. hush: share of the level that is gone there, pulling and coasting, since
 * top speed is held for a long time. calm: seconds until the gearbox believes that the driver has eased off, so it does not change
 * with every touch of the key. crank: seconds of the starter. off: seconds to stand still.
 */
export const GEARBOX = {
  early: 0.42, late: 0.93, down: 0.45, kick: { after: 1.6, weak: 0.3, below: 0.68 }, slack: 0.25, pause: 0.55, keep: 10, firm: 0.9, insist: 3, low: 1.1, stand: 4, shift: 0.16, answer: 0.07, calm: 2,
  force: [[0, 0.3], [0.2, 0.62], [0.35, 0.92], [0.5, 1.03], [0.7, 1.09], [0.93, 1.0], [1, 0.9]], limit: 1.01,
  launch: 0.42, launchUntil: 22, flare: 1.9, settle: 0.5, hush: { pull: 0.12, coast: 0.4 }, crank: 0.42, off: 0.4,
};

/**
 * Weight that moves about: braking puts it on the front wheels, a bend on the outer ones. answer: share of the way in one step.
 * grip: with even load, which makes up for what bends lose. loss: grip a wheel loses, against its load, for every doubling of it. most: loads beyond this count as this.
 */
export const LOAD = { grip: 1.07, answer: 0.25, loss: 0.14, most: 2.5 };

/** Springs near the end of their travel. from: share of it. catch, hold: how much more they are damped there, going in and coming back. */
export const SPRINGS = { from: 0.45, catch: 0.9, hold: 1.6 };

/** In the air a car turns itself level, so that it lands on its wheels. level: per s², calm: per second. within: only while its own up still points this far up; steeper, it falls as it falls. */
export const AIR = { level: 9, calm: 2.2, within: 0.75 };

/**
 * What hard hits do to the car the player drives. from: m/s lost in one hit, below which nothing happens. power: share of the engine that one full
 * hit on the front takes, never leaving less than `least`. pull: degrees at the wheels for a full hit on one side, at most `pullMost`, fully from `pullFrom` m/s.
 * burst: m/s lost at which the tyre next to the hit loses its air. flatGrip: what is left of its grip, flatDrag: m/s² it slows, sinks: metres.
 */
export const HARM = { from: 7, power: 0.2, least: 0.65, pull: 0.09, pullMost: 0.16, pullFrom: 14, burst: 14, flatGrip: 0.8, flatDrag: 0.5, sinks: 0.07 };

export const HANDLING = {
  saloon: {
    mass: 1450, // kg

    acceleration: 5.6, // m/s² from standstill, fades toward topSpeed
    topSpeed: 150, // km/h
    reverseSpeed: 35, // km/h
    brake: 9.5, // m/s²
    engineBraking: 1.3, // m/s² slowdown with no throttle
    hillAssist: 0.6, // share of a slope the engine cancels
    drive: 'front', // front, rear or all
    // idle, redline: turns a minute. gears: km/h at the redline in each. lazy: seconds until the engine follows
    engine: { idle: 780, redline: 6000, gears: [48, 82, 118, 150, 230], lazy: 0.09 },

    steerLow: 32, // degrees at walking pace
    steerHigh: 5, // degrees at top speed
    steerSpeed: 2.6, // how fast the wheels turn, per second

    frontGrip: 0.92,
    rearGrip: 1.02,
    handbrakeGrip: 0.5, // rear grip while the handbrake is on
    handbrake: 6, // m/s² from the rear wheels
    slideLimit: 55, // degrees of slide before the car catches itself; null lets it spin
    downforce: 0.2, // extra weight at top speed, as a share of the car's weight

    looseGrip: 0.6, // grip multiplier on dirt and gravel
    wetGrip: 0.84, // the same on wet streets; races are driven on dry ones
    looseDrag: 3.2, // m/s² extra slowdown on dirt and gravel

    centreOfMass: -0.18, // metres above the hull's middle; lower resists rolling over
    bodyRoll: 0.75, // 0 stays flat, 1 is the full lean the tyres would cause
    bodyPitch: 1.6, // extra dive under braking and squat under power
    standard: { bodyRoll: 0.95, bodyPitch: 2.3 },
    suspension: { stiffness: 23, compression: 2.1, relaxation: 2.7, restLength: 0.42, travel: 0.36 },
  },

  coupe: {
    mass: 1240,

    acceleration: 7.7,
    topSpeed: 195,
    reverseSpeed: 40,
    brake: 11,
    engineBraking: 1.2,
    hillAssist: 0.5,
    drive: 'rear',
    engine: { idle: 950, redline: 7400, gears: [62, 98, 135, 172, 202, 300], lazy: 0.05 },

    steerLow: 34,
    steerHigh: 4.8,
    steerSpeed: 3.3,

    frontGrip: 1.12,
    rearGrip: 1.08,
    handbrakeGrip: 0.45,
    handbrake: 6,
    slideLimit: null,
    downforce: 0.4,

    looseGrip: 0.45,
    wetGrip: 0.74,
    looseDrag: 5,

    centreOfMass: -0.16,
    bodyRoll: 0.95,
    bodyPitch: 1.6,
    standard: { bodyRoll: 1.25, bodyPitch: 2.5 },
    suspension: { stiffness: 33, compression: 2.8, relaxation: 3.5, restLength: 0.32, travel: 0.25 },
  },

  offroader: {
    mass: 2350,

    acceleration: 4.8,
    topSpeed: 130,
    reverseSpeed: 30,
    brake: 8,
    engineBraking: 1.5,
    hillAssist: 1,
    drive: 'all',
    engine: { idle: 620, redline: 4500, gears: [40, 72, 108, 133, 200], lazy: 0.14 },

    steerLow: 31,
    steerHigh: 5.5,
    steerSpeed: 2.1,

    frontGrip: 0.8,
    rearGrip: 0.9,
    handbrakeGrip: 0.45,
    handbrake: 5,
    slideLimit: 42,
    downforce: 0.1,

    looseGrip: 0.95,
    wetGrip: 0.9,
    looseDrag: 0.8,

    centreOfMass: -0.32,
    bodyRoll: 0.7,
    bodyPitch: 1.2,
    standard: { bodyRoll: 0.82, bodyPitch: 1.5 },
    suspension: { stiffness: 17, compression: 1.7, relaxation: 2.2, restLength: 0.6, travel: 0.5 },
  },

  towtruck: {
    mass: 3900,

    acceleration: 4.2,
    topSpeed: 115,
    reverseSpeed: 25,
    brake: 7.5,
    engineBraking: 1.6,
    hillAssist: 1,
    drive: 'rear',
    engine: { idle: 540, redline: 3400, gears: [32, 52, 76, 100, 168], lazy: 0.16 },

    steerLow: 36,
    steerHigh: 5.5,
    steerSpeed: 2,

    frontGrip: 0.84,
    rearGrip: 0.96,
    handbrakeGrip: 0.5,
    handbrake: 5,
    slideLimit: 38,
    downforce: 0.1,

    looseGrip: 0.75,
    wetGrip: 0.84,
    looseDrag: 1.8,

    centreOfMass: -0.4,
    bodyRoll: 0.6,
    bodyPitch: 1,
    standard: { bodyRoll: 0.75, bodyPitch: 1.4 },
    suspension: { stiffness: 24, compression: 2.3, relaxation: 3, restLength: 0.56, travel: 0.42 },
  },
};

/**
 * Light, its engine behind the back wheels. That weight presses them down as long as it pulls, so it shoots out of bends; without throttle in a bend the
 * tail comes round, slowly, until `slideLimit` catches it. tail: only this car has it. pull: more grip at the back at full throttle, lift: grip lost there
 * without throttle, from: km/h at which that begins and is complete, answer: seconds until it comes, or goes again.
 */
HANDLING.rear = {
  mass: 1080,

  acceleration: 7.9,
  topSpeed: 185,
  reverseSpeed: 38,
  brake: 11,
  engineBraking: 1.6,
  hillAssist: 0.5,
  drive: 'rear',
  engine: { idle: 900, redline: 6800, gears: [58, 94, 132, 168, 290], lazy: 0.06 },

  steerLow: 34,
  steerHigh: 5,
  steerSpeed: 3.2,

  frontGrip: 1.12,
  rearGrip: 1.14,
  handbrakeGrip: 0.45,
  handbrake: 6,
  slideLimit: 34,
  downforce: 0.25,
  tail: { pull: 0.1, lift: 0.24, from: [35, 60], answer: 0.22 },

  looseGrip: 0.62,
  wetGrip: 0.78,
  looseDrag: 3.6,

  centreOfMass: -0.17,
  bodyRoll: 0.9,
  bodyPitch: 1.8,
  standard: { bodyRoll: 1.15, bodyPitch: 2.8 },
  suspension: { stiffness: 29, compression: 2.6, relaxation: 3.3, restLength: 0.34, travel: 0.27 },
};

/** Heavier than the tow truck and stronger, but nothing on it happens at once. */
HANDLING.firetruck = {
  ...HANDLING.towtruck,
  mass: 6800, acceleration: 4.4, topSpeed: 122, brake: 7.2,
  engine: { idle: 520, redline: 3200, gears: [34, 56, 82, 108, 176], lazy: 0.18 },
  steerSpeed: 1.8, bodyRoll: 0.5, standard: { bodyRoll: 0.62, bodyPitch: 1.2 },
};

/** Tall and soft: it leans, and is in no hurry. */
HANDLING.icecream = {
  ...HANDLING.towtruck,
  mass: 2500, acceleration: 3.4, topSpeed: 96, brake: 7,
  engine: { idle: 700, redline: 4400, gears: [28, 46, 68, 92, 140], lazy: 0.13 },
  steerLow: 38, steerSpeed: 2.4, bodyRoll: 0.7, standard: { bodyRoll: 0.95, bodyPitch: 1.8 },
};

/** The harbour tractor: slow and strong, and it turns in its own length. */
HANDLING.hauler = {
  ...HANDLING.towtruck,
  mass: 4600, acceleration: 4.2, topSpeed: 68, reverseSpeed: 30, brake: 7.5,
  engine: { idle: 560, redline: 3200, gears: [22, 40, 61, 99], lazy: 0.1 },
  steerLow: 50, steerHigh: 14, steerSpeed: 2.2, bodyRoll: 0.45, standard: { bodyRoll: 0.55, bodyPitch: 1.1 },
};

/** Light, on long soft springs: it flies far and lands softly, and nothing on loose ground slows it. */
HANDLING.buggy = {
  ...HANDLING.offroader,
  mass: 640, acceleration: 7.2, topSpeed: 138, brake: 9, engineBraking: 1.4, drive: 'rear',
  engine: { idle: 900, redline: 6200, gears: [42, 70, 100, 132, 205], lazy: 0.06 },
  steerLow: 34, steerHigh: 6, steerSpeed: 3.2,
  frontGrip: 0.84, rearGrip: 0.88, slideLimit: 38, looseGrip: 1, looseDrag: 0.4,
  centreOfMass: -0.28, bodyRoll: 0.6, standard: { bodyRoll: 0.72, bodyPitch: 1.6 },
  suspension: { stiffness: 16, compression: 1.6, relaxation: 2, restLength: 0.62, travel: 0.52 },
};

/** Slow, and it steers with all wheels: the back ones turn the other way by the share `rearSteer`, so that it turns almost on the spot. */
HANDLING.sweeper = {
  ...HANDLING.towtruck,
  mass: 3300, acceleration: 3, topSpeed: 48, reverseSpeed: 24, brake: 7,
  engine: { idle: 620, redline: 3400, gears: [15, 28, 43, 70], lazy: 0.08 },
  steerLow: 56, steerHigh: 12, steerSpeed: 1.6, rearSteer: 1, bodyRoll: 0.5, standard: { bodyRoll: 0.6, bodyPitch: 1.2 },
};

/**
 * Two wheels. lean: base: metres between them, ahead: radians it leans before it turns; most: radians it leans at most, stand: on its stand; answer: how quickly it follows a bend, fastest: radians a second; strong, weak: radians/s² that hold it
 * when ridden and when parked. wheelie: full throttle lifts the front wheel by `angle`, all of it below `from` m/s and nothing above `to`; seconds until it is up.
 */
HANDLING.bike = {
  ...HANDLING.coupe,
  mass: 260, acceleration: 10.5, topSpeed: 178, reverseSpeed: 8, brake: 10.5, engineBraking: 1.6, drive: 'rear',
  engine: { idle: 1100, redline: 9400, gears: [58, 88, 118, 146, 172, 255], lazy: 0.03 },
  steerLow: 30, steerHigh: 3.4, steerSpeed: 3.6,
  frontGrip: 1.2, rearGrip: 1.24, handbrakeGrip: 0.7, handbrake: 6, slideLimit: 16, downforce: 0.2, looseGrip: 0.6, looseDrag: 1.6, wetGrip: 0.76,
  centreOfMass: -0.12, bodyRoll: 0, bodyPitch: 0.15, standard: { bodyRoll: 0, bodyPitch: 0.25 },
  suspension: { stiffness: 34, compression: 3.4, relaxation: 4.2, restLength: 0.3, travel: 0.2 },
  lean: { base: 1.42, ahead: 0.2, most: 0.78, stand: 0.14, answer: 7, fastest: 3.6, strong: 90, weak: 22, wheelie: { angle: 0.36, from: 8, to: 20, seconds: 0.5, strong: 30 } },
};

/**
 * Low and wide, with its engine in front of the back wheels, and the fastest of all.
 * wing: the air presses it down: grip more by the share `grip`, from none at the first to all at the second of `pace` (km/h). nerve: share of the
 * rear grip that full throttle takes when slow, all of it below the first of `calm`, none above the second. flap: stands up when it brakes above `from` km/h; slow: m/s² it takes off at
 * top speed; answer: seconds until it stands. scrape: a wheel whose spring gives by `step` metres at once has met an edge, which takes the share `loss` of its speed.
 */
HANDLING.wedge = {
  mass: 1310,

  acceleration: 10,
  topSpeed: 210, // faster, and one crash knocks its driver out
  reverseSpeed: 40,
  brake: 12,
  engineBraking: 1.7,
  hillAssist: 0.5,
  drive: 'rear',
  engine: { idle: 1050, redline: 8000, gears: [74, 110, 147, 182, 217, 322], lazy: 0.04 },

  steerLow: 32,
  steerHigh: 4.4,
  steerSpeed: 3.6,

  frontGrip: 1.13,
  rearGrip: 1.13,
  handbrakeGrip: 0.45,
  handbrake: 6,
  slideLimit: 30,
  downforce: 0.3,
  wing: { pace: [60, 170], grip: 0.3, nerve: 0.5, calm: [60, 110] },
  flap: { from: 90, slow: 4, answer: 0.16 },
  scrape: { step: 0.045, loss: 0.13 },

  looseGrip: 0.42,
  wetGrip: 0.72,
  looseDrag: 6.5,

  centreOfMass: -0.13,
  bodyRoll: 0.7,
  bodyPitch: 1.2,
  standard: { bodyRoll: 0.85, bodyPitch: 1.7 },
  suspension: { stiffness: 44, compression: 3.2, relaxation: 4, restLength: 0.26, travel: 0.18 },
};

/**
 * Long, heavy and calm, on springs that the driver can set. ride: only this car has it. low, high: metres it sinks or rises, and what that does to its
 * grip, its lean and the drag of loose ground; pace: m/s at which it goes up or down.
 */
HANDLING.estate = {
  mass: 2480,

  acceleration: 5.7,
  topSpeed: 175,
  reverseSpeed: 32,
  brake: 9.2,
  engineBraking: 1.4,
  hillAssist: 1,
  drive: 'all',
  engine: { idle: 600, redline: 5200, gears: [46, 78, 112, 150, 182, 260], lazy: 0.12 },

  steerLow: 32,
  steerHigh: 4.8,
  steerSpeed: 2.2,

  frontGrip: 0.86,
  rearGrip: 0.97,
  handbrakeGrip: 0.46,
  handbrake: 5,
  slideLimit: 40,
  downforce: 0.15,
  ride: { low: { by: -0.07, grip: 1.05, lean: 0.65, drag: 1.4 }, high: { by: 0.16, grip: 0.93, lean: 1.45, drag: 0.5 }, pace: 0.12 },

  looseGrip: 0.88,
  wetGrip: 0.89,
  looseDrag: 1.4,

  centreOfMass: -0.34,
  bodyRoll: 0.7,
  bodyPitch: 1.1,
  standard: { bodyRoll: 0.85, bodyPitch: 1.5 },
  suspension: { stiffness: 18, compression: 2, relaxation: 2.6, restLength: 0.52, travel: 0.42 },
};

/** A short, light two-seater. Long top gear for the eastern straight. */
HANDLING.roadster = {
  ...HANDLING.coupe, mass: 960, acceleration: 8.6, topSpeed: 196, brake: 10.8, slideLimit: 34,
  engine: { idle: 970, redline: 6900, gears: [58, 97, 142, 182, 270], lazy: 0.07 },
};

/** The saloon with a stronger engine and brakes. */
HANDLING.patrol = {
  ...HANDLING.saloon, mass: 1520, acceleration: 6.2, topSpeed: 160, brake: 10,
  engine: { ...HANDLING.saloon.engine, gears: [50, 86, 124, 158, 240] },
};
