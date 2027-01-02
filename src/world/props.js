import * as THREE from 'three';
import { CHUNK_SIZE, PROPS_NEAR } from '../config.js';
import { createRng } from '../core/rng.js';
import { createViewCone } from '../core/view-cone.js';
import { DECALS } from './atlases.js';
import { GeoBuilder } from './geo-builder.js';
import { STREET_LIFE } from './street-life.js';
import { FADED_POLES, TREE_CHANGE } from './surfaces.js';

const STEEL = 0x4d5255;
const DARK = 0x33373a;
const BARK_UV = [0.02, 0.03, 0.03, 0.05];
const LEAF_UV = [0.004, 0.1, 0.49, 0.996]; // clear of the corner for bark
const GRASS_UV = [0.51, 0.004, 0.99, 0.99];

/** A textured card facing any way, lit as part of a soft round mass. round: how much the light turns from corner to corner, as if the card were bent. */
function card(g, centre, right, up, normal, hex, uv, round = 0) {
  const at = (u, v) => centre.map((c, i) => c + right[i] * u + up[i] * v);
  g.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), hex, uv);
  const wide = Math.hypot(...right) || 1;
  const from = g.normal.length - 18;
  for (let k = 0; k < 6; k++) {
    const place = [0, 1, 2].map((i) => g.position.data[g.position.length - 18 + k * 3 + i] - centre[i]);
    unit(normal.map((v, i) => v + (place[i] / wide) * round)).forEach((v, i) => (g.normal.data[from + k * 3 + i] = v));
  }
}

const unit = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((c) => c / length);
};

/** Tapered limb between two points. */
function limb(g, a, b, r0, r1, hex, sides = 5) {
  const dir = unit(b.map((v, i) => v - a[i]));
  const side = unit([dir[2] + 0.01, 0, -dir[0] + 0.02]);
  const other = [dir[1] * side[2] - dir[2] * side[1], dir[2] * side[0] - dir[0] * side[2], dir[0] * side[1] - dir[1] * side[0]];
  const ring = (p, r, k) => {
    const t = (k / sides) * Math.PI * 2;
    return p.map((v, i) => v + (side[i] * Math.cos(t) + other[i] * Math.sin(t)) * r);
  };
  for (let k = 0; k < sides; k++) g.quad(ring(a, r0, k + 1), ring(a, r0, k), ring(b, r1, k), ring(b, r1, k + 1), hex, BARK_UV);
}

const CROWNS = [
  // Round street tree, tall and narrow, broad: [x, y, z, radius, squash]
  // Lumps of many sizes that do not meet everywhere: the outline is ragged, and the sky shows between the boughs.
  { trunk: 2.3, lumps: [[0.05, 4.5, 0, 1.2, 0.95], [1.1, 3.75, 0.4, 0.78, 0.8], [-1.05, 3.9, -0.45, 0.85, 0.8], [0.25, 5.65, -0.15, 0.75, 0.95], [-0.45, 3.5, 0.95, 0.7, 0.8], [0.5, 3.95, -1.05, 0.75, 0.8], [-0.75, 4.95, 0.35, 0.65, 0.85], [0.85, 4.8, -0.25, 0.62, 0.85], [0.15, 4.6, 0.95, 0.6, 0.8]] },
  { trunk: 2, lumps: [[0, 3.6, 0, 0.92, 1.1], [0.15, 4.65, 0.1, 0.85, 1.1], [-0.1, 5.8, 0, 0.6, 1.25], [0.68, 3.35, -0.42, 0.62, 0.9], [-0.62, 3.95, 0.45, 0.65, 0.95], [-0.45, 4.9, -0.4, 0.5, 0.95], [0.5, 5.2, 0.3, 0.46, 1], [-0.3, 3.1, -0.6, 0.55, 0.8]] },
  { trunk: 2.2, lumps: [[0.1, 4.3, 0, 1.15, 0.8], [1.45, 3.85, 0.45, 0.8, 0.75], [-1.4, 3.95, -0.4, 0.82, 0.75], [-0.5, 3.8, 1.15, 0.78, 0.75], [0.4, 4.05, -1.2, 0.78, 0.75], [0.85, 4.85, -0.35, 0.65, 0.8], [-0.75, 4.95, 0.2, 0.68, 0.8], [0.7, 4.3, 0.95, 0.6, 0.75]] },
];

const CITY_LEAVES = { cards: 176, size: 0.52, keep: 5, grow: 1.9, inward: 0.2, inner: 0.42, outer: 0.88 };
const EAST_LEAVES = { cards: 64, size: 0.68, keep: 4, grow: 1.68, inward: 0.21, inner: 0.59, outer: 0.9 };

/**
 * The fine crown morphs into the coarse one. The eastern groves use fewer,
 * larger leaf cards at both distances and one straight taper per branch.
 */
