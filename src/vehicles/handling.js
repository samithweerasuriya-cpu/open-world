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
 */

/** Raise when a value below or the race course changes, so that older best times are no longer compared. */
export const HANDLING_VERSION = 1;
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
    suspension: { stiffness: 24, compression: 2.3, relaxation: 3, restLength: 0.56, travel: 0.42 },
  },
};
