import * as THREE from 'three';
import { createRng } from '../../core/rng.js';
import { BONES, JOINT } from './rig.js';

/** Which colour of the palette a part uses. */
export const SLOT = { skin: 0, hair: 1, top: 2, shirt: 3, trousers: 4, shoes: 5, sole: 6, hat: 7 };
export const HAIR_STYLES = ['short', 'crop', 'bob', 'bun', 'beanie', 'bald'];

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bell = (v, width) => Math.exp(-(v * v) / (width * width));
const mix = (a, b, t) => a + (b - a) * t;

/** Collects rings of vertices, each vertex tied to one or two bones. */
class Sculpt {
  constructor() {
    this.position = [];
    this.uv = [];
    this.look = []; // palette slot, shade
    this.skinIndex = [];
    this.skinWeight = [];
    this.index = [];
  }

  vertex([x, y, z], slot, shade, [a, b = a, t = 0], uv = [-1, -1]) {
    this.position.push(x, y, z);
    this.uv.push(...uv);
    this.look.push(slot, shade);
    this.skinIndex.push(BONES[a], BONES[b], 0, 0);
    this.skinWeight.push(1 - t, t, 0, 0);
    return this.position.length / 3 - 1;
  }

  /**
   * Skin a tube over rings. Each ring: { at, u, v, rx, ry, bones, shade, power }, where u and
   * v span the ring and u x v points along the tube. power > 1 squares the section off.
   */
  tube(rings, sides, slot, { capStart = false, capEnd = false, warp = null } = {}) {
    const rows = rings.map((ring, i) => {
      const { at, u = [1, 0, 0], v = [0, 0, -1], rx, ry = rx, bones, shade = 1, power = 1, slot: own = slot } = ring;
      const row = [];
      for (let k = 0; k < sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        const round = (c) => Math.sign(c) * Math.abs(c) ** (1 / power);
        const c = round(Math.cos(t)) * rx;
        const s = round(Math.sin(t)) * ry;
        const p = [0, 1, 2].map((axis) => at[axis] + u[axis] * c + v[axis] * s);
        row.push(this.vertex(warp ? warp(p, t, i) : p, own, shade, bones));
      }
      return row;
    });
    this.stitch(rows, true);
    const cap = (ring, row, flip) => {
      const centre = this.vertex(ring.at, ring.slot ?? slot, ring.shade ?? 1, ring.bones);
      for (let k = 0; k < sides; k++) {
        const [a, b] = [row[k], row[(k + 1) % sides]];
        this.index.push(...(flip ? [centre, b, a] : [centre, a, b]));
      }
    };
    if (capStart) cap(rings[0], rows[0], true);
    if (capEnd) cap(rings[rings.length - 1], rows[rows.length - 1], false);
  }