export function tree(shape, coarse, east = false) {
  const { cards, size, keep, grow, inward, inner, outer } = east ? EAST_LEAVES : CITY_LEAVES;
  const sides = east ? 3 : 5;
  const g = new GeoBuilder();
  const rng = createRng('tree', shape);
  const { trunk, lumps } = CROWNS[shape];
  const BARK = 0x9a8c7e;
  limb(g, [0, -0.1, 0], [0.01, 0.3, 0.01], 0.23, 0.15, BARK, sides);
  limb(g, [0.01, 0.3, 0.01], [0.05, trunk, 0.03], 0.15, 0.115, BARK, sides);
  for (const [x, y, z] of lumps) {
    const start = [0.05, trunk - 0.12, 0.03];
    const tip = [x * 0.85, y + 0.1, z * 0.85];
    if (east) limb(g, start, tip, 0.085, 0.02, BARK, sides);
    else {
      const bend = [x * 0.35 + 0.05, trunk + (y - trunk) * 0.55, z * 0.35 + 0.03];
      limb(g, start, bend, 0.08, 0.05, BARK);
      limb(g, bend, tip, 0.05, 0.02, BARK);
    }
  }
  const morphs = new Array(g.position.length).fill(0); // the wood stays
  const volume = lumps.reduce((sum, l) => sum + l[3] ** 2, 0);
  for (const [x, y, z, r, squash] of lumps) {
    const count = Math.max(2, Math.round((cards * r * r) / volume));
    for (let i = 0; i < count; i++) {
      // Even spread over the lump, denser toward its skin.
      const h = 1 - (2 * (i + 0.5)) / count;
      const turn = i * 2.39996 + rng.range(-0.3, 0.3);
      const flat = Math.sqrt(1 - h * h);
      const out = [Math.cos(turn) * flat, h, Math.sin(turn) * flat];
      const depth = rng.range(inner, outer) * r; // inside the lump, so no card sticks out alone
      const centre = [x + out[0] * depth, y + out[1] * depth * squash, z + out[2] * depth];
      const tilt = unit([out[0] + rng.range(-0.7, 0.7), out[1] + rng.range(-0.5, 0.7), out[2] + rng.range(-0.7, 0.7)]);
      const right = unit([tilt[2], 0.001, -tilt[0]]);
      const up = [tilt[1] * right[2] - tilt[2] * right[1], tilt[2] * right[0] - tilt[0] * right[2], tilt[0] * right[1] - tilt[1] * right[0]];
      const s = size * rng.range(0.7, 1.25);
      // Darker inside and underneath.
      const light = Math.round(rng.range(0.88, 1.12) * (120 + 100 * Math.max(0, Math.min(1, (depth / r - 0.35) * 0.75 + h * 0.42 + (y - 4.2) * 0.12))));
      const kept = i % keep === keep >> 1;
      const goal = centre.map((v, k) => v - (kept ? out[k] * inward * (k === 1 ? squash : 1) : 0));
      const factor = kept ? grow : 0;
      if (coarse && !kept) continue;
      const wide = s * (coarse ? grow : 1);
      const from = g.position.length;
      card(g, coarse ? goal : centre, right.map((v) => v * wide), up.map((v) => v * wide), unit([out[0], out[1] + 0.45, out[2]]), (light << 16) | (light << 8) | light, LEAF_UV, 0.55);
      for (let k = from; k < g.position.length; k++) {
        const c = k % 3;
        morphs.push(goal[c] + (g.position.data[k] - centre[c]) * factor - g.position.data[k]);
      }
    }
  }
  if (!coarse) g.morphs = morphs;
  return g;
}

function scrub(cards, far) {
  const g = new GeoBuilder();
  const rng = createRng('scrub', cards);
  for (let i = 0; i < cards; i++) {
    const turn = (i / cards) * Math.PI + rng.range(-0.2, 0.2);
    const w = rng.range(0.45, 0.8);
    const h = rng.range(0.28, 0.55);
    const v = rng.int(170, 245);
    card(g, [rng.range(-0.35, 0.35), h - 0.04, rng.range(-0.35, 0.35)], [Math.cos(turn) * w, 0, Math.sin(turn) * w], [0, h, 0], [0, 1, 0], (v << 16) | (v << 8) | v, far || i % 3 === 2 ? LEAF_UV : GRASS_UV);
  }
  return g;
}

