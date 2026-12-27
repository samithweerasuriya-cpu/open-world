import { PLAYER, STAMINA } from '../config.js';

/** Stamina component, from 0 to 1. Running out slows a sprint to a jog, never to a stop. */
export function createStamina() {
  let rest = STAMINA.refillDelay; // seconds since it was last used
  return {
    value: 1,
    exhausted: false, // from empty until there is enough to sprint again
    /**
     * One physics step on foot or in a car.
     * @param {boolean} sprinting asked to sprint, and moving
     * @returns {number} speed for a sprint, in m/s
     */
    update(sprinting, dt) {
      if (sprinting && !this.exhausted) this.use(dt / STAMINA.sprintSeconds);
      else {
        rest += dt;
        if (rest > STAMINA.refillDelay) this.value = Math.min(1, this.value + dt / STAMINA.refillSeconds);
        if (this.value >= STAMINA.sprintAgain) this.exhausted = false;
      }
      if (this.exhausted) return PLAYER.jogSpeed;
      return PLAYER.jogSpeed + (PLAYER.sprintSpeed - PLAYER.jogSpeed) * Math.min(1, this.value / STAMINA.tiredBelow);
    },
    use(amount) {
      this.value = Math.max(0, this.value - amount);
      if (this.value === 0) this.exhausted = true;
      rest = 0;
    },
    restore() {
      this.value = 1;
      this.exhausted = false;
    },
  };
}
