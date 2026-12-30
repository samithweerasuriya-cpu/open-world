/** Every piece of music for the listening page: those of the game, and one the game does not play. */
import { PIECES, VERSIONS } from '../../src/audio/music-pieces.js';
import { BASS, BRUSH, HAT, hit, HORN, KEYS, KICK, makePiece, note } from '../../src/audio/music-synth.js';

export const MUSIC = {
  ...PIECES,
  /** A steady line for driving. */
  'night-shift': {
    title: 'Night Shift', about: 'steady bass line and drums with short chords; not in the game, it repeats too soon for a race', beat: 60 / 104, bars: 12, echo: [0.29, 0.16],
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
export const versionsOf = (id) => (id in PIECES ? VERSIONS : 1);
/** @param {keyof typeof MUSIC} id @returns {{ data: Float32Array, rate: number }} */
export const makeMusic = (id, version) => makePiece(MUSIC[id], id, version);