  /** Join rows of vertex indices; null leaves a hole. */
  stitch(rows, closed) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const count = rows[i].length;
      for (let k = 0; k < count - (closed ? 0 : 1); k++) {
        const n = (k + 1) % count;
        const [a, b, c, d] = [rows[i][k], rows[i][n], rows[i + 1][n], rows[i + 1][k]];
        if ([a, b, c, d].includes(null)) continue;
        this.index.push(a, b, c, a, c, d);
      }
    }
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('rest', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('look', new THREE.Float32BufferAttribute(this.look, 2));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

const DOWN = { u: [1, 0, 0], v: [0, 0, 1] };
/** Bone pair for a point near a joint: all parent above, all child below. */
const across = (y, joint, spread, parent, child) => [parent, child, smooth(joint + spread, joint - spread, y)];

/**
 * @param {{ detail?: 0 | 1, hair?: string, build?: 'broad' | 'slim', sleeves?: 'long' | 'short' }} options
 */
export function buildCharacterGeometry({ detail = 1, hair = 'short', build = 'broad', sleeves = 'long' } = {}) {
  const s = new Sculpt();
  const slim = build === 'slim';
  addTorso(s, detail, slim);
  for (const side of [-1, 1]) {
    addArm(s, side, detail, slim, sleeves);
    addHand(s, side, detail);
    addLeg(s, side, detail, slim);
    addShoe(s, side, detail);
  }
  addHead(s, detail, hair);
  return s.build();
}

function addTorso(s, detail, slim) {
  const sides = detail ? 26 : 12;
  // Pelvis, under the jacket hem.
  s.tube([
    { at: [0, 0.8, 0.006], rx: 0.05, ry: 0.06, bones: ['hips'], shade: 0.7 },
    { at: [0, 0.84, 0.006], rx: 0.13, ry: 0.095, bones: ['hips'], shade: 0.85, power: 1.2 },
    { at: [0, 0.9, 0.008], rx: slim ? 0.174 : 0.166, ry: 0.115, bones: ['hips'], power: 1.15 },
    { at: [0, 1.0, 0.004], rx: 0.15, ry: 0.105, bones: ['hips'] },
  ], sides, SLOT.trousers, { capStart: true });

  // y, half width, half depth, centre z
  const profile = slim
    ? [[0.875, 0.176, 0.124, 0.006], [0.9, 0.18, 0.127, 0.006], [0.95, 0.174, 0.122, 0.004], [1.02, 0.158, 0.111, 0], [1.09, 0.147, 0.105, -0.002], [1.16, 0.15, 0.108, -0.002], [1.24, 0.161, 0.119, -0.004], [1.31, 0.168, 0.124, -0.002], [1.38, 0.172, 0.114, 0.006], [1.435, 0.166, 0.1, 0.012], [1.475, 0.14, 0.086, 0.016], [1.505, 0.1, 0.074, 0.018], [1.528, 0.069, 0.066, 0.018]]
    : [[0.875, 0.184, 0.128, 0.004], [0.9, 0.187, 0.131, 0.004], [0.95, 0.18, 0.126, 0.002], [1.02, 0.17, 0.12, 0], [1.09, 0.166, 0.117, 0], [1.16, 0.173, 0.119, 0], [1.24, 0.186, 0.127, -0.002], [1.31, 0.195, 0.131, 0], [1.38, 0.198, 0.124, 0.007], [1.435, 0.19, 0.108, 0.012], [1.475, 0.158, 0.092, 0.016], [1.505, 0.108, 0.077, 0.018], [1.528, 0.071, 0.067, 0.018]];
  const rings = [];
  const steps = detail ? 3 : 1;
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const [y, rx, ry, z] = profile[i].map((v, axis) => mix(v, profile[i + 1][axis], t));
      rings.push({ y, rx, ry, z });
    }
  }
  const [y, rx, ry, z] = profile[profile.length - 1];
  rings.push({ y, rx, ry, z });
  s.tube(rings.map((r) => ({
    at: [0, r.y, r.z], rx: r.rx, ry: r.ry, power: 1.18,
    bones: r.y < 1.14 ? across(-r.y, -1.04, 0.09, 'hips', 'spine') : across(-r.y, -1.24, 0.09, 'spine', 'chest'),
    shade: r.y < 0.885 ? 0.75 : 1,
  })), sides, SLOT.top, {
    // Cloth gathers above the hem and pulls across the back and chest.
    warp([px, py, pz], t) {
      if (!detail) return [px, py, pz];
      const gather = bell(py - 1.0, 0.075) * 0.0055 * Math.sin(py * 118 + Math.sin(t * 2) * 2.2 + t);
      const drape = bell(py - 1.2, 0.12) * 0.004 * Math.sin(t * 3 + py * 34);
      const k = 1 + (gather + drape) / 0.15;
      return [px * k, py, pz * k];
    },
  });
  // Stand-up collar, open at the throat, with a visible inside.
  const collarSides = detail ? 26 : 10;
  const collar = (grow, height) => {
    const row = [];
    for (let k = 0; k < collarSides; k++) {
      const t = (k / collarSides) * Math.PI * 2;
      const front = Math.max(0, Math.sin(t));
      const lift = height * (1 - 0.92 * smooth(0.72, 0.99, front));
      row.push(s.vertex([Math.cos(t) * (0.07 + grow), 1.515 + lift, 0.018 - Math.sin(t) * (0.066 + grow)], SLOT.top, grow > 0.004 ? 1.06 : 0.6, ['chest', 'neck', 0.35]));
    }
    return row;
  };
  s.stitch([collar(0.004, 0), collar(0.014, 0.022), collar(0.016, 0.052), collar(0.008, 0.055), collar(0.001, 0.02)], true);

  s.tube([
    { at: [0, 1.47, 0.02], rx: 0.062, ry: 0.06, bones: ['chest', 'neck', 0.5], slot: SLOT.shirt },
    { at: [0, 1.522, 0.018], rx: 0.0585, ry: 0.0575, bones: ['neck'], slot: SLOT.shirt, shade: 0.9 },
    { at: [0, 1.526, 0.018], rx: slim ? 0.05 : 0.055, ry: 0.0545, bones: ['neck'], shade: 0.8 },
    { at: [0, 1.56, 0.014], rx: slim ? 0.048 : 0.054, ry: 0.055, bones: ['neck', 'head', 0.4], shade: 0.85 },
    { at: [0, 1.61, 0.012], rx: slim ? 0.05 : 0.056, ry: 0.058, bones: ['head'], shade: 0.8 },
  ], detail ? 16 : 8, SLOT.skin);
}

