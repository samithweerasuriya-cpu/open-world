/**
 * Makes music as plain numbers: notes and drums added up, then an echo. Notes are numbers in half tones, 69 is 440 Hz.
 * The pieces are in music-pieces.js.
 */
import { createRng } from '../core/rng.js';
import { filter, RATE, thin } from './synth.js';

const hz = (note) => 440 * 2 ** ((note - 69) / 12);

/** One note added to the piece. shape: overtones, each [times the pitch, level, seconds until a third is left]. */
export function note(out, at, pitch, long, level, { shape, attack = 0.005, release = 0.25, waver = 0 }) {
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
/** One beat of a drum: hiss between two frequencies, and a thump that falls in pitch. */
export function hit(out, at, rng, { low, high, decay, level, thump = 0 }) {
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

export const KEYS = { shape: [[1, 0.7, 1.4], [2, 0.22, 0.7], [3, 0.1, 0.35], [7.02, 0.06, 0.08]], release: 0.5 };
export const PAD = { shape: [[1, 0.4, 30], [1.004, 0.35, 30], [2.003, 0.14, 30], [2.997, 0.06, 30]], attack: 1.6, release: 2.2 };
export const BASS = { shape: [[1, 0.8, 0.9], [2, 0.3, 0.4], [3, 0.12, 0.2]], attack: 0.008, release: 0.08 };
export const HORN = { shape: [[1, 0.5, 9], [2, 0.4, 8], [3, 0.28, 6], [4, 0.14, 4], [5, 0.07, 3]], attack: 0.07, release: 0.25, waver: 0.0022 };
export const KICK = { low: 40, high: 900, decay: 0.012, level: 0.25, thump: 0.75 };
export const BRUSH = { low: 900, high: 5200, decay: 0.07, level: 0.3 };
export const HAT = { low: 6000, high: 12000, decay: 0.022, level: 0.13 };

/**
 * @param {{ beat: number, bars: number, echo: [number, number], loud?: number[], play: Function }} piece
 * @param {string} seed @param {number} [version] which way it is played @param {number} [by] keeps only every so many samples
 * @returns {{ data: Float32Array, rate: number }} the whole piece
 */
export function makePiece({ beat, bars, echo: [late, share], loud, play }, seed, version = 0, by = 1) {
  const out = new Float32Array(Math.ceil((bars * 4 * beat + 3) * RATE));
  play(out, beat, createRng(`${seed}-${version}`), version);
  const step = Math.floor(late * RATE);
  for (let i = step; i < out.length; i++) out[i] += out[i - step] * share;
  let most = 0;
  for (const v of out) most = Math.max(most, Math.abs(v));
  const fade = RATE * 1.2;
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh((out[i] / most) * 1.25) * 0.8 * (loud?.[version] ?? 1) * Math.min(1, (out.length - 1 - i) / fade);
  return { data: by > 1 ? thin(out, by) : out, rate: RATE / by };
}
