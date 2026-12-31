import * as THREE from 'three';
import { GeoBuilder } from '../world/geo-builder.js';
import { beam, BLACK, CHROME, DARK } from './car-parts.js';

const WHITE = 0xffffff;
const METAL = 0x6d7375;
const SEAT = 0x4a4238;
const LAMP = 0xd9dedf;
const RED = 0xbd2920;

/** The forks turn about this line through the middle of the front wheel, leaning back like the forks themselves. */
const RAKE = new THREE.Vector3(0, 0.61, 0.28).normalize();

/** A smooth body along z. @param {number[][]} rings [z, height of its middle, half width, half height] from front to back */
function loft(target, rings, hex, sides) {
  const g = new GeoBuilder();
  const at = ([z, y, w, h], k) => {
    const a = (k / sides) * Math.PI * 2;
    return [Math.cos(a) * w, y + Math.sin(a) * h, z];
  };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) g.quad(at(rings[i + 1], k), at(rings[i], k), at(rings[i], k + 1), at(rings[i + 1], k + 1), hex);
  for (const [ring, front] of [[rings[0], true], [rings[rings.length - 1], false]]) {
    const middle = [0, ring[1], ring[0]];
    for (let k = 0; k < sides; k++) {
      const [a, b] = front ? [at(ring, k + 1), at(ring, k)] : [at(ring, k), at(ring, k + 1)];
      g.quad(middle, a, b, b, hex);
    }
  }
  target.merge(g.smooth(50));
}

/** Tank, side covers and tail: what the garage paints. */
function addPaint(g, sides) {
  loft(g, [[-0.45, 0.3, 0.05, 0.05], [-0.4, 0.32, 0.11, 0.1], [-0.22, 0.33, 0.155, 0.135], [-0.02, 0.29, 0.125, 0.12], [0.1, 0.23, 0.08, 0.07]], WHITE, sides);
  loft(g, [[0.5, 0.21, 0.07, 0.04], [0.62, 0.235, 0.105, 0.055], [0.82, 0.29, 0.075, 0.045], [0.98, 0.33, 0.035, 0.02]], WHITE, sides);
  for (const x of [-1, 1]) g.hexa([[x * 0.11 - 0.012, -0.06, 0.12], [x * 0.11 + 0.012, -0.06, 0.12], [x * 0.11 + 0.012, -0.02, 0.42], [x * 0.11 - 0.012, -0.02, 0.42],
    [x * 0.1 - 0.012, 0.14, 0.1], [x * 0.1 + 0.012, 0.14, 0.1], [x * 0.1 + 0.012, 0.14, 0.5], [x * 0.1 - 0.012, 0.14, 0.5]], WHITE, { bottom: true });
}

/** Engine, frame, seat and exhaust. @param {number} detail 2 near, 1 far, 0 at the horizon */
function addWorks(g, detail) {
  const sides = [6, 8, 14][detail];
  loft(g, [[0.06, 0.24, 0.08, 0.035], [0.22, 0.225, 0.135, 0.05], [0.48, 0.25, 0.125, 0.05], [0.72, 0.31, 0.09, 0.04], [0.8, 0.325, 0.05, 0.02]], SEAT, sides);
  g.box(0, -0.3, 0.02, 0.3, 0.2, 0.44, METAL, { topX: 0.24, topZ: 0.36, bottom: true });
  // Two cylinders side by side, leaning forward, with their fins.
  for (let i = 0; i < (detail === 2 ? 7 : 1); i++) {
    const t = detail === 2 ? i / 7 : 0;
    g.box(0, -0.1 + t * 0.24, -0.1 - t * 0.05, detail === 2 && i % 2 ? 0.23 : 0.29, detail === 2 ? 0.034 : 0.24, detail === 2 && i % 2 ? 0.15 : 0.19, i % 2 ? DARK : METAL, { bottom: true });
  }
  for (const x of [-1, 1]) {
    beam(g, [x * 0.05, 0.33, -0.46], [x * 0.12, -0.28, -0.2], 0.032, BLACK);
    beam(g, [x * 0.12, -0.28, -0.2], [x * 0.12, -0.27, 0.28], 0.032, BLACK);
    beam(g, [x * 0.1, -0.12, 0.26], [x * 0.1, -0.19, 0.7], 0.045, DARK);
    beam(g, [x * 0.125, -0.17, 0.63], [x * 0.115, 0.2, 0.48], 0.045, detail === 2 ? CHROME : DARK);
    if (!detail) continue;
    beam(g, [x * 0.08, 0.18, 0.1], [x * 0.1, 0.22, 0.78], 0.03, BLACK);
    beam(g, [x * 0.12, -0.27, 0.28], [x * 0.09, 0.18, 0.14], 0.03, BLACK);
    beam(g, [x * 0.1, -0.2, 0.18], [x * 0.24, -0.2, 0.18], 0.026, BLACK); // where the feet stand
    beam(g, [x * 0.07, 0.02, -0.2], [x * 0.1, -0.24, -0.3], 0.036, CHROME);
    beam(g, [x * 0.1, -0.24, -0.3], [x * 0.13, -0.32, 0.2], 0.036, CHROME);
    const pipe = new GeoBuilder();
    loft(pipe, [[0.16, 0, 0.022, 0.022], [0.3, 0, 0.044, 0.044], [0.86, 0.06, 0.05, 0.05], [0.9, 0.065, 0.034, 0.034]], detail === 2 ? CHROME : METAL, sides);
    g.merge(pipe.transform(new THREE.Matrix4().makeTranslation(x * 0.17, -0.3, 0)));
  }
  g.box(0, 0.255, 0.985, 0.13, 0.05, 0.03, RED, { bottom: true });
  // The mudguard at the back, which holds the plate.
  g.hexa([[-0.07, 0.17, 0.66], [0.07, 0.17, 0.66], [0.07, 0.05, 1.02], [-0.07, 0.05, 1.02], [-0.07, 0.19, 0.66], [0.07, 0.19, 0.66], [0.07, 0.24, 1.0], [-0.07, 0.24, 1.0]], BLACK, { bottom: true });
  if (detail === 2) beam(g, [-0.13, -0.3, 0.12], [-0.2, -0.42, 0.24], 0.022, BLACK); // its stand, folded away
}