function addArm(s, side, detail, slim, sleeves) {
  const { upperArmL, foreArmL, handL } = JOINT;
  const thin = slim ? 0.87 : 1;
  const x = (y) => side * (y > foreArmL[1]
    ? mix(Math.abs(foreArmL[0]), Math.abs(upperArmL[0]), (y - foreArmL[1]) / (upperArmL[1] - foreArmL[1]))
    : mix(Math.abs(handL[0]), Math.abs(foreArmL[0]), (y - handL[1]) / (foreArmL[1] - handL[1])));
  const z = (y) => (y > foreArmL[1] ? 0.015 : mix(handL[2], foreArmL[2], (y - handL[1]) / 0.25));
  const [upper, fore, hand] = ['upperArm', 'foreArm', 'hand'].map((n) => n + (side < 0 ? 'L' : 'R'));
  const short = sleeves === 'short';
  const rings = [
    { at: [side * 0.13, 1.492, 0.014], rx: 0.034, ry: 0.05, bones: ['chest'], shade: 0.95 },
    { at: [side * 0.158, 1.484, 0.014], rx: 0.046 * thin, ry: 0.06, bones: ['chest', upper, 0.35] },
    { at: [side * 0.178, 1.462, 0.014], rx: 0.057 * thin, ry: 0.066 * thin, bones: ['chest', upper, 0.62] },
  ];
  const add = (y, r, extra = {}) => rings.push({
    at: [x(y), y, z(y)], rx: r * 0.93, ry: r,
    bones: y > 1.3 ? ['chest', upper, smooth(1.5, 1.4, y)] : y > 1.02 ? across(y, foreArmL[1], 0.055, upper, fore) : [fore],
    ...extra,
  });
  const curve = [[1.43, 0.066], [1.39, 0.064], [1.33, 0.0605], [1.26, 0.0565], [1.215, 0.055], [1.175, 0.0555], [1.13, 0.053], [1.06, 0.049], [1.0, 0.0455], [0.96, 0.044]];
  const fine = detail ? 34 : 9;
  for (let i = 0; i <= fine; i++) {
    const y = mix(1.43, 0.955, i / fine);
    const k = curve.findIndex(([at]) => at <= y + 1e-6);
    const [y1, r1] = curve[Math.max(k, 0)] ?? curve[curve.length - 1];
    const [y0, r0] = curve[Math.max(k - 1, 0)];
    let r = (y0 === y1 ? r1 : mix(r0, r1, (y0 - y) / (y0 - y1))) * thin;
    const bare = short && y < 1.27;
    if (bare) r *= 0.82;
    // Creases stack up at the elbow and cuff.
    else if (detail) r += (bell(y - 1.175, 0.055) * 0.0032 + bell(y - 0.985, 0.03) * 0.0028) * Math.sin(y * 190);
    add(y, r, { slot: bare ? SLOT.skin : SLOT.top });
  }
  const bare = short ? { slot: SLOT.skin } : {};
  add(0.94, 0.044 * thin, { shade: 1.05, ...bare });
  add(0.93, 0.0435 * thin, { shade: 0.8, ...bare });
  add(0.932, 0.033, { shade: 0.45, ...bare });
  rings.push({ at: [x(0.94), 0.94, z(0.94)], rx: 0.026, ry: 0.031, bones: [fore], slot: SLOT.skin, shade: 0.7 });
  rings.push({ at: [x(0.925), 0.918, z(0.925)], rx: 0.0215, ry: 0.0295, bones: [fore, hand, 0.6], slot: SLOT.skin });
  s.tube(rings.map((r) => ({ ...DOWN, ...r })), detail ? 16 : 8, SLOT.top, {
    capStart: true,
    warp: detail ? ([px, py, pz], t) => {
      const twist = bell(py - 1.3, 0.1) * 0.0035 * Math.sin(py * 46 + t * 2);
      return [px + Math.cos(t) * twist, py, pz + Math.sin(t) * twist];
    } : null,
  });
}

