import { AUTO_QUALITY } from '../config.js';

const LEVELS = ['low', 'medium', 'high'];
const IGNORE = 0.25; // seconds; a hidden window, not a slow frame

/**
 * Watches frame times and asks for a lower level when they stay slow. It never steps up again,
 * so the picture does not flicker between levels.
 * @param {{ level: () => string, lower: (name: string) => void }} hooks
 */
export function createAutoQuality({ level, lower }) {
  let settling = AUTO_QUALITY.settle;
  let slowFor = 0;
  let average = 0;
  const auto = {
    enabled: false,
    /** Start again, for example after a level change: new shaders make the first frames slow. */
    reset() {
      settling = AUTO_QUALITY.settle;
      slowFor = 0;
      average = 0;
    },
    /** @param {number} dt seconds since the last frame while playing */
    update(dt) {
      if (!auto.enabled || dt > IGNORE) return;
      if (settling > 0) {
        settling -= dt;
        return;
      }
      average = average ? average + (dt - average) * Math.min(1, dt * 4) : dt;
      slowFor = average * 1000 > AUTO_QUALITY.slowFrameMs ? slowFor + dt : 0;
      const next = LEVELS[LEVELS.indexOf(level()) - 1];
      if (slowFor < AUTO_QUALITY.seconds || !next) return;
      auto.reset();
      lower(next);
    },
  };
  return auto;
}
