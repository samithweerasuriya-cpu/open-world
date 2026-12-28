import { FRAME_LIMIT } from '../config.js';

/**
 * Decides which screen refreshes get a picture, so that pictures come evenly. The rate is always a
 * whole share of the screen's own: 30 is every second refresh at 60 Hz, every fifth at 144 Hz.
 *
 * The screen's rate is measured all the time, because the window can move to another screen. Slow
 * frames look like a slow screen, so the fastest refreshes seen lately count.
 * @param {'screen' | number} limit 'screen' for no limit, otherwise frames per second
 */
export function createFrameLimit(limit = 'screen') {
  const { samples, fastest, spread, startMs, lenience } = FRAME_LIMIT;
  const gaps = new Float64Array(samples);
  const sorted = new Float64Array(samples);
  let count = 0;
  let last = null;
  let drawn = null;

  const measure = () => {
    sorted.set(gaps);
    sorted.sort();
    const typical = sorted[Math.floor(samples * fastest)];
    // Some browsers round to whole milliseconds, so average what lies around it.
    let sum = 0;
    let used = 0;
    for (const gap of sorted) {
      if (gap < typical / spread || gap > typical * spread) continue;
      sum += gap;
      used += 1;
    }
    if (sum > 0) frames.refresh = sum / used;
  };

  const frames = {
    /** 'screen' or frames per second. May change at any time. */
    limit,
    /** Measured milliseconds between two refreshes of the screen. */
    refresh: startMs,
    /** A picture is drawn once in this many refreshes. */
    get every() {
      if (frames.limit === 'screen') return 1;
      return Math.max(1, Math.ceil(1000 / frames.refresh / frames.limit - lenience));
    },
    /**
     * Milliseconds the limit gives each picture, 0 without a limit. The screen's rate only counts when
     * refreshes are skipped: a machine too slow for the limit makes the screen itself look slow.
     */
    get target() {
      if (frames.limit === 'screen') return 0;
      const { every } = frames;
      return Math.max(1000 / frames.limit, every > 1 ? every * frames.refresh : 0);
    },
    /**
     * Call once per refresh. True when this one gets a picture.
     * @param {number} now milliseconds, as requestAnimationFrame gives them
     */
    due(now) {
      if (last !== null && now > last) {
        gaps[count % samples] = now - last;
        count += 1;
        if (count % samples === 0) measure();
      }
      last = now;
      // By time, not by counting: after a late frame the next one must not wait a whole turn again.
      if (drawn !== null && frames.limit !== 'screen' && now - drawn < (frames.every - 0.5) * frames.refresh) return false;
      drawn = now;
      return true;
    },
  };
  return frames;
}