/** Palm toward the thigh, fingers slightly curled. */
function addHand(s, side, detail) {
  const bone = side < 0 ? 'handL' : 'handR';
  const [hx, , hz] = JOINT[bone];
  const ring = (y, dx, dz, thick, wide, shade = 1) => ({ ...DOWN, at: [hx + side * dx, y, hz + dz], rx: thick, ry: wide, bones: [bone], shade, power: 1.3 });
  const sides = detail ? 12 : 6;
  if (!detail) {
    s.tube([ring(0.925, 0, 0, 0.021, 0.029), ring(0.87, 0, -0.004, 0.018, 0.043), ring(0.8, -0.01, -0.004, 0.015, 0.038), ring(0.755, -0.024, -0.004, 0.009, 0.026)], sides, SLOT.skin, { capEnd: true });
    return;
  }
  s.tube([ring(0.922, 0, 0, 0.0215, 0.0295), ring(0.9, 0, -0.002, 0.0205, 0.034), ring(0.872, 0.001, -0.005, 0.019, 0.041), ring(0.842, 0, -0.006, 0.017, 0.0425), ring(0.828, -0.002, -0.006, 0.013, 0.039)], sides, SLOT.skin, { capEnd: true });
  const lengths = [0.066, 0.075, 0.07, 0.054];
  lengths.forEach((length, i) => {
    const z = -0.036 + i * 0.0205;
    const rings = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      const curl = t * t * (0.022 + i * 0.004);
      const r = 0.0095 * (1 - 0.28 * t) * (i === 3 ? 0.88 : 1) * (k === 5 ? 0.62 : 1) * (k === 2 || k === 4 ? 1.05 : 1);
      rings.push(ring(0.834 - t * length, -0.001 - curl, z - 0.003 * t, r, r, i % 2 ? 1 : 0.97));
    }
    s.tube(rings, 7, SLOT.skin, { capEnd: true });
  });
  const thumb = [];
  for (let k = 0; k <= 4; k++) {
    const t = k / 4;
    const r = 0.0125 * (1 - 0.3 * t) * (k === 4 ? 0.6 : 1);
    thumb.push(ring(0.888 - t * 0.066, -0.006 - t * 0.014, -0.026 - Math.sin(t * 1.5) * 0.032, r, r));
  }
  s.tube(thumb, 7, SLOT.skin, { capEnd: true });
}

