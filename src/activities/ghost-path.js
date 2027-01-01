/**
 * The way a car took through a race, as text: position and rotation ten times a second, and once more at the finish.
 * Seven 16-bit numbers a sample, about 45 kB for four minutes.
 */
export const GHOST_RATE = 10;
const NUMBERS = 7;
const METRE = 50; // steps of 2 cm, up to 655 m from the middle
const WIDE = 20; // 5 cm out to 1638 m, tagged only when a route leaves the old range
const TURN = 32767;
/** The longest race whose way is kept, in seconds. A longer one keeps its best time without a ghost. */
export const LONGEST_GHOST = 900;

/** How many samples a race of this time has: one at the start of each tenth of a second, and one at the finish. */
export const samplesFor = (time) => Math.floor(time * GHOST_RATE + 1e-6) + 2;
const MOST_SAMPLES = samplesFor(LONGEST_GHOST);
/** Characters of the longest path as text. */
export const MOST_PATH_TEXT = Math.ceil((MOST_SAMPLES * NUMBERS * 2) / 3) * 4 + 1;

export function createPath() {
  const data = new Int16Array(MOST_SAMPLES * NUMBERS);
  let count = 0;
  let scale = METRE;
  return {
    clear() { count = 0; scale = METRE; },
    get count() {
      return count;
    },
    /** @returns {boolean} false when there is no room for more: the race takes too long to keep */
    add(p, q) {
      if ((count + 1) * NUMBERS > data.length) return false;
      const at = count * NUMBERS;
      if (scale === METRE && Math.max(Math.abs(p.x), Math.abs(p.z)) > 655) {
        scale = WIDE;
        for (let i = 0; i < at; i += NUMBERS) {
          data[i] = Math.round(data[i] * WIDE / METRE);
          data[i + 2] = Math.round(data[i + 2] * WIDE / METRE);
        }
      }
      data[at] = Math.round(p.x * scale);
      data[at + 1] = Math.round(p.y * METRE);
      data[at + 2] = Math.round(p.z * scale);
      data[at + 3] = Math.round(q.x * TURN);
      data[at + 4] = Math.round(q.y * TURN);
      data[at + 5] = Math.round(q.z * TURN);
      data[at + 6] = Math.round(q.w * TURN);
      count += 1;
      return true;
    },
    toText() {
      const bytes = new Uint8Array(data.buffer, 0, count * NUMBERS * 2);
      let text = '';
      for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
      return (scale === WIDE ? '~' : '') + btoa(text);
    },
  };
}

/** @returns {Int16Array | null} null unless it holds exactly the samples a race of this time has */
export function readPath(text, time) {
  if (typeof text !== 'string' || !Number.isFinite(time) || time <= 0 || time > LONGEST_GHOST) return null;
  let raw;
  try {
    raw = atob(text.startsWith('~') ? text.slice(1) : text);
  } catch {
    return null;
  }
  if (raw.length !== samplesFor(time) * NUMBERS * 2) return null;
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const path = new Int16Array(bytes.buffer);
  if (text.startsWith('~')) path.scale = WIDE;
  return path;
}

/** Where the car was, smoothly between two samples. `position` and `rotation` are written to. */
export function placeAt(path, total, time, position, rotation) {
  const last = path.length / NUMBERS - 1;
  const t = Math.max(0, Math.min(total, time));
  const i = Math.min(last - 1, Math.floor(t * GHOST_RATE));
  const from = i / GHOST_RATE;
  const to = i + 1 === last ? total : (i + 1) / GHOST_RATE;
  const share = to > from ? Math.min(1, (t - from) / (to - from)) : 1;
  const [a, b] = [i * NUMBERS, (i + 1) * NUMBERS];
  const mix = (k) => path[a + k] + (path[b + k] - path[a + k]) * share;
  const scale = path.scale ?? METRE;
  position.set(mix(0) / scale, mix(1) / METRE, mix(2) / scale);
  // The same turn can be written with either sign.
  let same = 0;
  for (let k = 3; k < 7; k++) same += path[a + k] * path[b + k];
  const sign = same < 0 ? -1 : 1;
  const turn = (k) => path[a + k] * (1 - share) + sign * path[b + k] * share;
  rotation.set(turn(3), turn(4), turn(5), turn(6)).normalize();
}
