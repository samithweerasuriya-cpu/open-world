/**
 * Makes sounds as plain numbers, without Web Audio, so they can be made while loading and checked in tests.
 * A sound is a list of layers added up:
 *
 *   { noise: [low, high], at, attack, decay, level }           hiss between two frequencies
 *   { modes: [[hz, decay, level], ...], at, attack, level }    ringing: wood, metal, a thump
 *   { grains: [low, high], count, over, at, decay, level }     many tiny clicks: grit, leaves, debris
 *   { glide: [[s, hz], ...], swell: [[s, size], ...], overtones: [level, ...], tremble: [hz, deep], rasp }
 *                                                              a voice or a horn: its pitch and size go from point to point
 *
 * `at`, `attack`, `over` in seconds. `decay`: seconds until a third is left. `drop`: a mode starts this
 * much higher and falls to its pitch, as when something gives way. `vary`: how far variants may differ.
 * `drive`, beside `layers`: rounds off the peaks of the whole sound, so a heavy blow is louder at the same
 * peak and its thump gains overtones that small speakers can play. 1 is slight, 3 is strong.
 * `echo`, beside `layers`: [[seconds, level, hz], ...], duller copies of the whole, as from walls far away.
 * `coarse`: keeps only every so many samples, for a sound without highs.
 * Sounds without an end are made in loop-synth.js.
 */
export const RATE = 32000;
const COARSE = 0.4; // of the new rate: what is left below it when a sound is thinned
const FADE_OUT = 0.006;
const HEARD = 7.5; // times its decay, after which a layer is over: 65 dB down
const STEADY = 0.002; // of its pitch: a mode that has dropped this close no longer moves
const PEAK = 0.95;

/** Two-pole filter over the whole list, in place. */
export function filter(data, hz, high) {
  const w = (2 * Math.PI * Math.min(hz, RATE * 0.45)) / RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b1 = (high ? -(1 + cos) : 1 - cos) / a0;
  const b0 = Math.abs(b1) / 2;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = y;
  }
}

/** Filtering takes power away with the width of the band; this makes `level` mean the same for every band. */
export function even(data, level) {
  let most = 0;
  for (let i = 0; i < data.length; i++) {
    const size = data[i] < 0 ? -data[i] : data[i];
    if (size > most) most = size;
  }
  if (most === 0) return;
  const k = level / most;
  for (let i = 0; i < data.length; i++) data[i] *= k;
}

/** Fewer samples for a sound without highs: every `by`th one, after taking out what they could not hold. */
export function thin(data, by) {
  for (let i = 0; i < 2; i++) filter(data, (RATE / by) * COARSE, false);
  const out = new Float32Array(Math.ceil(data.length / by));
  for (let i = 0; i < out.length; i++) out[i] = data[i * by];
  return out;
}