function addLeg(s, side, detail, slim) {
  const [thigh, shin] = side < 0 ? ['thighL', 'shinL'] : ['thighR', 'shinR'];
  const curve = [[0.93, 0.086], [0.86, 0.0915], [0.78, 0.0885], [0.68, 0.08], [0.58, 0.0705], [0.5, 0.0645], [0.44, 0.0625], [0.36, 0.0635], [0.26, 0.0595], [0.16, 0.0565], [0.1, 0.058], [0.062, 0.0595]];
  const count = detail ? 44 : 10;
  const rings = [];
  for (let i = 0; i <= count; i++) {
    const y = mix(0.93, 0.062, i / count);
    const k = Math.max(1, curve.findIndex(([at]) => at <= y + 1e-6));
    const [y0, r0] = curve[k - 1];
    const [y1, r1] = curve[k];
    let r = mix(r0, r1, (y0 - y) / (y0 - y1)) * (slim && y > 0.15 ? 0.94 : 1);
    if (detail) {
      r += bell(y - 0.5, 0.05) * 0.0028 * Math.sin(y * 170) + bell(y - 0.12, 0.05) * 0.0045 * Math.sin(y * 175);
      r += bell(y - 0.84, 0.05) * 0.0022 * Math.sin(y * 130);
    }
    const calf = bell(y - 0.35, 0.1) * 0.008;
    rings.push({
      ...DOWN, at: [side * mix(0.103, 0.09, smooth(0.5, 0.93, y)), y, 0.004 + calf + (y < 0.2 ? 0.01 : 0)],
      rx: r * 0.93, ry: r, bones: y > 0.8 ? ['hips', thigh, smooth(0.96, 0.83, y)] : across(y, 0.495, 0.06, thigh, shin),
      shade: y < 0.075 ? 0.8 : 1,
    });
  }
  const last = rings[rings.length - 1];
  rings.push({ ...last, at: [last.at[0], 0.07, last.at[2]], rx: 0.045, ry: 0.05, shade: 0.35 });
  s.tube(rings, detail ? 18 : 8, SLOT.trousers, {
    warp: detail ? ([px, py, pz], t) => {
      const fold = (bell(py - 0.74, 0.1) + bell(py - 0.24, 0.1)) * 0.0028 * Math.sin(py * 50 + t * 2 * side);
      return [px + Math.cos(t) * fold, py, pz + Math.sin(t) * fold];
    } : null,
  });
}

function addShoe(s, side, detail) {
  const bone = side < 0 ? 'footL' : 'footR';
  const x = side * 0.103;
  const forward = { u: [1, 0, 0], v: [0, -1, 0] }; // heel to toe is -z
  const body = [[0.098, 0.03, 0.05, 0.03], [0.09, 0.0365, 0.062, 0.042], [0.05, 0.041, 0.07, 0.056], [0.01, 0.0415, 0.066, 0.052], [-0.03, 0.0425, 0.056, 0.041], [-0.075, 0.047, 0.047, 0.032], [-0.12, 0.048, 0.042, 0.0275], [-0.155, 0.041, 0.038, 0.023], [-0.178, 0.026, 0.033, 0.015]];
  const splay = (z) => x + side * Math.max(0, -z) * 0.08;
  const sides = detail ? 16 : 8;
  s.tube(body.map(([z, rx, y, ry]) => ({ ...forward, at: [splay(z), y, z], rx, ry, bones: [bone], power: 1.25 })), sides, SLOT.shoes, { capStart: true, capEnd: true });
  s.tube(body.map(([z, rx], i) => ({ ...forward, at: [splay(z), 0.0145, i === 0 ? z + 0.004 : i === body.length - 1 ? z - 0.005 : z], rx: rx + 0.0045, ry: 0.0145, bones: [bone], power: 2.2 })), sides, SLOT.sole, { capStart: true, capEnd: true });
  if (!detail) return;
  for (let i = 0; i < 4; i++) {
    const z = -0.018 - i * 0.022;
    const y = 0.099 - i * 0.0105;
    s.tube([-1, 1].map((k) => ({ u: [0, 0, 1], v: [0, 1, 0], at: [splay(z) - k * 0.022, y - 0.004, z], rx: 0.0042, ry: 0.003, bones: [bone] })), 5, SLOT.sole, { capStart: true, capEnd: true });
  }
}

const HEAD = [0, 1.685, 0.004];

