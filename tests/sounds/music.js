/**
 * Three short pieces to choose from, for the menu and the city. Only on the listening page: the game does not load this.
 * Notes are numbers in half tones, 69 is 440 Hz. Everything is worked out as plain numbers, like the other sounds.
 */
import { filter, RATE } from '../../src/audio/synth.js';
import { createRng } from '../../src/core/rng.js';

const hz = (note) => 440 * 2 ** ((note - 69) / 12);

/** One note added to the piece. shape: overtones, each [times the pitch, level, seconds until a third is left]. */
function note(out, at, pitch, long, level, { shape, attack = 0.005, release = 0.25, waver = 0 }) {
  const start = Math.floor(at * RATE);
  const count = Math.min(Math.floor((long + release) * RATE), out.length - start);
  for (const [times, size, decay] of shape) {
    const w = (2 * Math.PI * hz(pitch) * times) / RATE;
    if (w > 2.4) continue;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / RATE;
      phase += w * (waver ? 1 + waver * Math.sin(t * 31) * Math.min(1, t * 2) : 1);
      const end = t > long ? Math.max(0, 1 - (t - long) / release) : 1;
      out[start + i] += Math.sin(phase) * size * level * Math.min(1, t / attack) * Math.exp(-t / decay) * end * end;
    }
  }
}
function hit(out, at, rng, { low, high, decay, level, thump = 0 }) {
  const start = Math.floor(at * RATE);
  const count = Math.min(Math.floor(decay * 7 * RATE), out.length - start);
  if (count <= 0) return;
  const noise = Float32Array.from({ length: count }, (_, i) => rng.range(-1, 1) * Math.exp(-i / RATE / decay));
  filter(noise, high, false);
  filter(noise, low, true);
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (46 + 90 * Math.exp(-t / 0.025))) / RATE;
    out[start + i] += noise[i] * level + Math.sin(phase) * thump * Math.exp(-t / 0.13);
  }
}

const KEYS = { shape: [[1, 0.7, 1.4], [2, 0.22, 0.7], [3, 0.1, 0.35], [7.02, 0.06, 0.08]], release: 0.5 };
const PAD = { shape: [[1, 0.4, 30], [1.004, 0.35, 30], [2.003, 0.14, 30], [2.997, 0.06, 30]], attack: 1.6, release: 2.2 };
const BASS = { shape: [[1, 0.8, 0.9], [2, 0.3, 0.4], [3, 0.12, 0.2]], attack: 0.008, release: 0.08 };
const HORN = { shape: [[1, 0.5, 9], [2, 0.4, 8], [3, 0.28, 6], [4, 0.14, 4], [5, 0.07, 3]], attack: 0.07, release: 0.25, waver: 0.0022 };
const KICK = { low: 40, high: 900, decay: 0.012, level: 0.25, thump: 0.75 };
const BRUSH = { low: 900, high: 5200, decay: 0.07, level: 0.3 };
const HAT = { low: 6000, high: 12000, decay: 0.022, level: 0.13 };

