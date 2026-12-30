import { GeoBuilder } from './geo-builder.js';

/**
 * Shapes of the things people leave in a street: stalls, tables, crates. Light parts take the tint of the
 * instance, so one shape gives many. `near` and `far` are for close by and for the middle distance.
 */
const WOOD = [0x9a8468, 0x8c775d, 0xa58f72];
const IRON = 0x3f4346;

function stall(near) {
  // Sells toward -z.
  const g = new GeoBuilder();
  for (const x of [-1.15, 1.15]) {
    g.box(x, 0, -0.62, 0.06, 2.1, 0.06, IRON, { top: null });
    g.box(x, 0, 0.5, 0.06, 2.4, 0.06, IRON, { top: null });
  }
  g.box(0, 0.72, 0, 2.3, 0.08, 0.9, 0x8a7760, { bottom: true });
  g.box(0, 0.06, -0.42, 2.26, 0.66, 0.03, 0xd9d4c8, { top: null });
  // A cloth roof that falls to the front, with a hanging edge.
  const [front, back] = [-0.95, 0.7];
  const STRIPES = near ? 7 : 1;
  for (let i = 0; i < STRIPES; i++) {
    const [a, b] = [-1.35 + (2.7 * i) / STRIPES, -1.35 + (2.7 * (i + 1)) / STRIPES];
    const hex = !near ? 0xe4e0d6 : i % 2 ? 0xffffff : 0xb9b4aa;
    g.quad([b, 2.06, front], [a, 2.06, front], [a, 2.46, back], [b, 2.46, back], hex);
    g.quad([a, 2.05, front], [b, 2.05, front], [b, 2.45, back], [a, 2.45, back], 0x55524c);
    g.quad([b, 1.86, front], [a, 1.86, front], [a, 2.06, front], [b, 2.06, front], hex);
  }
  if (!near) {
    g.box(0, 0.8, -0.05, 2, 0.16, 0.62, 0x9a7a4c);
    return g;
  }
  const GOODS = [0x9c5a3c, 0xa8853e, 0x6d7a44, 0x8d4338, 0x7c6a50, 0xb39a5c];
  for (let i = 0; i < 4; i++) {
    const x = -0.84 + i * 0.56;
    g.box(x, 0.8, -0.08, 0.5, 0.12, 0.62, WOOD[i % 3], { topZ: 0.6 });
    for (let k = 0; k < 6; k++) g.prism(x - 0.14 + (k % 2) * 0.28, 0.88, -0.28 + (k >> 1) * 0.19, 0.1, 0.04, 0.1, 6, GOODS[(i * 2 + (k % 2)) % GOODS.length]);
  }
  g.box(-0.5, 0.06, 0.25, 0.5, 0.3, 0.4, WOOD[1]);
  g.box(0.95, 0.8, 0.28, 0.2, 0.26, 0.16, 0x5d6062);
  return g;
}

function cafeTable(near) {
  const g = new GeoBuilder();
  g.prism(0, 0.7, 0, 0.32, 0.32, 0.035, near ? 14 : 6, 0xd6d2c8);
  g.prism(0, 0, 0, 0.03, 0.03, 0.7, 5, IRON, { top: null });
  g.prism(0, 0, 0, 0.2, 0.05, 0.04, 8, IRON);
  for (const side of [-1, 1]) {
    const x = side * 0.62;
    g.box(x, 0.43, 0, 0.38, 0.035, 0.38, 0xffffff, { bottom: near });
    g.box(x + side * 0.19, 0.46, 0, 0.03, 0.4, 0.36, 0xffffff, { shiftX: side * 0.05 });
    if (!near) continue;
    for (const dx of [-0.16, 0.16]) for (const dz of [-0.16, 0.16]) g.box(x + dx, 0, dz, 0.025, 0.43, 0.025, IRON, { top: null });
  }
  if (!near) return g;
  g.prism(0.1, 0.735, 0.08, 0.035, 0.04, 0.08, 7, 0xe8e4da, { top: 0x4a3428 });
  g.prism(-0.12, 0.735, -0.06, 0.035, 0.04, 0.08, 7, 0xe8e4da, { top: 0x4a3428 });
  return g;
}

function planter(near) {
  const g = new GeoBuilder();
  g.box(0, 0, 0, 1.24, 0.5, 0.62, 0xd2cdc2, { topX: 1.32, topZ: 0.7, top: 0x3a322a });
  const LEAF = [0x55683a, 0x65753f, 0x47592f, 0x747b45];
  if (!near) {
    for (let i = 0; i < 3; i++) g.prism(-0.36 + i * 0.36, 0.46, 0, 0.27, 0.13, 0.3 + (i % 2) * 0.07, 6, LEAF[i], { spin: i });
    return g;
  }
  // A dark core, and leaves that stand out of it on all sides.
  for (let i = 0; i < 3; i++) g.prism(-0.38 + i * 0.38, 0.46, 0, 0.2, 0.1, 0.22, 5, 0x34431f, { spin: i });
  for (let i = 0; i < 66; i++) {
    const turn = i * 2.39996;
    const high = ((i * 37) % 66) / 66;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const wide = 0.26 * Math.sqrt(1 - high * high * 0.8);
    const [x, y, z] = [-0.42 + (i % 4) * 0.28 + cos * wide * 0.7, 0.47 + high * 0.27, sin * wide];
    const [l, w] = [0.13 + ((i * 7) % 5) * 0.012, 0.045];
    const tip = [x + cos * l, y + l * (0.35 + high * 0.8), z + sin * l];
    const hex = i % 13 === 5 ? (i % 2 ? 0xa8574a : 0xb59a4a) : LEAF[i % 4];
    const [a, b, middle] = [[x - sin * w, y + 0.05, z + cos * w], [x + sin * w, y + 0.05, z - cos * w], [x, y, z]];
    g.quad(middle, b, tip, a, hex);
    g.quad(a, tip, b, middle, hex);
  }
  return g;
}

