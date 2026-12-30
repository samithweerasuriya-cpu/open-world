import { GEARBOX, HANDLING } from './handling.js';

const KMH = 3.6;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Engine and gearbox of one car. It follows the speed of the wheels, and says how much force it has for them. Only the player's car
 * has one. With classic driving it only follows, for the sound; with the standard one (`standard`) it drives the car.
 * @param {keyof typeof HANDLING} type
 */
export function createEngine(type) {
  const { idle, redline, gears, lazy } = HANDLING[type].engine;
  const top = HANDLING[type].topSpeed;
  let shifting = 0; // seconds left of a change, during which the engine does not pull
  let since = 0; // seconds since the last change
  let last = 0; // the last change: 1 up, -1 down, 0 none yet
  let pressed = 0; // seconds the throttle has been held down without a break
  let road = 0; // km/h
  let mood = 0; // how hard the car has been driven lately, 0 to 1

  /** Engine speed if the wheels turned it directly in this gear. */
  const turned = (kmh, gear) => {
    if (gear > 0) return (kmh / gears[gear - 1]) * redline;
    const share = kmh / (HANDLING[type].reverseSpeed * 1.15);
    return share > 1 ? idle : share * redline; // rolling back after a spin, faster than reverse goes: clutch down
  };

  /** What the engine gives at this share of its redline. */
  const forceAt = (share) => {
    if (share > GEARBOX.limit) return 0;
    const line = GEARBOX.force;
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i];
      if (share > x && i < line.length - 1) continue;
      const [x0, y0] = line[i - 1];
      return y0 + (y - y0) * Math.min(1, (share - x0) / (x - x0));
    }
    return 1;
  };

  const change = (step) => {
    engine.gear += step;
    last = Math.sign(step);
    since = 0;
    if (step > 0) shifting = GEARBOX.shift;
    else if (engine.standard) shifting = GEARBOX.shift * 0.6;
  };

  const engine = {
    rpm: 0,
    /** How hard it pulls, 0 to 1. */
    pull: 0,
    /** 1 is the first, -1 is reverse. */
    gear: 1,
    /** Force on the wheels, against the smooth curve of the traffic: 1 is the same. */
    force: 1,
    /** Slowdown with the throttle off, the same way. */
    drag: 1,
    /** It drives the car, see driving-mode.js. */
    standard: false,
    /** Changed by hand. */
    manual: false,
    /** @param {1 | -1} step by hand; it refuses a gear in which the engine would turn too fast @returns {boolean} */
    shift(step) {
      const gear = engine.gear + step;
      if (engine.gear < 1 || gear < 1 || gear > gears.length || since < GEARBOX.shift || turned(road, gear) > redline * GEARBOX.limit) return false;
      change(step);
      return true;
    },
    /** It has just caught: a short rev above idle. */
    begin() {
      engine.rpm = idle * GEARBOX.flare;
      engine.pull = 0;
      engine.gear = 1;
      engine.force = engine.drag = 1;
      shifting = mood = last = pressed = 0;
      since = GEARBOX.pause;
    },
    /**
     * @param {number} dt
     * @param {number} speed m/s, below 0 in reverse
     * @param {number} throttle -1 to 1, as the driver holds it; against the direction of travel it brakes
     * @param {boolean} [onGround] whether the driven wheels have something to push against
     */
    update(dt, speed, throttle, onGround = true) {
      const kmh = Math.abs(speed) * KMH;
      road = kmh;
      const backwards = speed < -0.5 || (speed < 0.5 && throttle < 0);
      const wanted = backwards ? (speed <= 0.8 ? Math.max(0, -throttle) : 0) : Math.max(0, throttle);
      // Close to its top speed a car has less left to give, but it still pulls.
      const effort = wanted * (1 - GEARBOX.settle * clamp01(kmh / top) ** 2);
      mood = Math.max(wanted, mood - (dt / GEARBOX.calm) * (1 - wanted));
      pressed = wanted > GEARBOX.firm ? pressed + dt : 0;
      since += dt;
      shifting = Math.max(0, shifting - dt);

      if (backwards !== engine.gear < 0) {
        engine.gear = backwards ? -1 : 1;
        since = last = 0;
      } else if (engine.gear > 1 && kmh < GEARBOX.stand) {
        change(1 - engine.gear);
      } else if (!engine.manual && engine.gear > 0 && onGround && since > GEARBOX.pause) {
        // Gently driven, it changes up early; pulled hard, it uses the whole range.
        const up = redline * (GEARBOX.early + (GEARBOX.late - GEARBOX.early) * mood);
        const now = turned(kmh, engine.gear);
        // Going back on the last change must wait, or a speed held by touching the key makes the gears hunt.
        const settled = since > GEARBOX.keep || pressed > GEARBOX.insist || throttle < 0;
        if (engine.gear < gears.length && now > up && (last >= 0 || settled || now > redline * GEARBOX.late)) change(1);
        else if (engine.standard && engine.gear > 1 && pressed > GEARBOX.kick.after && now < redline * GEARBOX.kick.weak && turned(kmh, engine.gear - 1) < redline * GEARBOX.kick.below) change(-1);
        else if (engine.gear > 1 && turned(kmh, engine.gear - 1) < up * GEARBOX.down && (last <= 0 || settled || now < idle * GEARBOX.low)) change(-1);
      }

      const share = turned(kmh, Math.max(1, engine.gear)) / redline;
      // In first and in reverse the clutch slips, so the engine never labours.
      engine.force = engine.gear < 0 ? 1 : (shifting > 0 ? GEARBOX.slack : 1) * (engine.gear === 1 && share < 0.7 ? Math.max(1.05, forceAt(share)) : forceAt(share));
      engine.drag = engine.manual && engine.gear > 0 ? 0.55 + 0.9 * Math.min(1.2, share) : 1;
      const held = shifting > 0 || (engine.standard && engine.force === 0) ? 0 : effort;
      engine.pull += (held - engine.pull) * (1 - Math.exp(-dt / GEARBOX.answer));
      // Below walking pace the clutch slips, so the engine may turn faster than the wheels.
      const clutch = idle + (redline * GEARBOX.launch - idle) * held * (1 - clamp01(kmh / GEARBOX.launchUntil));
      const target = onGround ? Math.max(clutch, turned(kmh, engine.gear)) : idle + (redline * 0.95 - idle) * wanted;
      engine.rpm += (Math.min(redline, target) - engine.rpm) * (1 - Math.exp(-dt / lazy));
    },
  };
  return engine;
}
