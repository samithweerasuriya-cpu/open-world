import { GEARBOX, HANDLING } from '../vehicles/handling.js';
import { createEngine } from '../vehicles/engine.js';
import { cycleSeconds } from './loop-synth.js';
import { engineLoops, ENGINES } from './loops.js';
import { ENGINE, REVERSE, TYRES, WIND } from './spec.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const OPEN = 15000; // Hz, a low-pass that takes nothing

/** One engine as it is heard: three speeds of it, each pulling and coasting, blended. */
function createEngineSound(mixer, type) {
  const { idle, redline, level, low, bright } = ENGINE[type];
  const recording = ENGINE[type].recording ?? type;
  const { speeds } = ENGINES[recording];
  const loops = mixer.createLoops([...engineLoops(recording), 'gear-whine']);
  const engine = createEngine(type);
  const whine = speeds.length * 2;
  return {
    engine,
    loops,
    set(speed) {
      const { rpm, pull, gear } = engine;
      const range = clamp01((rpm - idle) / (redline - idle));
      const fast = clamp01((Math.abs(speed) * 3.6) / HANDLING[type].topSpeed) ** 2;
      const hush = 1 - fast * (GEARBOX.hush.coast + (GEARBOX.hush.pull - GEARBOX.hush.coast) * pull);
      const size = hush * (level.coast + (level.pull - level.coast) * pull) * (low + (1 - low) * range);
      const cutoff = bright[0] * (bright[1] / bright[0]) ** (0.35 * range + 0.65 * pull);
      for (let i = 0; i < speeds.length; i++) {
        // Full at its own speed, gone at the next one.
        const next = rpm < speeds[i] ? speeds[i - 1] : speeds[i + 1];
        const share = next === undefined ? 1 : clamp01(1 - Math.log(rpm / speeds[i]) / Math.log(next / speeds[i]));
        const rate = cycleSeconds(speeds[i]) / cycleSeconds(rpm);
        loops.set(i * 2, size * share * pull, rate, cutoff);
        loops.set(i * 2 + 1, size * share * (1 - pull), rate, cutoff);
      }
      const back = gear < 0 ? clamp01((Math.abs(speed) * 3.6) / REVERSE.speed) : 0;
      loops.set(whine, REVERSE.level * back, 0.3 + 0.7 * back, OPEN);
      loops.update();
    },
  };
}

const ROAD = ['roll-hard', 'roll-planks', 'roll-loose', 'slide-hard', 'slide-loose', 'wind'];
const HARD = { asphalt: true, pavement: true, planks: true, grass: false, soil: false, sand: false };
const MOVING = 0.8; // m/s

