import { GRAVITY, HEALTH } from '../config.js';

const share = (speed, { safe, fatal }) => HEALTH.max * Math.max(0, (speed - safe) / (fatal - safe));

/** @param {number} loss m/s lost in one crash @returns {number} health lost */
export const crashDamage = (loss) => share(loss, HEALTH.crash);

/** @param {number} speed m/s straight down on landing @returns {number} health lost */
export const fallDamage = (speed) => share(speed, HEALTH.fall);

/** @param {number} height metres @returns {number} landing speed in m/s */
export const landingSpeed = (height) => Math.sqrt(2 * GRAVITY * height);

/**
 * Health component. Anything that hurts goes through `damage`.
 * @param {(hit: { amount: number, cause: string, health: number }) => void} [onDamage]
 */
export function createHealth(onDamage) {
  let calm = 0; // seconds since the last damage
  return {
    value: HEALTH.max,
    least: 0, // above 0, scripted drives cannot be knocked out
    cause: null,
    /** @param {number} amount @param {string} cause for example 'crash' or 'fall' */
    damage(amount, cause) {
      if (!(amount > 0) || this.value <= 0) return;
      const before = this.value;
      this.value = Math.max(this.least, before - amount);
      this.cause = cause;
      calm = 0;
      onDamage?.({ amount: before - this.value, cause, health: this.value });
    },
    restore() {
      this.value = HEALTH.max;
      this.cause = null;
    },
    update(dt) {
      calm += dt;
      const limit = HEALTH.max * HEALTH.healsTo;
      if (this.value > 0 && this.value < limit && calm > HEALTH.healDelay) {
        this.value = Math.min(limit, this.value + HEALTH.healRate * dt);
      }
    },
  };
}

/**
 * Finds crashes from a car's velocity alone. A crash spreads over a few physics steps, so speed is
 * compared with a moment earlier, and one crash is only charged once.
 */
export function createCrashMeter() {
  const size = HEALTH.crash.steps;
  const past = Array.from({ length: size }, () => ({ x: 0, y: 0, z: 0 }));
  let count = 0;
  let charged = 0;
  let quiet = 0;
  return {
    /** Call after moving the car by hand, so the jump is not taken for a crash. */
    reset() {
      count = 0;
      charged = 0;
    },
    /**
     * @param {{ x: number, y: number, z: number }} v velocity after this physics step
     * @returns {number} health to take now
     */
    step(v) {
      // Speed lost along the old direction, so a bounce counts for more and a glance for less.
      let loss = 0;
      if (count > 0) {
        const old = past[count < size ? 0 : count % size];
        const speed = Math.hypot(old.x, old.y, old.z);
        if (speed > 0) loss = speed - (old.x * v.x + old.y * v.y + old.z * v.z) / speed;
      }
      const slot = past[count % size];
      slot.x = v.x;
      slot.y = v.y;
      slot.z = v.z;
      count += 1;

      const total = crashDamage(loss);
      quiet = total > 0 ? 0 : quiet + 1;
      if (quiet > size) charged = 0;
      const extra = Math.max(0, total - charged);
      charged += extra;
      return extra;
    },
  };
}
