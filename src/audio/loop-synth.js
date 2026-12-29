import { even, filter, RATE, thin } from './synth.js';

/**
 * Makes sounds without an end: the last sample leads into the first. Every filter runs over the end of the
 * sound before it reaches the start, so that it is already swinging there.
 */
const LEAD = 0.12; // seconds a filter gets to settle
const SIZE = 0.17; // root mean square of every loop, so that levels mean the same for all
const PEAK = 0.95;

/** The sound with its own end put in front. */
function lead(loop, seconds = LEAD) {
  const front = Math.min(loop.length, Math.round(seconds * RATE));
  const out = new Float32Array(front + loop.length);
  out.set(loop.subarray(loop.length - front));
  out.set(loop, front);
  return out;
}

/** Only what swings near `hz`, added to `out`; a high `q` rings longer. */
function resonate(out, data, hz, q, level) {
  const w = (2 * Math.PI * Math.min(hz, RATE * 0.45)) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const b = (level * alpha) / (1 + alpha);
  const a1 = (2 * Math.cos(w)) / (1 + alpha);
  const a2 = (alpha - 1) / (1 + alpha);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b * (x - x2) + a1 * y1 + a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] += y;
  }
}

/** All loops equally strong, and none above PEAK. */
function finish(data, length) {
  const out = data.slice(data.length - length);
  let sum = 0;
  let most = 0;
  for (let i = 0; i < length; i++) {
    sum += out[i] * out[i];
    most = Math.max(most, Math.abs(out[i]));
  }
  const k = Math.min(SIZE / Math.sqrt(sum / length), PEAK / most);
  for (let i = 0; i < length; i++) out[i] *= k;
  return out;
}

/** Seconds of one engine cycle, two turns of the crankshaft. */
export const cycleSeconds = (rpm) => 120 / rpm;

/**
 * An engine at one speed: every cylinder pushes a burst of gas into a pipe that rings.
 * fires: when each cylinder fires, as shares of a cycle, and how strong; uneven ones make it burble.
 * pipe: [hz, q, level] of what rings. burst: seconds a burst takes to fade. rough: how much bursts differ.
 * drive: how hard the pull distorts. hiss: air sucked in while pulling. All engine speeds made with an equal
 * `rng` have the same bursts, so that two of them played in step add up to one engine.
 * @returns {{ pull: Float32Array, coast: Float32Array }}
 */
export function synthesiseEngine({ fires, pipe, burst, rough, drive, hiss, dull }, rpm, cycles, rng) {
  const cycle = cycleSeconds(rpm) * RATE;
  const length = Math.round(cycle * cycles);
  const push = new Float32Array(length);
  const air = new Float32Array(length);
  const fall = Math.exp(-1 / (burst * RATE));
  const rise = 1 - Math.exp(-1 / (0.0004 * RATE));
  const reach = Math.ceil(burst * 6 * RATE);
  for (let n = 0; n < cycles; n++) {
    for (const [when, size] of fires) {
      const from = Math.floor((n + when + (rng.next() - 0.5) * 0.012 * rough) * cycle + length) % length;
      let strength = size * (1 + (rng.next() - 0.5) * rough);
      let open = 0;
      for (let i = 0, at = from; i < reach; i++) {
        open += (1 - open) * rise;
        push[at] += open * strength;
        air[at] += open * strength;
        strength *= fall;
        if (++at === length) at = 0;
      }
    }
  }
  // Any noise will do; a cheap one, since this is a million samples.
  let seed = Math.floor(rng.next() * 2 ** 31);
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    air[i] *= (seed >> 8) / 2 ** 23;
    push[i] += air[i] * 0.25;
  }
  const source = lead(push);
  const rung = new Float32Array(source.length);
  for (const [hz, q, level] of pipe) resonate(rung, source, hz, q, level);
  even(rung, 1);

  const pull = new Float32Array(rung.length);
  const breath = lead(air);
  filter(breath, 900, true);
  even(breath, hiss);
  for (let i = 0; i < pull.length; i++) pull[i] = Math.tanh(rung[i] * drive) + breath[i];
  filter(pull, 45, true); // the distortion shifts the middle
  filter(rung, 45, true);
  filter(rung, dull, false);
  return { pull: finish(pull, length), coast: finish(rung, length) };
}

/**
 * Hiss, rumble and squeal, from noise.
 * noise: [low, high] Hz. tones: [hz, q, level] picked out of it. knocks: [per loop, hz, seconds, level], evenly
 * spaced. grains: [per second, seconds, level], uneven little clicks. waver: how much it swells and sinks.
 * steady: [[hz, level, turn], ...], pure tones on top, moved to the nearest pitch that fits the loop; turn: radians by which
 * one starts later, so that many do not all rise at once.
 * drive: rounds off peaks. coarse: keeps only every so many samples, for a loop without highs.
 * @returns {Float32Array}
 */
export function synthesiseHum({ seconds, noise: [low, high], tones, knocks, grains, steady, waver = 0, drive = 0, coarse = 1 }, rng) {
  const length = Math.round(seconds * RATE);
  const loop = new Float32Array(length);
  for (let i = 0; i < length; i++) loop[i] = rng.next() * 2 - 1;
  if (grains) {
    const [often, decay, level] = grains;
    const fall = Math.exp(-1 / (decay * RATE));
    const hit = new Float32Array(length);
    for (let n = Math.round(often * seconds); n > 0; n--) {
      let at = Math.floor(rng.next() * length);
      let size = 0.1 + 0.9 * rng.next() ** 4;
      for (let i = Math.ceil(decay * 5 * RATE); i > 0; i--) {
        hit[at] += size;
        size *= fall;
        if (++at === length) at = 0;
      }
    }
    for (let i = 0; i < length; i++) loop[i] *= 1 - level + level * 3 * hit[i];
  }
  let data = lead(loop);
  if (tones) {
    const picked = new Float32Array(data.length);
    for (const [hz, q, level] of tones) resonate(picked, data, hz, q, level * Math.sqrt(q));
    data = picked;
  }
  filter(data, low, true);
  filter(data, high, false);
  even(data, 1);
  const front = data.length - length;
  if (knocks) {
    const [count, hz, decay, level] = knocks;
    for (let n = 0; n < count; n++) {
      const from = Math.round((n * length) / count);
      const size = level * (0.8 + 0.4 * rng.next());
      for (let i = 0; i < decay * 7 * RATE; i++) {
        data[front + ((from + i) % length)] += size * Math.min(1, i / 40) * Math.exp(-i / (decay * RATE)) * Math.sin((2 * Math.PI * hz * i) / RATE);
      }
    }
  }
  if (steady) {
    for (const [hz, level, turn = 0] of steady) {
      const step = (2 * Math.PI * Math.round(hz * seconds)) / length;
      for (let i = 0; i < data.length; i++) data[i] += level * Math.sin((i - front) * step + turn);
    }
  }
  if (drive) {
    even(data, drive);
    for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i]);
  }
  if (waver) {
    const turns = [2, 3, 5].map((times) => [(2 * Math.PI * times) / length, rng.next() * 2 * Math.PI]);
    for (let i = 0; i < length; i++) {
      let swell = 0;
      for (const [step, shift] of turns) swell += Math.sin(i * step + shift);
      data[front + i] *= 1 + (waver / 3) * swell;
    }
  }
  const done = finish(data, length);
  return coarse === 1 ? done : thin(lead(done), coarse).slice(-length / coarse);
}