export const MUSIC = {
  /** Slow electric piano over brushes, four bars twice. */
  'last-ferry': {
    title: 'Last Ferry', about: 'slow electric piano, bass and brushes; meant for the menu', beat: 60 / 72, bars: 8, echo: [0.31, 0.22],
    play(out, b, rng) {
      const chords = [[50, 65, 69, 72, 76], [43, 65, 69, 71, 76], [48, 64, 67, 71, 74], [45, 64, 67, 72, 74]];
      const tune = [[0, 81, 1.5], [2.5, 79, 0.5], [3, 76, 2], [6, 74, 1], [7, 76, 1], [8, 79, 2.5], [11, 76, 1], [12, 72, 3]];
      for (let bar = 0; bar < 8; bar++) {
        const [root, ...rest] = chords[bar % 4];
        const at = bar * 4 * b;
        rest.forEach((n, i) => {
          note(out, at + i * 0.018, n, b * 2.2, 0.15, KEYS);
          note(out, at + b * 2.67 + i * 0.012, n, b * 1.1, 0.09, KEYS);
        });
        note(out, at, root - 12, b * 1.6, 0.34, BASS);
        note(out, at + b * 2.67, root - 5, b, 0.24, BASS);
        for (let k = 0; k < 4; k++) {
          if (k % 2 === 0) hit(out, at + k * b, rng, KICK);
          else hit(out, at + k * b, rng, BRUSH);
          hit(out, at + (k + 0.67) * b, rng, HAT);
        }
      }
      for (const [at, n, long] of tune) note(out, (at + 16) * b, n, long * b, 0.17, KEYS);
    },
  },
  /** Low pads and a lone horn over the water. */
  'grey-water': {
    title: 'Grey Water', about: 'wide, slow chords and one horn, no drums; meant for walking or the city by night', beat: 60 / 56, bars: 8, echo: [0.54, 0.34],
    play(out, b) {
      const chords = [[38, 57, 62, 65], [34, 58, 62, 65], [41, 57, 60, 65], [36, 55, 60, 64]];
      for (let k = 0; k < 4; k++) for (const n of chords[k]) note(out, k * 8 * b, n, b * 7, n < 45 ? 0.3 : 0.17, PAD);
      for (const [at, n, long] of [[4, 69, 2], [6, 72, 1], [7, 74, 3.5], [13, 70, 1], [14, 69, 2.5], [20, 65, 1], [21, 67, 1], [22, 69, 3], [27, 67, 1.5], [29, 62, 2.5]]) note(out, at * b, n, long * b, 0.13, HORN);
      for (const at of [1, 5.5, 10, 15, 18.5, 24, 30]) note(out, at * b, [86, 81, 89, 82, 84, 88, 79][Math.floor(at / 4.5) % 7], 0.6, 0.05, KEYS);
    },
  },
  /** A steady line for driving. */
  'night-shift': {
    title: 'Night Shift', about: 'steady bass line and drums with short chords; meant for driving', beat: 60 / 104, bars: 12, echo: [0.29, 0.16],
    play(out, b, rng) {
      const line = [0, 0, 12, 0, 10, 7, 0, 3];
      for (let bar = 0; bar < 12; bar++) {
        const root = [40, 40, 43, 38][Math.floor(bar / 2) % 4];
        const at = bar * 4 * b;
        line.forEach((step, i) => note(out, at + (i / 2) * b, root - 12 + step + (i === 7 && bar % 2 ? 2 : 0), b * 0.42, i % 4 === 0 ? 0.36 : 0.25, BASS));
        for (let k = 0; k < 8; k++) {
          if (bar > 1 && (k === 0 || k === 5)) hit(out, at + (k / 2) * b, rng, KICK);
          if (bar > 1 && (k === 2 || k === 6)) hit(out, at + (k / 2) * b, rng, { ...BRUSH, level: 0.42 });
          hit(out, at + (k / 2) * b, rng, { ...HAT, level: k % 2 ? 0.14 : 0.08 });
        }
        if (bar < 4) continue;
        for (const n of [24, 27, 31, 34]) {
          note(out, at + 0.5 * b, root + n, b * 0.2, 0.08, KEYS);
          note(out, at + 2.5 * b, root + n, b * 0.7, 0.08, KEYS);
        }
        if (bar >= 8 && bar % 2 === 0) [[0, 36], [1.5, 34], [2, 31], [4.5, 27], [5, 29], [6, 31]].forEach(([s, n]) => note(out, at + s * b, root + n, b * 0.8, 0.12, HORN));
      }
    },
  },
};

/** @param {keyof typeof MUSIC} id @returns {Float32Array} the whole piece, RATE samples a second */
export function makeMusic(id) {
  const { beat, bars, echo: [late, share], play } = MUSIC[id];
  const out = new Float32Array(Math.ceil((bars * 4 * beat + 3) * RATE));
  play(out, beat, createRng(id));
  const step = Math.floor(late * RATE);
  for (let i = step; i < out.length; i++) out[i] += out[i - step] * share;
  let most = 0;
  for (const v of out) most = Math.max(most, Math.abs(v));
  const fade = RATE * 1.2;
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh((out[i] / most) * 1.25) * 0.8 * Math.min(1, (out.length - i) / fade);
  return out;
}
