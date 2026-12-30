/** How different people drive. Numbers only; what they decide is in traffic.js. */

/**
 * share: how many of all. pace: of the speed a street allows. follow: seconds to the car in front. push, brake: m/s², comfortable.
 * gap: seconds they want free before crossing someone's way. patience: seconds before they go round or sound the horn.
 */
export const DRIVERS = {
  careful: { share: 0.3, pace: 0.82, follow: 1.9, push: 1.5, brake: 2, gap: 1.8, patience: 9, amber: 3 },
  normal: { share: 0.5, pace: 0.95, follow: 1.4, push: 2.1, brake: 2.6, gap: 1.2, patience: 5, amber: 4 },
  // The police on their way to somebody; nobody else, so it has no share.
  police: { share: 0, pace: 1.75, follow: 0.7, push: 4.6, brake: 5, gap: 0.5, patience: 1.5, amber: 9 },
  impatient: { share: 0.2, pace: 1.1, follow: 0.95, push: 2.9, brake: 3.4, gap: 0.7, patience: 2.5, amber: 6 },
};

/** @param {() => number} next 0 to 1 */
export function pickDriver(next) {
  let roll = next();
  for (const [id, spec] of Object.entries(DRIVERS)) {
    if (roll < spec.share) return id;
    roll -= spec.share;
  }
  return 'normal';
}

const NEAREST = 1.6; // metres left to the car in front when standing
const HARDEST = 8.5;

/**
 * Wanted acceleration in m/s² behind something, after the "intelligent driver model" of Treiber, Hennecke and Helbing (2000).
 * @param {{ push: number, brake: number, follow: number }} driver
 * @param {number} v own speed @param {number} wanted speed on a free road @param {number} gap metres, Infinity when nothing is ahead
 * @param {number} ahead speed of what is ahead, along the own way
 */
export function follow(driver, v, wanted, gap = Infinity, ahead = 0, nearest = NEAREST) {
  const free = v <= wanted ? 1 - (v / Math.max(0.1, wanted)) ** 4 : -Math.min(1.6, (v - wanted) * 0.8);
  let push = driver.push * free;
  if (gap < Infinity) {
    const room = Math.max(0.05, gap);
    const keep = nearest + Math.max(0, v * driver.follow + (v * (v - ahead)) / (2 * Math.sqrt(driver.push * driver.brake)));
    push = Math.min(push, driver.push * (Math.min(1, free) - (keep / room) ** 2));
    // Nearly there and hardly moving: stand, and do not creep.
    if (gap < nearest + 0.15 && v < 0.4) push = Math.min(push, -2);
  }
  return Math.max(-HARDEST, push);
}

/** The speed now that still lets the car slow down in time. */
export const speedBefore = (limit, distance, brake) => Math.sqrt(limit * limit + 2 * brake * Math.max(0, distance));

/** Seconds to cover a distance from speed v, speeding up to `most`. */
export function secondsFor(distance, v, push, most) {
  if (distance <= 0) return 0;
  const top = Math.max(v, most);
  const until = Math.max(0, (top * top - v * v) / (2 * push));
  if (distance <= until) return (Math.sqrt(v * v + 2 * push * distance) - v) / push;
  return (top - v) / push + (distance - until) / top;
}
