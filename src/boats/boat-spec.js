/**
 * The motorboat. Metres, kilograms, seconds, radians. points: of the hull that the water carries. draught: how deep it lies at rest.
 * drive: m/s² of the motor ahead and astern, drag by speed and by its square. turn: rad/s at full rudder, hold: how soon a slide ends, 1/s.
 * push: what it takes to tip it against the water. rights: turns it back from its side. trim: speeds at which it begins to plane and does so fully, how far the bow lifts before and then.
 */
export const MOTORBOAT = {
  length: 5.6, width: 2.1, hull: 0.9, mass: 780, draught: 0.34, inertia: { pitch: 2100, yaw: 2300, roll: 420 },
  points: [[-0.72, -0.45, -1.9], [0.72, -0.45, -1.9], [-0.85, -0.45, 2.1], [0.85, -0.45, 2.1], [0, -0.45, 0.2]],
  float: { most: 1, damp: 0.75 },
  drive: { ahead: 4.6, back: 1.7, drag: [0.1, 0.0072], aground: 1.6 },
  turn: { rate: 1.05, ease: 4, answers: 3.2, hold: 1.9, slow: 0.8 },
  trim: { from: 6, full: 12, hump: 6.5, width: 3.2, bow: 0.16, planing: 0.055, bank: 0.022, bankMost: 0.34, push: 34, damp: 3, rights: 14 },
  seat: [0.42, 0.18, 0.36], // the driver's hips
  eye: [0.42, 0.92, 0.3],
  topSpeed: 70, // km/h, for the gauge
  reach: 4.3, // metres to its middle from which it can be boarded
  swim: { seconds: 25, deep: 1.25, speed: 1.5 }, // beside it, after falling or climbing out on open water
};

/**
 * Boats that are always under way. x, z: middle of their line, wide, long: half of it, metres; speed m/s; sees: metres ahead where something stops them; brakes, gathers: m/s²;
 * seen: metres. Their lines keep clear of the docks and of each other.
 */
export const OTHER_BOATS = {
  lines: [
    { x: -462, z: -250, wide: 78, long: 165, size: 1.25, speed: 4.2, paint: 0x8a5a3c, low: 0x3f4a44 },
    { x: -800, z: -190, wide: 190, long: 230, size: 1.75, speed: 5.6, paint: 0x4a6355, low: 0x6a2f28 },
    { x: -468, z: 120, wide: 58, long: 150, size: 1.1, speed: 3.6, paint: 0xa39b86, low: 0x35566b },
  ],
  sees: 26, brakes: 1.6, gathers: 0.7, seen: 420,
};

/** The course in the bay. out: metres from the berth to the start, stray: how far each buoy lies from its place in another city. ghost: its name among the ghosts. */
export const BAY_RUN = {
  out: 34, stray: 12, ghost: 'motorboat',
  buoys: [[-560, -330], [-640, -420], [-900, -440], [-1120, -330], [-1230, -140], [-1120, 20], [-960, 70], [-860, -20], [-760, 70], [-660, -20], [-580, 60], [-570, -140]],
};

/** What bumps do. from: m/s lost at once that leave a mark; each: wear for each m/s beyond; slower: share of the motor that a worn-out boat has lost; hurt: m/s, and health for each beyond; price: dollars; repair: share of the price for a wreck. */
export const BOAT_WEAR = { from: 2.2, each: 0.035, slower: 0.45, hurt: 7, health: 4, price: 2400, repair: 0.2, least: 10, near: 16 };