const LAYERS = {
  noise(part, { noise: [low, high], attack = 0.001, decay }, vary, rng) {
    const rise = Math.max(1, attack * RATE);
    const fall = Math.exp(-1 / (decay * vary(0.2) * RATE));
    let size = 1;
    for (let i = 0; i < part.length; i++) {
      part[i] = (rng.next() * 2 - 1) * (i < rise ? i / rise : (size *= fall));
    }
    filter(part, low * vary(), true);
    filter(part, high * vary(), false);
  },
  modes(part, { modes, attack = 0.0006, drop = 0 }, vary) {
    const together = vary(); // one thing keeps its shape: mostly all pitches move together
    for (const [hz, decay, level] of modes) {
      const step = (2 * Math.PI * hz * together * vary(0.15)) / RATE;
      const fall = Math.exp(-1 / (decay * vary(0.8) * RATE));
      const settle = Math.exp(-1 / (0.012 * RATE));
      let size = level * vary(2);
      let extra = drop;
      let angle = 0;
      const rise = attack * RATE;
      const end = Math.min(part.length, Math.ceil(decay * HEARD * RATE));
      let i = 0;
      for (; i < end && (extra > STEADY || i < rise); i++) {
        angle += step * (1 + extra);
        extra *= settle;
        size *= fall;
        part[i] += Math.sin(angle) * size * (i < rise ? i / rise : 1);
      }
      // From here on the pitch is steady, and each sample follows from the last two.
      const turn = 2 * Math.cos(step) * fall;
      const shrink = fall * fall;
      let before = Math.sin(angle) * size;
      let now = Math.sin(angle + step) * size * fall;
      for (; i < end; i++) {
        part[i] += now;
        const next = turn * now - shrink * before;
        before = now;
        now = next;
      }
    }
  },
  glide(part, { glide, swell, overtones, tremble: [often, deep] = [0, 0], rasp = 0 }, vary, rng) {
    const pitch = vary();
    const pace = vary(1.5);
    const hz = follow(glide);
    const size = follow(swell);
    let angle = 0;
    let rough = 0;
    for (let i = 0; i < part.length; i++) {
      const t = (i / RATE) * pace;
      angle += (2 * Math.PI * hz(t) * pitch) / RATE;
      // Each overtone follows from the two before it, which is much quicker than a sine for each.
      const turn = 2 * Math.cos(angle);
      let below = 0;
      let tone = Math.sin(angle);
      let v = 0;
      for (let k = 0; k < overtones.length; k++) {
        v += overtones[k] * tone;
        const next = turn * tone - below;
        below = tone;
        tone = next;
      }
      v *= size(t);
      if (deep) v *= 1 + deep * Math.sin(2 * Math.PI * often * t);
      if (rasp) {
        rough += (rng.next() * 2 - 1 - rough) * 0.03;
        v *= 1 + rasp * 8 * rough;
      }
      part[i] = v;
    }
  },
  grains(part, { grains: [low, high], count, over, decay = 0.0015 }, vary, rng) {
    const length = Math.ceil(decay * 5 * RATE);
    const fall = Math.exp(-1 / (decay * RATE));
    for (let n = Math.round(count * vary(1.5)); n > 0; n--) {
      const from = Math.floor(rng.next() ** 1.5 * over * RATE); // more at the start
      let size = 0.15 + 0.85 * rng.next() ** 3; // few large ones
      for (let i = from; i < Math.min(part.length, from + length); i++) {
        part[i] += (rng.next() * 2 - 1) * size;
        size *= fall;
      }
    }
    filter(part, low * vary(), true);
    filter(part, high * vary(), false);
  },
};

/** Reads a list of [seconds, value] from left to right. */
function follow(points) {
  let i = 0;
  return (t) => {
    while (i < points.length - 2 && t > points[i + 1][0]) i += 1;
    const [t0, v0] = points[i];
    const [t1, v1] = points[i + 1];
    return v0 + (v1 - v0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  };
}

/** Seconds until nothing is left of a layer. */
const lengthOf = ({ modes, swell, attack = 0, over = 0, decay = 0.0015 }) =>
  swell ? swell[swell.length - 1][0] * 1.3 :
  attack + over + HEARD * 1.2 * (modes ? Math.max(...modes.map((mode) => mode[1])) : decay) + 0.004;

/**
 * @param {{ seconds: number, layers: object[], vary?: number, drive?: number, echo?: number[][], coarse?: number }} make
 * @param {{ next: () => number }} rng decides everything random, so a sound is the same on every start
 * @returns {Float32Array} between -PEAK and PEAK, at RATE samples a second, divided by `coarse`
 */
export function synthesise({ seconds, layers, vary: amount = 0.07, drive = 0, echo, coarse = 1 }, rng) {
  const out = new Float32Array(Math.ceil(seconds * RATE));
  const vary = (share = 1) => 1 + (rng.next() * 2 - 1) * amount * share;
  for (const layer of layers) {
    const from = Math.round((layer.at ?? 0) * vary(2) * RATE);
    if (from >= out.length) continue;
    const part = new Float32Array(Math.min(out.length - from, Math.ceil(lengthOf(layer) * RATE)));
    LAYERS[layer.noise ? 'noise' : layer.modes ? 'modes' : layer.glide ? 'glide' : 'grains'](part, layer, vary, rng);
    even(part, layer.level * vary(2.5));
    for (let i = 0; i < part.length; i++) out[from + i] += part[i];
  }
  if (drive) {
    even(out, drive);
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]);
  }
  if (echo) {
    const whole = out.slice();
    const copy = new Float32Array(out.length);
    for (const [late, level, hz] of echo) {
      copy.set(whole);
      filter(copy, hz, false);
      const from = Math.round(late * RATE);
      for (let i = from; i < out.length; i++) out[i] += copy[i - from] * level;
    }
  }
  const done = coarse === 1 ? out : thin(out, coarse);
  const fade = (FADE_OUT * RATE) / coarse;
  for (let i = 0; i < fade; i++) done[done.length - 1 - i] *= i / fade;
  even(done, PEAK);
  return done;
}
