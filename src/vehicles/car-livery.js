import { POLICE_WORD } from '../names.js';

const BAND = 0x1d4a50;
const EDGE = 0xc98a2b;
const LETTER = 0xe8e4d6;
const HOUSING = 0x1b1f21;
export const LENSES = [0xb06a1a, 0x2c6f8c]; // amber and sea blue, unlit

/** Letters on a grid three wide and five high: [x0, y0, x1, y1] of each stroke, y up. */
const STROKES = {
  P: [[0, 0, 0.7, 5], [0.7, 4.3, 3, 5], [0.7, 2, 3, 2.7], [2.3, 2.7, 3, 4.3]],
  O: [[0, 0, 0.7, 5], [2.3, 0, 3, 5], [0.7, 4.3, 2.3, 5], [0.7, 0, 2.3, 0.7]],
  L: [[0, 0, 0.7, 5], [0.7, 0, 3, 0.7]],
  I: [[1.15, 0, 1.85, 5]],
  C: [[0, 0, 0.7, 5], [0.7, 4.3, 3, 5], [0.7, 0, 3, 0.7]],
  E: [[0, 0, 0.7, 5], [0.7, 4.3, 3, 5], [0.7, 2.2, 2.6, 2.9], [0.7, 0, 3, 0.7]],
};

/**
 * What a police car has on top of its shape: a dark band along the sides with an amber edge, the word on the doors, and the lights on the roof.
 * @param {import('../world/geo-builder.js').GeoBuilder} target @param {object} skin from createSkin @param {number} bar metres the lights stand behind the middle @param {number} detail 2 near, 1 far, 0 at the horizon
 */
export function addLivery(target, skin, bar, detail = 2) {
  const { belt, c, sill, wheel, arch } = skin;
  const [z0, z1] = [wheel.front + arch + 0.05, wheel.back - arch - 0.05];
  const [low, high] = [sill + 0.27, belt - 0.05];
  skin.strip(target, z0, z1, low, high, 0.006, BAND);
  if (detail) skin.strip(target, z0, z1, low - 0.03, low, 0.007, EDGE);
  if (detail > 1) {
    const size = (high - low - 0.07) / 5;
    const wide = POLICE_WORD.length * 4 - 1;
    for (const side of [-1, 1]) {
      // Read from outside: from the front to the back on the left side of the car, the other way on the right.
      const from = (z0 + z1) / 2 + (side * wide * size) / 2;
      const at = (x, y) => {
        const p = skin.side(from - side * x * size, low + 0.035 + y * size, 0.012);
        return [side * p[0], p[1], p[2]];
      };
      [...POLICE_WORD].forEach((letter, i) => {
        for (const [x0, y0, x1, y1] of STROKES[letter]) {
          const rows = Math.ceil(y1 - y0); // short pieces, as the door is curved
          for (let r = 0; r < rows; r++) {
            const [a, b] = [y0 + ((y1 - y0) * r) / rows, y0 + ((y1 - y0) * (r + 1)) / rows];
            target.quad(at(i * 4 + x0, a), at(i * 4 + x1, a), at(i * 4 + x1, b), at(i * 4 + x0, b), LETTER);
          }
        }
      });
    }
  }
  const top = belt + c.height + 0.05;
  const z = (c.t0 + c.t1) / 2 - 0.5 + bar;
  target.box(0, top - 0.02, z, 1.12, 0.05, 0.24, HOUSING, { bottom: true });
  for (const side of [-1, 1]) target.box(side * 0.36, top + 0.03, z, 0.38, 0.085, 0.2, LENSES[side < 0 ? 0 : 1], { topX: 0.34, topZ: 0.14 });
  target.box(0, top + 0.03, z, 0.3, 0.06, 0.18, HOUSING, { topZ: 0.14 });
}

/** Where the two roof lights are, from the middle of the hull. */
export const roofLights = (body) => ({ x: 0.36, y: body.hull / 2 + body.cabin.height + 0.13, z: (body.cabin.t0 + body.cabin.t1) / 2 - 0.5 + body.bar });