/** Point on the bare head in a direction, relative to the head's middle. */
function headPoint([dx, dy, dz]) {
  const front = -dz;
  let x = dx * 0.0735;
  let y = dy * 0.117;
  let z = dz * (dz > 0 ? 0.099 : 0.089);
  const low = smooth(0.05, -0.95, dy);
  x *= 1 - 0.3 * low * low - 0.05 * low;
  x *= 1 + 0.05 * Math.max(0, dz) * smooth(-0.2, 0.5, dy);
  if (dz > 0) z *= 1 - 0.5 * smooth(-0.25, -0.95, dy);
  else {
    z *= 1 + 0.08 * bell(x, 0.05); // flatter sides, fuller front
    z -= 0.012 * smooth(-0.45, -0.85, dy) * bell(x, 0.03) * smooth(0, 0.5, front); // chin
    if (front > 0.25) {
      const face = smooth(0.25, 0.55, front);
      const eyes = bell(Math.abs(x) - 0.0305, 0.0155) * bell(y - 0.009, 0.0125);
      z += 0.0085 * eyes * face;
      z += 0.004 * bell(Math.abs(x) - 0.012, 0.007) * bell(y - 0.008, 0.012) * face;
      z -= 0.0042 * bell(y - 0.03, 0.009) * bell(x, 0.045) * face; // brow
      z -= 0.0045 * bell(Math.abs(x) - 0.043, 0.014) * bell(y + 0.017, 0.013) * face; // cheekbones
      const t = clamp((0.012 - y) / 0.047);
      const nose = (0.004 + 0.0195 * t ** 1.25) * bell(x, 0.0075 + 0.0062 * t) * smooth(-0.045, -0.036, y) * smooth(0.028, 0.008, y);
      z -= nose * face;
      z -= 0.0042 * bell(Math.abs(x) - 0.0125, 0.0055) * bell(y + 0.033, 0.0065) * face; // nostrils
      z -= 0.0062 * bell(x, 0.021) * (bell(y + 0.0605, 0.0048) + 1.1 * bell(y + 0.0715, 0.0055)) * face; // lips
      z += 0.0035 * bell(x, 0.019) * bell(y + 0.0655, 0.0024) * face;
      z += 0.003 * bell(x, 0.024) * bell(y + 0.083, 0.006) * face;
      z += 0.0025 * bell(Math.abs(x) - 0.031, 0.01) * bell(y + 0.052, 0.02) * face; // hollow beside the mouth
    }
  }
  return [x, y, z];
}

/** Lowest hair, as the sine of height on the head, for an angle from the face. */
function hairline(style, angle) {
  const a = Math.abs(angle);
  const front = style === 'bob' ? 0.5 : style === 'beanie' ? 0.24 : 0.58 + 0.025 * Math.cos(a * 4);
  if (style === 'beanie') return mix(front, -0.12, smooth(0.6, 2.2, a));
  if (style === 'bob') return mix(front, -0.93, smooth(0.95, 1.3, a));
  const sideburn = mix(front, -0.16, smooth(0.95, 1.32, a));
  return mix(sideburn, -0.6, smooth(1.75, 2.3, a));
}

function addHead(s, detail, style) {
  const columns = detail ? 48 : 16;
  const rowsUp = detail ? 44 : 14;
  // Columns crowd toward the face, rows toward its middle, where the shape is finest.
  const angleOf = (k) => {
    const t = (k / columns) * 2 - 1;
    return Math.sign(t) * Math.abs(t) ** (detail ? 1.55 : 1.2) * Math.PI;
  };
  const latitude = (j) => {
    const t = (j / rowsUp) * 2 - 1;
    return (t * 0.72 + t ** 3 * 0.28) * (Math.PI / 2) - 0.32 * bell(t, 0.8) * (1 - t * t);
  };
  const direction = (angle, lat) => [Math.sin(angle) * Math.cos(lat), Math.sin(lat), -Math.cos(angle) * Math.cos(lat)];
  const place = (p) => p.map((v, i) => v + HEAD[i]);
  const rows = [];
  for (let j = 0; j <= rowsUp; j++) {
    const row = [];
    for (let k = 0; k < columns; k++) {
      const d = direction(-angleOf(k), latitude(j));
      const p = headPoint(d);
      const uv = d[2] < 0.1 ? [(p[0] + 0.08) / 0.16, (p[1] + 0.12) / 0.16] : [-1, -1];
      const shade = 1 - 0.22 * smooth(-0.5, -1, d[1]);
      row.push(s.vertex(place(p), SLOT.skin, shade, ['head'], uv));
    }
    rows.push(row);
  }
  s.stitch(rows, true);

  for (const side of [-1, 1]) {
    const lobe = [[0.003, 0.011, 0.02], [0.009, 0.015, 0.029], [0.015, 0.0165, 0.031], [0.0165, 0.011, 0.024]];
    s.tube(lobe.map(([out, rx, ry], i) => ({
      u: [0, side * 0.12, 1], v: [0, -side, side * 0.12],
      at: [side * (0.0685 + out), 1.684, 0.012 + out * 0.6], rx, ry, bones: ['head'], shade: i > 2 ? 0.72 : 0.95,
    })), detail ? 12 : 6, SLOT.skin, { capEnd: true });
  }
  if (style !== 'bald') addHair(s, detail, style, direction, place);
}