/** Forks, bars, lamp and front mudguard, from the middle of the front wheel. */
function addBars(g, detail) {
  const sides = [6, 8, 14][detail];
  for (const x of [-1, 1]) {
    beam(g, [x * 0.095, 0, 0], [x * 0.095, 0.61, 0.28], detail === 2 ? 0.045 : 0.05, detail === 2 ? CHROME : METAL);
    beam(g, [x * 0.05, 0.62, 0.285], [x * 0.2, 0.7, 0.32], 0.026, BLACK);
    beam(g, [x * 0.2, 0.7, 0.32], [x * 0.37, 0.69, 0.4], detail === 2 ? 0.034 : 0.04, BLACK);
    if (detail !== 2) continue;
    beam(g, [x * 0.22, 0.7, 0.3], [x * 0.27, 0.84, 0.29], 0.014, BLACK);
    g.box(x * 0.29, 0.82, 0.29, 0.12, 0.075, 0.025, BLACK, { bottom: true });
    beam(g, [x * 0.21, 0.69, 0.27], [x * 0.35, 0.68, 0.33], 0.012, CHROME);
  }
  g.box(0, 0.5, 0.235, 0.24, 0.035, 0.07, DARK, { bottom: true });
  const lamp = new GeoBuilder();
  loft(lamp, [[0, 0, 0.088, 0.088], [0.03, 0, 0.1, 0.1], [0.1, 0, 0.085, 0.085], [0.16, 0, 0.04, 0.04]], BLACK, sides);
  loft(lamp, [[-0.022, 0, 0.05, 0.05], [0.004, 0, 0.084, 0.084], [0.01, 0, 0.084, 0.084]], LAMP, sides);
  g.merge(lamp.transform(new THREE.Matrix4().makeTranslation(0, 0.56, 0.06)));
  if (detail === 2) g.box(0, 0.67, 0.2, 0.16, 0.05, 0.06, DARK, { topZ: 0.03 });
  // The mudguard over the front wheel.
  const steps = detail === 2 ? 7 : 3;
  for (let i = 0; i < steps; i++) {
    const ring = (k, r) => {
      const a = -0.55 + (k / steps) * 1.75;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    const [[y0, z0], [y1, z1]] = [ring(i, 0.335), ring(i + 1, 0.335)];
    g.hexa([[-0.065, y1 - 0.012, z1], [-0.065, y0 - 0.012, z0], [0.065, y0 - 0.012, z0], [0.065, y1 - 0.012, z1], [-0.065, y1, z1], [-0.065, y0, z0], [0.065, y0, z0], [0.065, y1, z1]], BLACK, { bottom: true });
  }
}

const turned = new THREE.Quaternion();
const middle = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
/** Where the bars are when they are turned by `steer` radians, in the frame of the bike. */
export const barsAt = (out, { bike, wheel }, steer) => out.compose(middle.set(0, bike.hub, wheel.front), turned.setFromAxisAngle(RAKE, steer), ONE);

const point = new THREE.Vector3();
const matrix = new THREE.Matrix4();
/** The middle of a grip of the bars. @param {number} k 0 left, 1 right */
export const gripPoint = (out, body, k, steer) => out.copy(point.set(k ? 0.31 : -0.31, 0.705, 0.375)).applyMatrix4(barsAt(matrix, body, steer));

/** What buildCarGeometry gives for a car, and `bars`: drawn on their own, because they turn. */
export function buildBike(body) {
  const { bike, wheel } = body;
  const [paint, trim, glass, bars] = Array.from({ length: 4 }, () => new GeoBuilder());
  addPaint(paint, 16);
  addWorks(trim, 2);
  addBars(bars, 2);
  glass.quad([0.05, 0.47, -0.58], [-0.05, 0.47, -0.58], [-0.05, 0.5, -0.57], [0.05, 0.5, -0.57], 0x2a3134); // the glass over its two dials
  const far = [1, 0].map((detail) => {
    const g = new GeoBuilder();
    addPaint(g, detail ? 8 : 5);
    addWorks(g, detail);
    const front = new GeoBuilder();
    addBars(front, detail);
    g.merge(front.transform(barsAt(new THREE.Matrix4(), body, 0)));
    for (const z of [wheel.front, wheel.back]) {
      const tyre = new GeoBuilder();
      tyre.prism(0, -wheel.width / 2, 0, wheel.radius * 0.93, wheel.radius * 0.93, wheel.width, detail ? 14 : 8, 0x191b1d, { top: METAL });
      g.merge(tyre.transform(new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, bike.hub, z)));
    }
    return g.build();
  });
  return {
    paint: paint.build(), trim: trim.build(), glass: glass.build(), bars: bars.build(), far: far[0], low: far[1],
    lamps: { front: [0.03, bike.hub + 0.56, wheel.front + 0.03], back: [0.04, 0.28, 1] }, wipers: { pivots: [], y: 0, z: 0, up: [0, 1, 0], out: [0, 0, 1] },
  };
}