export function lamp(near) {
  // The arm reaches toward -z, over the road.
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.19, 0.15, 0.55, near ? 8 : 4, 0x3f4346);
  g.prism(0, 0.55, 0, 0.085, 0.06, 6.2, near ? 8 : 3, STEEL, { top: null });
  if (near) {
    g.prism(0, 0.55, 0, 0.12, 0.1, 0.12, 8, 0x3f4346);
    g.box(0, 0.16, 0.16, 0.14, 0.26, 0.04, 0x585c5e);
    limb(g, [0, 6.7, 0.03], [0, 6.88, -0.7], 0.05, 0.045, STEEL);
    limb(g, [0, 6.88, -0.68], [0, 6.92, -1.8], 0.045, 0.04, STEEL);
  } else g.box(0, 6.75, -0.9, 0.07, 0.07, 1.9, STEEL);
  g.box(0, 6.86, -2, 0.3, 0.12, 0.72, 0x8f9290, { bottom: true, topX: 0.18, topZ: 0.55 });
  g.box(0, 6.82, -2, 0.22, 0.04, 0.5, 0xd8d2bd, { bottom: true });
  return g;
}

function hydrant() {
  const g = new GeoBuilder();
  const RED = 0x8d3a30;
  g.prism(0, 0, 0, 0.2, 0.2, 0.07, 8, 0x4a4a48);
  g.prism(0, 0.07, 0, 0.125, 0.12, 0.46, 10, RED);
  g.prism(0, 0.53, 0, 0.17, 0.17, 0.05, 10, RED);
  g.prism(0, 0.58, 0, 0.14, 0.05, 0.14, 10, RED);
  g.prism(0, 0.72, 0, 0.035, 0.03, 0.05, 5, 0x9a958a);
  g.box(0, 0.34, 0, 0.42, 0.12, 0.12, 0x9a958a, { bottom: true });
  g.box(0, 0.32, -0.15, 0.15, 0.15, 0.1, 0x9a958a, { bottom: true });
  return g;
}

function bin() {
  const g = new GeoBuilder();
  g.prism(0, 0.04, 0, 0.23, 0.29, 0.82, 10, 0x222628, { top: 0x15181a });
  for (let i = 0; i < 14; i++) {
    const t = (i / 14) * Math.PI * 2;
    g.box(Math.cos(t) * 0.27, 0, Math.sin(t) * 0.27, 0.045, 0.88, 0.045, 0x4a5350, { shiftX: Math.cos(t) * 0.04, shiftZ: Math.sin(t) * 0.04 });
  }
  g.prism(0, 0.86, 0, 0.33, 0.33, 0.06, 12, 0x3b4240, { top: 0x15181a });
  g.box(0.05, 0.84, 0.02, 0.2, 0.12, 0.16, 0xb8b4a8, { topX: 0.1 });
  return g;
}

function vent() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.44, 0.42, 0.025, 14, 0x2a2c2e, { top: 0x3e4144 });
  for (let i = -3; i <= 3; i++) g.box(i * 0.1, 0.025, 0, 0.035, 0.004, Math.sqrt(0.14 - (i * 0.1) ** 2) * 1.8, 0x121416);
  return g;
}

function bench() {
  // Faces -z.
  const g = new GeoBuilder();
  const WOOD = [0x6b5b4a, 0x736351, 0x635444];
  for (const x of [-0.8, 0, 0.8]) {
    g.box(x, 0, 0.02, 0.06, 0.4, 0.42, 0x3f4346, { topZ: 0.5 });
    g.box(x, 0.4, 0.26, 0.05, 0.5, 0.05, 0x3f4346, { shiftZ: 0.1 });
  }
  for (let i = 0; i < 4; i++) g.box(0, 0.41, -0.2 + i * 0.13, 1.9, 0.04, 0.1, WOOD[i % 3], { bottom: true });
  for (let i = 0; i < 3; i++) g.box(0, 0.54 + i * 0.13, 0.25 + i * 0.028, 1.9, 0.1, 0.035, WOOD[(i + 1) % 3], { shiftZ: 0.02 });
  return g;
}

function bollard() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.21, 0.19, 0.05, 10, DARK);
  g.prism(0, 0.05, 0, 0.14, 0.12, 0.42, 10, DARK, { top: null });
  g.prism(0, 0.47, 0, 0.2, 0.21, 0.09, 10, 0x3c4144, { top: null });
  g.prism(0, 0.56, 0, 0.21, 0.08, 0.08, 10, 0x4a4f52);
  return g;
}