/** Everything between the car and the world it moves through: tyres and air. */
function createRoadSound(mixer) {
  const loops = mixer.createLoops(ROAD);
  const rolls = Object.entries(TYRES.roll).map(([surface, { loop, level, cutoff }]) => ({ surface, index: ROAD.indexOf(loop), level, cutoff, share: 0 }));
  const levels = ROAD.map(() => 0);
  const cutoffs = ROAD.map(() => OPEN);
  const [HARD_SLIDE, LOOSE_SLIDE, AIR] = ['slide-hard', 'slide-loose', 'wind'].map((id) => ROAD.indexOf(id));
  const { slide } = TYRES;
  let sliding = 0;
  let hard = 1; // 1 on hard ground, 0 on loose

  return {
    loops,
    levels,
    /** @param {object | null} car as in `update` below */
    update(dt, car) {
      if (!car || car.pace < MOVING) loops.stop();
      else loops.start();
      if (!car) {
        sliding = 0;
        loops.update();
        return;
      }
      const { pace, surface } = car;
      const kmh = pace * 3.6;
      const touching = car.grounded / 4;
      const change = 1 - Math.exp(-dt / TYRES.change);
      levels.fill(0);
      const speed = Math.min(1.3, kmh / TYRES.full) ** 0.8;
      for (const roll of rolls) {
        roll.share += ((roll.surface === surface ? 1 : 0) - roll.share) * change;
        levels[roll.index] += roll.share * roll.level * speed * touching;
      }
      // Surfaces that share a loop also share its brightness, in proportion.
      for (let i = 0; i < HARD_SLIDE; i++) {
        let sum = 0;
        let cutoff = 0;
        for (const roll of rolls) {
          if (roll.index !== i) continue;
          sum += roll.share;
          cutoff += roll.share * roll.cutoff;
        }
        if (sum > 0.01) cutoffs[i] = (cutoff / sum) * (0.35 + 0.65 * Math.min(1, speed));
      }
      hard += ((HARD[surface] ? 1 : 0) - hard) * change;
      const skew = Math.max(clamp01((car.slip - slide.from) / (slide.to - slide.from)), car.locked ? slide.locked : 0);
      const wanted = skew * clamp01((pace - 1) / slide.pace) * touching;
      sliding += (wanted - sliding) * (1 - Math.exp(-dt / (wanted > sliding ? slide.quick : slide.slow)));
      levels[HARD_SLIDE] = slide.hard * sliding * hard;
      levels[LOOSE_SLIDE] = slide.loose * sliding * (1 - hard);
      const gale = clamp01((kmh - WIND.from) / (WIND.to - WIND.from));
      levels[AIR] = WIND.level * gale ** 1.3;
      cutoffs[AIR] = WIND.bright[0] * (WIND.bright[1] / WIND.bright[0]) ** gale;

      for (let i = 0; i < ROAD.length; i++) {
        let rate = 1;
        if (i === HARD_SLIDE) rate = 0.86 + 0.2 * clamp01(pace / 30) + 0.08 * sliding;
        else if (i < HARD_SLIDE) rate = 0.55 + 0.6 * Math.min(1.4, kmh / 80);
        loops.set(i, levels[i], rate, cutoffs[i]);
      }
      loops.update();
    },
  };
}

/**
 * The car someone drives: engine, tyres and wind. Knows nothing of the game, so the listening page uses it too.
 * @param {ReturnType<typeof import('./mixer.js').createMixer>} mixer
 */
export function createCarSounds(mixer) {
  const engines = Object.fromEntries(Object.keys(ENGINE).map((type) => [type, createEngineSound(mixer, type)]));
  const all = Object.values(engines);
  const road = createRoadSound(mixer);
  let current = null; // the engine that runs or is being started
  let cranking = 0; // seconds until it catches

  return {
    /** What the engine is doing, or null while none runs. */
    get engine() {
      return current && cranking <= 0 ? current.engine : null;
    },
    /** Levels of tyres and wind. */
    get levels() {
      return road.levels;
    },
    /**
     * Every frame.
     * @param {number} dt
     * @param {{ type: string, speed: number, throttle: number, grounded: number, pace: number, slip: number, locked: boolean, surface: string, engine?: { rpm: number, pull: number, gear: number } } | null} car
     *   null while no one sits at the wheel; without a type only tyres and wind. speed in m/s, below 0 in reverse; pace the same in any direction;
     *   throttle -1 to 1; grounded: wheels on the ground; slip in degrees; locked: handbrake; surface as in underfoot.js;
     *   engine: what turns in the car, or it is worked out from the speed here
     */
    update(dt, car) {
      const wanted = car?.type ? engines[car.type] : null;
      if (wanted !== current) {
        current?.loops.stop(GEARBOX.off);
        current = wanted;
        if (current) {
          cranking = GEARBOX.crank;
          mixer.play('car-starter', 1);
        }
      }
      if (current && cranking > 0) {
        cranking -= dt;
        if (cranking <= 0) {
          current.engine.begin();
          current.set(0);
          current.loops.start();
        }
      } else if (current) {
        const { engine } = current;
        if (car.engine) {
          // The game's own engine, which drives the car.
          engine.rpm = car.engine.rpm;
          engine.pull = car.engine.pull;
          engine.gear = car.engine.gear;
        } else engine.update(dt, car.speed, car.throttle, car.grounded > 0);
        current.set(car.speed);
      }
      road.update(dt, car);
      for (const sound of all) {
        if (sound === current || !sound.loops.running) continue;
        sound.engine.rpm *= Math.exp(-dt / GEARBOX.off); // switched off: it runs down while it fades
        sound.engine.pull = 0;
        sound.set(0);
      }
    },
  };
}