function crate() {
  const g = new GeoBuilder();
  for (const z of [-0.2, 0.2]) for (let i = 0; i < 3; i++) g.box(0, 0.02 + i * 0.13, z, 0.6, 0.1, 0.025, WOOD[i], { bottom: true });
  for (const x of [-0.29, 0.29]) for (let i = 0; i < 3; i++) g.box(x, 0.02 + i * 0.13, 0, 0.025, 0.1, 0.4, WOOD[(i + 1) % 3], { bottom: true });
  for (const x of [-0.26, 0.26]) for (const z of [-0.17, 0.17]) g.box(x, 0, z, 0.04, 0.4, 0.04, 0x6f5d48);
  g.box(0, 0.03, 0, 0.56, 0.02, 0.38, 0x5d4e3d);
  return g;
}

function pallet() {
  const g = new GeoBuilder();
  for (const x of [-0.54, 0, 0.54]) g.box(x, 0, 0, 0.09, 0.11, 0.98, 0x7a6750);
  for (let i = 0; i < 6; i++) g.box(0, 0.11, -0.43 + i * 0.172, 1.2, 0.025, 0.11, WOOD[i % 3], { bottom: true });
  return g;
}

function cableDrum() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.5, 0.5, 0.05, 14, WOOD[0], { top: WOOD[1] });
  g.prism(0, 0.05, 0, 0.3, 0.3, 0.56, 10, 0x8a7458, { top: null });
  g.prism(0, 0.61, 0, 0.5, 0.5, 0.05, 14, WOOD[2], { top: WOOD[0] });
  g.prism(0, 0.66, 0, 0.06, 0.06, 0.012, 8, 0x3a332b);
  return g;
}

function aBoard() {
  const g = new GeoBuilder();
  for (const side of [-1, 1]) {
    g.box(0, 0, side * 0.2, 0.58, 0.88, 0.03, 0x4d3f33, { shiftZ: -side * 0.18, topZ: 0.03 });
    g.quad(
      [side * 0.23, 0.14, side * 0.19], [-side * 0.23, 0.14, side * 0.19], [-side * 0.23, 0.8, side * 0.057], [side * 0.23, 0.8, side * 0.057], 0xe6e2d8,
    );
  }
  return g;
}

/** A line from wall to wall, 5.6 m, hung with clothes. */
function washing() {
  const g = new GeoBuilder();
  const CLOTH = [0xb9b8b0, 0x7d8c99, 0x9b6a5c, 0xc9c4b4, 0x6c7860, 0x8a8f94, 0xa99872];
  const sag = (x) => -0.16 * (1 - (x / 2.8) ** 2);
  for (let i = 0; i < 6; i++) {
    const [a, b] = [-2.8 + (5.6 * i) / 6, -2.8 + (5.6 * (i + 1)) / 6];
    for (const [p, q] of [[a, b], [b, a]]) g.quad([p, sag(p) - 0.02, 0], [q, sag(q) - 0.02, 0], [q, sag(q), 0], [p, sag(p), 0], 0x5d5a54);
  }
  for (let i = 0; i < 7; i++) {
    const x = -2.1 + i * 0.68;
    const [wide, long] = [0.2 + ((i * 5) % 4) * 0.04, 0.45 + ((i * 3) % 5) * 0.11];
    for (const [p, q] of [[x - wide, x + wide], [x + wide, x - wide]]) {
      g.quad([p, sag(x) - long, 0.03], [q, sag(x) - long, 0.03], [q, sag(q), 0], [p, sag(p), 0], CLOTH[i]);
    }
  }
  return g;
}

const PAINT = [0xb08078, 0x8a9ba6, 0x8d9f8a, 0xbdaa84, 0xc4c0b6, 0xa3907c];
const WORN = [0xffffff, 0xd8d2c8, 0xc4b8a4, 0xe8dcc4];

/** Entries for PROP_TYPES in props.js. `life`: thinned out in the distance by the setting "Street life". */
export const STREET_LIFE = {
  stall: { near: () => stall(true), far: () => stall(false), split: 42, range: 150, blob: 1.5, hues: PAINT, shadow: true },
  cafeTable: { near: () => cafeTable(true), far: () => cafeTable(false), split: 24, range: 75, blob: 0.8, hues: PAINT },
  planter: { near: () => planter(true), far: () => planter(false), split: 32, range: 100, blob: 0.85, hues: WORN },
  crate: { near: crate, split: 48, blob: 0.42, hues: WORN },
  pallet: { near: pallet, split: 48, hues: WORN },
  cableDrum: { near: cableDrum, split: 70, blob: 0.65, hues: WORN },
  aBoard: { near: aBoard, split: 55, blob: 0.42, hues: WORN },
  washing: { near: washing, split: 75, hues: WORN },
};
for (const type of Object.values(STREET_LIFE)) type.life = true;