function addHair(s, detail, style, direction, place) {
  const rng = createRng('hair', style);
  const columns = detail ? 56 : 14;
  const rowsUp = detail ? 26 : 8;
  const hat = style === 'beanie';
  const slot = hat ? SLOT.hat : SLOT.hair;
  const volume = { short: 0.016, crop: 0.0055, bob: 0.016, bun: 0.008, beanie: 0.012 }[style];
  const tufts = Array.from({ length: columns }, () => rng.range(0.55, 1.35));
  const rows = [];
  for (let j = 0; j <= rowsUp; j++) {
    const row = [];
    const t = j / rowsUp;
    for (let k = 0; k < columns; k++) {
      const angle = (k / columns) * Math.PI * 2 - Math.PI;
      const from = Math.asin(hairline(style, angle));
      const lat = mix(from, Math.PI / 2, t);
      const d = direction(-angle, lat);
      const p = headPoint(d);
      let thick = 0.0012 + volume * smooth(0, 0.2, t);
      if (style === 'short') {
        // Swept up and to one side, tighter around the ears.
        thick += 0.017 * smooth(0.55, 0.95, d[1]) * (1 + 0.35 * d[0]) + 0.01 * smooth(0.3, 0.9, -d[2]) * smooth(0.45, 0.8, d[1]);
        thick *= mix(0.55, 1, smooth(-0.1, 0.55, d[1]));
      }
      if (style === 'bob') thick += 0.006 * smooth(0.2, -0.6, d[1]);
      if (hat) thick += 0.02 * smooth(0.6, 1, d[1]) + (t < 0.16 ? 0.006 : 0);
      if (!hat && detail) thick += thick * 0.5 * (tufts[k] - 1) * (0.6 + 0.4 * Math.sin(t * 9 + k));
      const ridge = hat && k % 2 ? 0.0014 : 0;
      row.push(s.vertex(place(p.map((v, i) => v + d[i] * (thick + ridge))), slot, hat ? 1 - 0.18 * (k % 2) : mix(0.62, 1.12, smooth(0, 0.5, t)) * mix(0.9, 1.1, tufts[k] - 0.5), ['head']));
    }
    rows.push(row);
  }
  s.stitch(rows, true);
  if (style === 'bob') {
    // Curtain down to the jaw, open at the face.
    const hang = [];
    const steps = detail ? 40 : 12;
    for (let j = 0; j < 5; j++) {
      const row = [];
      for (let k = 0; k <= steps; k++) {
        const angle = mix(1.12, Math.PI * 2 - 1.12, k / steps);
        const y = mix(0.035, -0.135, j / 4) + (j === 4 ? rng.range(-0.006, 0.006) : 0);
        const r = 0.09 + 0.012 * Math.sin((j / 4) * 2.2);
        row.push(s.vertex(place([-Math.sin(angle) * r * 0.98, y, -Math.cos(angle) * r * 1.12 + 0.006]), slot, mix(1.05, 0.75, j / 4) * rng.range(0.9, 1.08), ['head']));
      }
      hang.push(row);
    }
    hang.reverse();
    s.stitch(hang, false);
    s.stitch(hang.map((row) => row.slice().reverse()), false);
  }
  if (style === 'bun') {
    const rings = [];
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI;
      rings.push({ u: [1, 0, 0], v: [0, 1, 0], at: [0, 1.748, 0.118 - Math.cos(a) * 0.034], rx: Math.max(0.002, Math.sin(a) * 0.041), bones: ['head'], shade: 0.85 + 0.2 * (i % 2) });
    }
    s.tube(rings, detail ? 14 : 7, slot, { capStart: true, capEnd: true });
  }
}