function rubble() {
  const g = new GeoBuilder();
  const rng = createRng('rubble');
  g.box(0, 0, 0, 1.3, 0.5, 0.9, 0x7f7c75, { topX: 0.75, topZ: 0.6, shiftX: 0.15 });
  g.box(0.7, 0, 0.5, 0.7, 0.35, 0.6, 0x8a857b, { topX: 0.4 });
  g.box(-0.5, 0, 0.55, 0.5, 0.28, 0.5, 0x7d5a4a, { topZ: 0.3 });
  for (let i = 0; i < 12; i++) {
    const s = rng.range(0.12, 0.3);
    const brick = rng.chance(0.4);
    g.box(rng.range(-0.95, 1.1), 0, rng.range(-0.8, 0.95), s * 1.4, s * 0.8, s, brick ? 0x86503f : 0x8d8a81, { topX: s * rng.range(0.7, 1.2), topZ: s * 0.7, shiftX: rng.range(-0.05, 0.05) });
  }
  for (const [x, z, lean] of [[0.2, 0.1, 0.3], [-0.2, -0.1, -0.25]]) g.box(x, 0.3, z, 0.03, 0.9, 0.03, 0x6b4a38, { shiftX: lean });
  return g;
}

/** Three metres of wire fence: posts and rails, the wire is drawn by its own material. */
function fence() {
  const g = new GeoBuilder();
  const POST = 0x8b8f8f;
  for (const x of [-1.48, 1.48]) {
    g.prism(x, 0, 0, 0.032, 0.032, 1.98, 6, POST, { top: 0x6d7171 });
    g.box(x, -0.05, 0, 0.16, 0.08, 0.16, 0x77756e);
  }
  for (const y of [0.1, 1.88]) g.box(0, y, 0, 2.94, 0.035, 0.035, POST, { bottom: true });
  return g;
}

function fenceWire() {
  const g = new GeoBuilder();
  g.quad([-1.47, 0.11, 0], [1.47, 0.11, 0], [1.47, 1.89, 0], [-1.47, 1.89, 0], 0x7e8383);
  return g;
}

/** Loose stones and broken brick, too low to touch a car. */
function stones() {
  const g = new GeoBuilder();
  const rng = createRng('stones');
  for (let i = 0; i < 9; i++) {
    const s = rng.range(0.05, 0.17);
    g.box(rng.range(-0.9, 0.9), 0, rng.range(-0.9, 0.9), s * 1.4, s * 0.7, s, rng.pick([0x7c786f, 0x8c877b, 0x6a665e, 0x7d4d3e]), { topX: s * 0.8, topZ: s * 0.6, shiftX: s * 0.15 });
  }
  return g;
}

/** Planks, a bent sheet, a can and a bit of pipe. */
function scrap() {
  const g = new GeoBuilder();
  g.box(0, 0, 0, 1.3, 0.04, 0.14, 0x7d6a50, { shiftX: 0.1 });
  g.box(0.35, 0.03, 0.2, 0.12, 0.035, 0.9, 0x6b5a45);
  g.box(-0.5, 0, 0.45, 0.55, 0.1, 0.4, 0x6f4a38, { topX: 0.5, topZ: 0.05 });
  g.box(-0.3, 0, -0.5, 0.09, 0.08, 0.6, 0x55585a, { topX: 0.05 });
  g.prism(0.6, 0, -0.4, 0.05, 0.05, 0.13, 6, 0x9a9d9c);
  return g;
}

function barrel() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.29, 0.29, 0.9, 12, 0x6b5546, { top: 0x4a3d34 });
  for (const y of [0.28, 0.58, 0.86]) g.prism(0, y, 0, 0.305, 0.305, 0.04, 12, 0x5a4538, { top: 0x5a4538 });
  return g;
}

/** At yaw 0 it stands south-east of a junction, faces west and reaches north over the lanes. */
function signal() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.2, 0.16, 0.5, 8, 0x3f4346);
  g.prism(0, 0.5, 0, 0.1, 0.07, 5.3, 8, STEEL);
  g.box(0, 5.6, -2.3, 0.09, 0.09, 4.6, STEEL, { bottom: true });
  for (const [y, z] of [[4.65, -4.4], [2.5, -0.02]]) {
    g.box(0, y, z, 0.24, 1.05, 0.32, 0x2b2e2c, { bottom: true });
    g.box(-0.13, y - 0.06, z, 0.02, 1.17, 0.44, 0x1c1f1e, { bottom: true });
    for (let i = 0; i < 3; i++) g.box(-0.22, y + 0.33 + i * 0.32, z, 0.18, 0.025, 0.26, 0x1c1f1e, { bottom: true });
  }
  g.box(0.02, 1.05, -0.14, 0.12, 0.2, 0.08, 0xa8863a);
  return g;
}

function signalLamps() {
  const g = new GeoBuilder();
  for (const [y, z] of [[4.65, -4.4], [2.5, -0.02]]) {
    [0x0000ff, 0x00ff00, 0xff0000].forEach((hex, i) => {
      const cy = y + 0.2 + i * 0.32;
      const centre = [-0.155, cy, z];
      for (let k = 0; k < 10; k++) {
        const p = (j) => [-0.145, cy + Math.sin((j / 10) * Math.PI * 2) * 0.105, z + Math.cos((j / 10) * Math.PI * 2) * 0.105];
        g.quad(p(k), p(k + 1), centre, centre, hex);
      }
    });
  }
  return g;
}

