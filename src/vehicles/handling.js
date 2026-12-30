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

/** The saloon with a stronger engine and brakes. Every car can get away from it: the coupe on the straight, the others off the road and round corners. */
HANDLING.patrol = {
  ...HANDLING.saloon, mass: 1520, acceleration: 6.2, topSpeed: 160, brake: 10,
  engine: { ...HANDLING.saloon.engine, gears: [50, 86, 124, 158, 240] },
};
