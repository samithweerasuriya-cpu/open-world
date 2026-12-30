/** The music of the game. Each piece can be played in two ways, so that a repeat does not sound the same; `loud` makes all of them equally loud. */
import { BASS, BRUSH, HAT, hit, HORN, KEYS, KICK, note, PAD } from './music-synth.js';

export const VERSIONS = 2;

/** Notes given as [beat, note, beats]. */
const sing = (out, b, tune, level, shape, from = 0) => {
  for (const [at, n, long] of tune) note(out, (from + at) * b, n, long * b, level, shape);
};

const FERRY = [
  {
    chords: [[50, 65, 69, 72, 76], [43, 65, 69, 71, 76], [48, 64, 67, 71, 74], [45, 64, 67, 72, 74]],
    tune: [[16, 81, 1.5], [18.5, 79, 0.5], [19, 76, 2], [22, 74, 1], [23, 76, 1], [24, 79, 2.5], [27, 76, 1], [28, 72, 3]],
  },
  { // other chords, picked note by note, and a tune that begins at once
    chords: [[41, 64, 67, 69, 72], [43, 65, 69, 71, 76], [40, 62, 67, 71, 74], [45, 61, 64, 67, 71]],
    tune: [
      [1, 72, 0.5], [1.5, 76, 2.5], [6, 74, 1], [7, 71, 1], [8, 74, 2.5], [11, 71, 1], [12, 73, 2.5], [16, 84, 1.5], [17.5, 81, 0.5], [18, 79, 2],
      [21, 76, 1], [22, 74, 2], [25, 74, 1], [26, 79, 2], [28, 76, 1.5], [29.5, 73, 0.5], [30, 69, 1.8],
    ],
  },
];
const WATER = [
  {
    chords: [[38, 57, 62, 65], [34, 58, 62, 65], [41, 57, 60, 65], [36, 55, 60, 64]],
    horn: [[4, 69, 2], [6, 72, 1], [7, 74, 3.5], [13, 70, 1], [14, 69, 2.5], [20, 65, 1], [21, 67, 1], [22, 69, 3], [27, 67, 1.5], [29, 62, 2.5]],
    bells: [[1, 86], [5.5, 81], [10, 89], [15, 82], [18.5, 84], [24, 88], [30, 79]],
  },
  { // darker chords, the horn answers from above, and slow bells climb through each chord
    chords: [[38, 57, 60, 65], [43, 58, 62, 67], [34, 57, 62, 65], [33, 57, 60, 64]],
    horn: [[2, 74, 2], [4, 72, 1], [5, 69, 2.8], [10, 67, 1], [11, 70, 3.5], [18, 65, 1], [19, 69, 1], [20, 74, 2.8], [26, 72, 1.5], [28, 69, 3]],
    bells: [],
  },
];

export const PIECES = {
  /** Slow electric piano over brushes, eight bars. */
  'last-ferry': {
    title: 'Last Ferry', about: 'slow electric piano, bass and brushes; plays in the start menu', beat: 60 / 72, bars: 8, echo: [0.31, 0.22], loud: [1, 0.62],
    play(out, b, rng, version) {
      const { chords, tune } = FERRY[version];
      for (let bar = 0; bar < 8; bar++) {
        const [root, ...rest] = chords[bar % 4];
        const at = bar * 4 * b;
        if (version === 0) {
          rest.forEach((n, i) => {
            note(out, at + i * 0.018, n, b * 2.2, 0.15, KEYS);
            note(out, at + b * 2.67 + i * 0.012, n, b * 1.1, 0.09, KEYS);
          });
        } else {
          [0, 1, 2, 3, 2, 1].forEach((n, i) => note(out, at + i * 0.667 * b, rest[n], b * 1.6, i ? 0.1 : 0.14, KEYS));
        }
        if (version === 0) {
          note(out, at, root - 12, b * 1.6, 0.34, BASS);
          note(out, at + b * 2.67, root - 5, b, 0.24, BASS);
        } else {
          for (const [k, up, long, level] of [[0.02, 0, 0.9, 0.3], [1.67, -5, 0.5, 0.2], [2, 0, 1.2, 0.26], [3.67, 7, 0.3, 0.16]]) note(out, at + k * b, root - 12 + up, long * b, level, BASS);
        }
        for (let k = 0; k < 4; k++) {
          if (version === 1) hit(out, at + (k + 0.02) * b, rng, { ...BRUSH, level: k % 2 ? 0.26 : 0.12, decay: k % 2 ? 0.07 : 0.16 });
          else if (k % 2 === 0) hit(out, at + k * b, rng, KICK);
          else hit(out, at + k * b, rng, BRUSH);
          hit(out, at + (k + 0.67) * b, rng, HAT);
        }
      }
      sing(out, b, tune, 0.17, KEYS);
    },
  },
  /** Low pads and a lone horn over the water, eight bars. */
  'grey-water': {
    title: 'Grey Water', about: 'wide, slow chords and one horn, no drums; plays in the city from evening to early morning', beat: 60 / 56, bars: 8, echo: [0.54, 0.34], loud: [0.74, 0.7],
    play(out, b, rng, version) {
      const { chords, horn, bells } = WATER[version];
      for (let k = 0; k < 4; k++) {
        for (const n of chords[k]) note(out, k * 8 * b, n, b * 7, n < 45 ? 0.3 : 0.17, PAD);
        if (version === 1) [1, 2, 3, 1].forEach((n, i) => note(out, (k * 8 + 0.5 + i * 1.5) * b, chords[k][n] + (i === 3 ? 24 : 12), b, 0.05, KEYS));
      }
      sing(out, b, horn, 0.13, HORN);
      for (const [at, n] of bells) note(out, at * b, n, 0.6, 0.05, KEYS);
    },
  },
};