/** Shelter with its open side toward -z. */
function busStop() {
  const g = new GeoBuilder();
  const FRAME = 0x4a5154;
  for (const x of [-1.8, 1.8]) for (const z of [-0.5, 0.65]) g.box(x, 0, z, 0.08, 2.35, 0.08, FRAME);
  g.box(0, 2.35, 0.05, 3.9, 0.1, 1.6, FRAME, { bottom: true, top: 0x62696b });
  g.box(0, 0.3, 0.65, 3.55, 1.75, 0.03, 0x5b6a70, { bottom: true });
  for (const x of [-0.6, 0.6]) g.box(x, 0.3, 0.63, 0.05, 1.75, 0.05, FRAME);
  g.box(-1.8, 0.3, 0.1, 0.04, 1.75, 1, 0x7a3e30);
  g.box(-1.77, 0.45, 0.1, 0.01, 1.4, 0.8, 0xc9bfa6);
  g.box(0.35, 0.45, 0.38, 2.3, 0.05, 0.36, 0x6b5b4a, { bottom: true });
  for (const x of [-0.6, 1.3]) g.box(x, 0, 0.42, 0.05, 0.45, 0.05, FRAME);
  return g;
}

function busPole() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.035, 0.035, 2.95, 6, STEEL);
  return g;
}

function newsBox(hex) {
  const g = new GeoBuilder();
  g.box(0, 0, 0, 0.36, 0.3, 0.34, DARK);
  g.box(0, 0.3, 0, 0.5, 0.78, 0.44, hex, { bottom: true });
  g.box(0, 1.08, 0.03, 0.5, 0.12, 0.38, hex, { topZ: 0.2 });
  g.box(0, 0.62, -0.225, 0.4, 0.38, 0.012, 0x23282a);
  g.box(0, 0.66, -0.233, 0.32, 0.26, 0.008, 0xc9c6bb);
  g.box(0, 0.8, -0.238, 0.26, 0.05, 0.006, 0x3a3c3d);
  g.box(0, 0.44, -0.225, 0.42, 0.1, 0.012, 0xd8d5ca);
  g.box(0.12, 1.12, -0.08, 0.1, 0.12, 0.06, 0x8f9290);
  return g;
}

function bag() {
  const g = new GeoBuilder();
  g.prism(0, 0, 0, 0.26, 0.34, 0.2, 7, 0x1f2223, { top: null });
  g.prism(0, 0.2, 0, 0.34, 0.2, 0.24, 7, 0x292d2e, { top: null, spin: 0.2 });
  g.prism(0, 0.44, 0, 0.2, 0.05, 0.14, 7, 0x1f2223, { spin: 0.4 });
  g.box(0.02, 0.56, 0, 0.12, 0.1, 0.05, 0x33383a, { topX: 0.2 });
  return g;
}

/**
 * Each type: `near` mesh up to `split` metres, then `far` up to `range`. No `far` means the
 * prop vanishes at `split`. `blob` is the radius of its contact shadow.
 */
const PROP_TYPES = {
  lamp: { near: () => lamp(true), far: () => lamp(false), split: 60, range: 999, blob: 0.55, material: 'poles' },
  hydrant: { near: hydrant, split: 75, blob: 0.42 },
  bin: { near: bin, split: 75, blob: 0.6 },
  vent: { near: vent, split: 60 },
  bench: { near: bench, split: 90, blob: 1.1 },
  bollard: { near: bollard, split: 90, blob: 0.42 },
  rubble: { near: rubble, split: 130 },
  fence: { near: fence, split: 130 },
  fenceWire: { near: fenceWire, split: 130, material: 'wire' },
  barrel: { near: barrel, split: 110 },
  stones: { near: stones, split: 40 },
  scrap: { near: scrap, split: 48 },
  signal: { near: signal, split: 190, blob: 0.55, material: 'poles' },
  signalLamps: { near: signalLamps, split: 190, material: 'signals' },
  busStop: { near: busStop, split: 190, blob: 2.2, shadow: true },
  busPole: { near: busPole, split: 100, blob: 0.3, material: 'poles' },
  newsRed: { near: () => newsBox(0x7f3a30), split: 75, blob: 0.55 },
  newsBlue: { near: () => newsBox(0x3a5468), split: 75, blob: 0.55 },
  newsGreen: { near: () => newsBox(0x43584a), split: 75, blob: 0.55 },
  bag: { near: bag, split: 75, blob: 0.55 },
  scrub: { near: () => scrub(9, false), far: () => scrub(3, true), split: 45, range: 230, material: 'foliage' },
  ...STREET_LIFE,
};
const treeName = (i, east) => `tree${i + (east ? CROWNS.length : 0)}`;
for (const east of [false, true]) for (let i = 0; i < CROWNS.length; i++) {
  PROP_TYPES[treeName(i, east)] = {
    near: () => tree(i, false, east), far: () => tree(i, true, east), split: 62, range: 999, material: 'foliage', shadow: true, blob: 1.1,
  };
}
export const PROP_NAMES = Object.keys(PROP_TYPES);
const GREENS = [0x5a6638, 0x667040, 0x4d5c36, 0x6f7345];
const RUSTS = [0x7d7238, 0x877a3a, 0x7c6233, 0x6d713c, 0x83743c]; // yellowing, one in five nearly brown
const STRAWS = [0x7a7350, 0x6c6e48, 0x857a55, 0x5f6640];

