import { BEDS, SWAY } from './spec.js';

/**
 * A slow, uneven swell between 0 and 1: up, down and up again, never twice alike.
 * @param {() => number} random
 * @param {{ up: number[], down: number[] }} pace seconds, shortest and longest
 */
export function createSway(random, { up, down }) {
  const between = ([least, most]) => least + (most - least) * random();
  let rising = random() < 0.5;
  let from = random();
  let to = from;
  let seconds = 0;
  let time = 0;
  return {
    value: from,
    update(dt) {
      time += dt;
      if (time >= seconds) {
        from = this.value;
        rising = !rising;
        to = rising ? 1 - SWAY.uneven * random() : SWAY.uneven * random();
        seconds = between(rising ? up : down);
        time = 0;
      }
      const t = time / seconds;
      this.value = from + (to - from) * t * t * (3 - 2 * t);
    },
  };
}

/** Shares of nothing, for `createPlaces().at` to fill in. */
export const noPlace = () => ({ city: 0, waves: 0, boardwalk: 0, wasteland: 0, industry: 0, rain: 0 });

/**
 * The sound of a place that never stops. The loops themselves are even hiss and hum; all that swells and
 * sinks is made while playing, so there is no pattern that comes back. Knows nothing of the game.
 * @param {ReturnType<typeof import('./mixer.js').createMixer>} mixer
 * @param {() => number} [random] 0 to 1
 */
export function createBeds(mixer, random = Math.random) {
  const beds = Object.entries(BEDS).map(([place, parts]) => ({
    place, parts,
    loops: mixer.createLoops(parts.map(({ loop }) => loop), 'ambience'),
    sways: parts.map(({ sway }) => createSway(random, sway)),
  }));
  const shares = noPlace();
  return {
    /** What is heard now, still on its way to where the listener is. */
    shares,
    /**
     * Some times a second.
     * @param {number} dt seconds since the last time
     * @param {ReturnType<typeof noPlace>} around where the listener is
     */
    update(dt, around) {
      const follow = 1 - Math.exp(-dt / SWAY.change);
      for (const place in shares) shares[place] += (around[place] - shares[place]) * follow;
      for (const { place, parts, loops, sways } of beds) {
        if (around[place] < SWAY.least && shares[place] < SWAY.least) loops.stop(SWAY.fade);
        else loops.start(SWAY.fade);
        if (!loops.running) continue;
        for (let i = 0; i < parts.length; i++) {
          const { level, low, bright, speed = 1, only } = parts[i];
          sways[i].update(dt);
          const { value } = sways[i];
          const share = only ? shares[only] : shares[place];
          loops.set(i, level * share * (low + (1 - low) * value), speed * (1 + SWAY.pitch * (value - 0.5)), bright[0] * (bright[1] / bright[0]) ** value);
        }
        loops.update();
      }
    },
  };
}
