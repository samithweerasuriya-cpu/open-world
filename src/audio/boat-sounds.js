import { engineLoops, ENGINES } from './loops.js';
import { cycleSeconds } from './loop-synth.js';
import { OUTBOARD as O } from './spec.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** The motorboat: a small outboard that sits at one speed of its own, and the water along the hull. */
export function createBoatSounds(mixer) {
  const { speeds } = ENGINES[O.recording];
  const loops = mixer.createLoops([...engineLoops(O.recording), 'sea-near', 'wind']);
  const water = speeds.length * 2;
  let rpm = O.idle;
  let running = false;
  return {
    get rpm() {
      return running ? rpm : 0;
    },
    /** Every frame. @param {{ speed: number, throttle: number, wet: number, plane: number } | null} boat null while nobody sits in it */
    update(dt, boat) {
      if (Boolean(boat) !== running) {
        running = Boolean(boat);
        if (running) {
          loops.start();
          mixer.play('car-starter', 0.5);
          rpm = O.idle * 0.6;
        } else loops.stop(0.3);
      }
      if (boat) {
        loops.start(); // they may be made only now
        const fast = clamp01(Math.abs(boat.speed) / O.fast);
        const pull = Math.abs(boat.throttle);
        // Out of the water the screw has nothing to hold on to, and the motor howls.
        const wanted = O.idle + (O.redline - O.idle) * Math.min(1, 0.45 * pull + 0.5 * fast + (boat.wet < 0.3 ? 0.3 * pull : 0));
        rpm += (wanted - rpm) * (1 - Math.exp(-dt * (wanted > rpm ? 3.2 : 2)));
        const size = O.level * (0.45 + 0.55 * clamp01((rpm - O.idle) / (O.redline - O.idle)));
        for (let i = 0; i < speeds.length; i++) {
          const next = rpm < speeds[i] ? speeds[i - 1] : speeds[i + 1];
          const share = next === undefined ? 1 : clamp01(1 - Math.log(rpm / speeds[i]) / Math.log(next / speeds[i]));
          const rate = (cycleSeconds(speeds[i]) / cycleSeconds(rpm)) * O.pitch;
          loops.set(i * 2, size * share * pull, rate, O.bright);
          loops.set(i * 2 + 1, size * share * (1 - pull), rate, O.bright * 0.7);
        }
        loops.set(water, O.water * fast ** 0.8 * boat.wet, 0.8 + 0.5 * fast, 1200 + 3000 * fast);
        loops.set(water + 1, O.wind * fast ** 1.5, 0.9 + 0.3 * fast, 1400 + 1500 * fast);
      }
      loops.update();
    },
  };
}