const BLOB_CAPACITY = 1400;
const POLE_TYPES = ['lamp', 'signal', 'busPole'];
const NO_TYPES = [];
const KEEP_AROUND = 25; // metres; further back, neither a prop nor its shadow reaches the picture
const REFRESH_STEP = 7; // metres the camera moves before distance levels are sorted again
const PROP_WIDTH = 5; // metres the widest prop, a signal, reaches from its foot
const CHUNK_RADIUS = CHUNK_SIZE * Math.SQRT1_2;

/** A soft dark patch, one unit across each way, for grounding things. */
export function createBlobGeometry() {
  const g = new GeoBuilder({ alpha: true });
  g.quad([-1, 0, 1], [1, 0, 1], [1, 0, -1], [-1, 0, -1], 0xffffff, DECALS.blob);
  return g.build({ uv: true });
}

/** One InstancedMesh per prop shape and distance level, refilled as the camera moves. */
export function createProps(scene, materials) {
  const buildShape = (shape, leafy) => {
    const geometry = shape.build({ uv: leafy });
    if (shape.morphs) geometry.setAttribute('morph', new THREE.Float32BufferAttribute(shape.morphs, 3));
    return geometry;
  };
  const makeMesh = (geometry, material, capacity, { shadow = false, color = false } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    if (color) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geometry.setAttribute('vanish', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)); // metres at which each is gone, see surfaces.js
    mesh.count = 0;
    mesh.frustumCulled = false; // instances surround the camera
    mesh.castShadow = shadow;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  };
  const types = {};
  const CAPACITY = { tree: [320, 1100], lamp: [220, 1100], scrub: [260, 1500], rubble: [420], bin: [360], bollard: [160] };
  for (const [name, type] of Object.entries(PROP_TYPES)) {
    const leafy = type.material === 'foliage';
    const material = materials[type.material ?? 'plain'];
    const [nearCount, farCount] = CAPACITY[name] ?? [220, 520];
    const options = { shadow: type.shadow, color: leafy || Boolean(type.hues) };
    types[name] = {
      ...type,
      near: makeMesh(buildShape(type.near(), leafy), material, nearCount, options),
      far: type.far ? makeMesh(buildShape(type.far(), leafy), material, farCount, { color: options.color }) : null,
    };
    types[name].near.receiveShadow = !leafy;
    if (leafy) types[name].far.renderOrder = 1;
  }
  const blobs = makeMesh(createBlobGeometry(), materials.decals, BLOB_CAPACITY);
  const nearReach = ({ life: street, split }) => (street ? Math.max(PROPS_NEAR, split * reach) : split * reach);

  const loaded = new Map(); // chunk key -> { x, z, distance, lists: { type: { matrices, colors } } }
  const inView = [];
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const UP = new THREE.Vector3(0, 1, 0);
  const last = { x: Infinity, z: Infinity };
  const cone = createViewCone(REFRESH_STEP);
  let dirty = true;
  let reach = 1;
  let limit = 540;
  let life = 1; // share of street life drawn in the distance

  const moved = new Map(); // prop -> { matrix, list, index, mesh, slot } for props knocked over
  let lampChanges = 0;
  const UNDRAWN = -1;
  const adopt = (list, i, record) => {
    record.list = list;
    record.index = i;
    (list.moved ??= [])[i] = record;
    record.matrix.toArray(list.matrices, i * 16);
  };
  const isMoved = (mesh, slot) => {
    for (const record of moved.values()) if (record.mesh === mesh && record.slot === slot) return true;
    return false;
  };

  const put = (mesh, list, i, vanish) => {
    const n = mesh.count;
    if (n >= mesh.instanceMatrix.count) return;
    const to = mesh.instanceMatrix.array;
    for (let k = 0; k < 16; k++) to[n * 16 + k] = list.matrices[i * 16 + k];
    if (mesh.instanceColor) for (let k = 0; k < 3; k++) mesh.instanceColor.array[n * 3 + k] = list.colors[i * 3 + k];
    mesh.geometry.attributes.vanish.array[n] = vanish;
    const record = list.moved?.[i];
    if (record) {
      record.mesh = mesh;
      record.slot = n;
    }
    mesh.count = n + 1;
  };
  const upload = (mesh) => {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    for (const attribute of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.attributes.vanish]) {
      if (!attribute) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  };

  /** Is a pole close to the line from the camera to the target, on the ground plan? */
  const blocks = (x, z, camera, target) => {
    const dx = target.x - camera.x;
    const dz = target.z - camera.z;
    const length = Math.hypot(dx, dz) || 1;
    const along = ((x - camera.x) * dx + (z - camera.z) * dz) / length;
    if (along < -0.3 || along > length - 0.25) return false;
    // Close to the lens a thin pole covers more of the picture, so clear a wider lane.
    return Math.abs((x - camera.x) * dz - (z - camera.z) * dx) / length < 0.45 + 0.35 * (along / length);
  };

  return {
    /** @param {THREE.Vector3 | null} target null shows every pole again */
    fadePoles(dt, camera, target) {
      for (const pole of FADED_POLES) pole.w = target && pole.z > 0 && blocks(pole.x, pole.y, camera, target) ? 1 : 0;
      for (const name of target ? POLE_TYPES : NO_TYPES) {
        const { near } = types[name];
        const m = near.instanceMatrix.array;
        for (let i = 0; i < near.count; i++) {
          const x = m[i * 16 + 12];
          const z = m[i * 16 + 14];
          if (Math.abs(x - camera.x) > 10 || Math.abs(z - camera.z) > 10 || !blocks(x, z, camera, target) || isMoved(near, i)) continue;
          let slot = null;
          for (const pole of FADED_POLES) {
            if (Math.abs(pole.x - x) + Math.abs(pole.y - z) < 0.01) slot = pole;
          }
          if (!slot) for (const pole of FADED_POLES) if (pole.z === 0 && !pole.w) slot = pole;
          if (slot) slot.set(x, z, Math.max(slot.z, 0.001), 1);
        }
      }
      for (const pole of FADED_POLES) pole.z = Math.max(0, Math.min(1, pole.z + (pole.w ? dt : -dt) * 6));
    },
    addChunk(key, chunk) {
      const lists = {};
      for (const prop of chunk.props) {
        // Position decides the shape and hue, so the plan stays as it was.
        const pick = Math.abs(Math.floor(prop.x * 7.3 + prop.z * 3.1));
        let name = prop.type;
        let hues = STRAWS;
        if (name === 'tree' || name === 'treeRust') {
          hues = name === 'tree' ? GREENS : RUSTS;
          name = treeName(pick % CROWNS.length, prop.east);
        }
        matrix.compose(position.set(prop.x, prop.y, prop.z), rotation.setFromAxisAngle(UP, prop.yaw), scale.setScalar(prop.scale));
        const list = (lists[name] ??= { matrices: [], colors: [], ranks: [], props: [], moved: null });
        list.props.push(prop);
        list.matrices.push(...matrix.elements);
        const record = moved.get(prop);
        if (record) adopt(list, list.props.length - 1, record);
        const own = PROP_TYPES[name].hues;
        if (own) color.set(own[(pick >> 1) % own.length]).multiplyScalar(0.86 + (pick % 5) * 0.05);
        else color.set(hues[(pick >> 2) % hues.length]).multiplyScalar(1.45 + (pick % 5) * 0.1);
        list.ranks.push(((pick * 37) % 101) / 101);
        list.colors.push(color.r, color.g, color.b);
      }
      loaded.set(key, { x: (chunk.cx + 0.5) * CHUNK_SIZE, z: (chunk.cz + 0.5) * CHUNK_SIZE, distance: 0, lists });
      dirty = true;
    },
    /** Draw a prop somewhere else than the plan says. It is sorted again only the first time. */
    move(prop, to) {
      let record = moved.get(prop);
      if (!record) {
        record = { matrix: new THREE.Matrix4(), list: null, index: 0, mesh: null, slot: UNDRAWN };
        moved.set(prop, record);
        if (prop.type === 'lamp') lampChanges += 1;
        for (const { lists } of loaded.values()) {
          const at = lists[prop.type]?.props.indexOf(prop) ?? -1;
          if (at >= 0) adopt(lists[prop.type], at, record);
        }
        dirty = true;
      }
      record.matrix.copy(to);
      if (!record.list) return;
      to.toArray(record.list.matrices, record.index * 16);
      if (record.slot === UNDRAWN) return;
      const { instanceMatrix } = record.mesh;
      to.toArray(instanceMatrix.array, record.slot * 16);
      instanceMatrix.addUpdateRange(record.slot * 16, 16);
      instanceMatrix.needsUpdate = true;
    },
    isKnockedOver: (prop) => moved.has(prop),
    /** Changes whenever a street lamp is knocked over or put back. */
    get lampChanges() {
      return lampChanges;
    },
    /** Back to where the plan has it. */
    restore(prop) {
      const record = moved.get(prop);
      if (!record) return;
      moved.delete(prop);
      if (prop.type === 'lamp') lampChanges += 1;
      dirty = true;
      if (!record.list) return;
      record.list.moved[record.index] = undefined;
      matrix.compose(position.set(prop.x, prop.y, prop.z), rotation.setFromAxisAngle(UP, prop.yaw), scale.setScalar(prop.scale));
      matrix.toArray(record.list.matrices, record.index * 16);
    },
    removeChunk(key) {
      for (const list of Object.values(loaded.get(key)?.lists ?? {})) list.moved?.forEach((record) => { if (record) record.list = null; });
      loaded.delete(key);
      dirty = true;
    },
    /**
     * @param {boolean} [farShadows] distant trees cast a shadow too
     * @param {number} [share] of street life drawn beyond PROPS_NEAR
     */
    setReach(factor, viewDistance, farShadows = false, share = 1) {
      reach = factor;
      life = share;
      limit = viewDistance;
      const swap = PROP_TYPES.tree0.split * reach - REFRESH_STEP;
      TREE_CHANGE.set(swap * 0.6, swap);
      for (const { far, shadow } of Object.values(types)) if (far) far.castShadow = farShadows && shadow === true; // stalls cast theirs close by, like trees
      dirty = true;
    },
    /** Sort instances into distance levels when chunks changed or the camera moved or turned. */
    update(camera) {
      const { x, z } = camera.position;
      if (!dirty && Math.hypot(x - last.x, z - last.z) < REFRESH_STEP && !cone.turned(camera)) return;
      cone.aim(camera);
      dirty = false;
      last.x = x;
      last.z = z;
      for (const record of moved.values()) record.slot = UNDRAWN;
      blobs.count = 0;
      inView.length = 0;
      for (const chunk of loaded.values()) {
        if (!cone.sees(chunk.x, chunk.z, CHUNK_RADIUS + PROP_WIDTH, KEEP_AROUND)) continue;
        chunk.distance = Math.max(0, Math.hypot(chunk.x - x, chunk.z - z) - CHUNK_RADIUS);
        inView.push(chunk);
      }
      // Draw nearby foliage first so it can hide the layers behind it.
      inView.sort((a, b) => a.distance - b.distance);
      for (const name in types) {
        const { near, far, range, blob } = types[name];
        const share = types[name].life ? life : 1;
        const nearest = nearReach(types[name]);
        // Lists are only sorted every REFRESH_STEP, so they reach that much further than anything shows.
        const nearSq = (nearest + (far ? 0 : REFRESH_STEP)) ** 2;
        const farSq = far ? (Math.min(range * reach, limit) + REFRESH_STEP) ** 2 : 0;
        // What is seen as far as the haze simply stays; an outline further out would only seem to shrink.
        const gone = far ? (range * reach < limit ? range * reach : 0) : nearest;
        const thinnedSq = (PROPS_NEAR + REFRESH_STEP) ** 2;
        const blobSq = (55 * reach) ** 2;
        const farthest = Math.max(nearSq, farSq, blob ? blobSq : 0);
        near.count = 0;
        if (far) far.count = 0;
        for (const chunk of inView) {
          const list = chunk.lists[name];
          if (!list || chunk.distance ** 2 > farthest) continue;
          const m = list.matrices;
          for (let i = 0, count = m.length / 16; i < count; i++) {
            const o = i * 16;
            const dx = m[o + 12] - x;
            const dz = m[o + 14] - z;
            const d = dx * dx + dz * dz;
            const thinned = share < 1 && list.ranks[i] > share;
            if (d > farthest || (thinned && d > thinnedSq) || !cone.sees(m[o + 12], m[o + 14], PROP_WIDTH, KEEP_AROUND)) continue;
            if (d < nearSq) put(near, list, i, thinned ? Math.min(gone, PROPS_NEAR) : gone);
            else if (d < farSq) put(far, list, i, gone);
            if (blob && d < blobSq && (d < nearSq || d < farSq) && !list.moved?.[i] && blobs.count < BLOB_CAPACITY) {
              matrix.makeScale(blob * 1.15, 1, blob * 1.15).setPosition(m[o + 12], m[o + 13] + 0.014, m[o + 14]);
              matrix.toArray(blobs.instanceMatrix.array, blobs.count * 16);
              blobs.count += 1;
            }
          }
        }
        upload(near);
        if (far) upload(far);
      }
      upload(blobs);
    },
  };
}
