import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { CARGO } from '../island/places.js';
import { CONTAINER_COLORS } from './plan-waterfront.js';
import { smoothstep } from './terrain.js';

/** The bridge: its road rises from the shore at x1, is level over the channel, and comes down on the island at x0. high: metres; ramp: length of one slope. */
export const BRIDGE = { x0: -610, x1: -232, z: 620, half: 6.6, high: 4.7, ramp: 112 };
/** Middle and half size of the island, its round corners, and where its northern quay stands in deep water. */
export const ISLAND = { x: -915, z: 510, halfX: 315, halfZ: 300, round: 70, quay: { x0: -1120, x1: -690, z: 222 } };
/** Concrete: the yard, the apron under the cranes, the halls, the canteen, the fuel. Middle and half size. */
export const ISLAND_YARDS = [[-915, 365, 255, 95], [-905, 236, 215, 15], [-960, 700, 165, 60], [-703, 653, 26, 22], [-622, 728, 12, 15]];
/** The way through the hills south of the city. x, z: middle line; flat, slope: metres beside it. */
export const VALLEY = { line: [[405, 372], [405, 545], [385, 600], [330, 620], [-250, 620]], flat: 15, slope: 62 };

/** Height of the road on the bridge over the other streets, 0 anywhere else. */
export function riseAt(x, z) {
  const { x0, x1, high, ramp, half } = BRIDGE;
  if (x <= x0 || x >= x1 || Math.abs(z - BRIDGE.z) > half) return 0;
  return high * smoothstep(0, ramp, Math.min(x - x0, x1 - x));
}

/** Metres outside the shore of the island, below 0 on it. */
export function offIsland(x, z) {
  const qx = Math.abs(x - ISLAND.x) - ISLAND.halfX + ISLAND.round, qz = Math.abs(z - ISLAND.z) - ISLAND.halfZ + ISLAND.round;
  return exact.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - ISLAND.round;
}

/** Metres from the middle of the road through the hills. */
export function offValley(x, z) {
  let best = Infinity;
  const { line } = VALLEY;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, exact.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/**
 * The harbour island and the road there, as plain data. A slice ends wherever it yields.
 * @param {number} seed @param {number} z of the city's south-east corner
 */
export function* island(seed, z) {
  const rng = createRng(seed, 'island');
  const B = BRIDGE;
  const points = [[405, z], [405, 540], [325, B.z], [B.x1, B.z], [B.x0, B.z], [-640, B.z], [-640, 340], [-720, 260], [-1110, 260],
    [-1190, 340], [-1190, B.z], [-1190, 700], [-1110, 780], [-720, 780], [-640, 700]];
  // from, to, name, control point of a bend, bridge
  const links = [[0, 1, 4], [1, 2, 4, [405, B.z]], [2, 3, 4], [3, 4, 5, null, true], [4, 5, 5], [5, 6, 6], [6, 7, 6, [-640, 260]], [7, 8, 6], [8, 9, 6, [-1190, 260]],
    [9, 10, 6], [10, 11, 6], [11, 12, 6, [-1190, 780]], [12, 13, 6], [13, 14, 6, [-640, 780]], [14, 5, 6], [5, 10, 7]];
  const props = [], structures = [], markings = [], walks = [], beacons = [], decals = [];
  const box = (x, y, bz, sx, sy, sz, hex, more = {}) => structures.push({ shape: 'box', x, y, z: bz, sx, sy, sz, hex, solid: true, ...more });
  const drum = (x, y, bz, sx, sy, sz, hex, solid = true) => structures.push({ shape: 'cylinder', x, y, z: bz, sx, sy, sz, sides: 14, hex, solid });
  const beam = (x, y, bz, to, sx, hex) => structures.push({ shape: 'beam', x, y, z: bz, to, sx, hex, solid: false });
  const block = (corners, hex, more = {}) => {
    const mid = (k) => corners.reduce((sum, c) => sum + c[k], 0) / 8;
    structures.push({ shape: 'hexa', x: mid(0), y: mid(1), z: mid(2), corners, hex, solid: true, ...more });
  };
  const prop = (type, x, pz, yaw = 0, scale = 1, y = -0.07) => props.push({ type, x, y, z: pz, yaw, scale });
  const paint = (x, pz, sx, sz, hex, y = 0.014, more = {}) => markings.push({ x, z: pz, sx, sz, hex, y, yaw: 0, ...more });
  const light = 0xd2ccad, metal = 0x434945, yellow = 0xdca338, orange = 0xb8622c, concrete = 0x77766f, rail = 0x8b9190, steel = 0x4d6a6b;

  for (const link of links) {
    const [i, j, , bend, bridge] = link;
    const [x, y] = points[i], [a, b] = points[j];
    if (bend) {
      const line = Array.from({ length: 17 }, (_, k) => {
        const t = k / 16, u = 1 - t;
        return { x: u * u * x + 2 * u * t * bend[0] + t * t * a, z: u * u * y + 2 * u * t * bend[1] + t * t * b };
      });
      link[3] = line;
      for (let k = 1; k < line.length; k++) {
        const p = line[k - 1], q = line[k];
        const d = exact.hypot(q.x - p.x, q.z - p.z);
        const ux = (q.x - p.x) / d, uz = (q.z - p.z) / d;
        for (const side of [-4.6, 0, 4.6]) markings.push({ x: (q.x + p.x) / 2 - side * uz, z: (q.z + p.z) / 2 + side * ux, sx: side ? d + 0.4 : 4, sz: 0.15, y: 0.014, hex: side ? light : yellow, yaw: -exact.atan2(uz, ux) });
      }
      yield;
      continue;
    }
    if (bridge) continue;
    const dx = Math.sign(a - x), dz = Math.sign(b - y), n = Math.abs(a - x) + Math.abs(b - y);
    for (let t = 10; t < n - 8; t += 10) {
      paint(x + t * dx, y + t * dz, dx ? 4 : 0.14, dz ? 4 : 0.14, yellow);
      for (const s of [-4.6, 4.6]) paint(x + t * dx + s * dz, y + t * dz + s * dx, dx ? 10 : 0.14, dz ? 10 : 0.14, light);
    }
    yield;
  }

  // The bridge: short straight pieces that share their edges, so that nothing trips over a joint.
  const STEP = 6;
  const pieces = Math.round((B.x1 - B.x0) / STEP);
  const wide = (B.x1 - B.x0) / pieces;
  for (let k = 0; k < pieces; k++) {
    const [xa, xb] = [B.x0 + k * wide, B.x0 + (k + 1) * wide];
    const [ya, yb] = [xa, xb].map((v) => riseAt(v, B.z));
    const slab = (z0, z1, low, high) => [[xa, ya + low, z0], [xb, yb + low, z0], [xb, yb + low, z1], [xa, ya + low, z1], [xa, ya + high, z0], [xb, yb + high, z0], [xb, yb + high, z1], [xa, ya + high, z1]];
    block(slab(B.z - B.half, B.z + B.half, -0.62, 0), concrete, { road: true, bottom: true });
    for (const s of [-1, 1]) {
      const [near, far] = [B.z + s * (B.half - 0.42), B.z + s * B.half].sort((p, q) => p - q);
      block(slab(near, far, 0, 0.82), rail);
      paint((xa + xb) / 2, B.z + s * 4.6, wide, 0.14, light, (ya + yb) / 2 + 0.016, { rise: yb - ya });
    }
    if (k % 2 === 0) paint((xa + xb) / 2, B.z, wide, 0.14, yellow, (ya + yb) / 2 + 0.016, { rise: yb - ya });
    if (k % 7 === 3 && ya > 1) for (const s of [-1, 1]) prop('lamp', xa, B.z + s * (B.half + 0.25), s > 0 ? 0 : Math.PI, 1, ya - 0.3);
  }
  const middle = (B.x0 + B.x1) / 2;
  for (let x = B.x0 + 26; x < B.x1 - 10; x += 46) {
    for (const s of [-1, 1]) drum(x, -11, B.z + s * 4.1, 1.15, 11 + Math.max(0.1, riseAt(x, B.z)) - 0.6, 1.15, 0x8a8880);
    box(x, riseAt(x, B.z) - 1.5, B.z, 2.4, 0.9, 12.6, 0x8a8880, { bottom: true });
  }
  // Two steel bows over the channel, with hangers.
  const BOW = { half: 66, high: 15, parts: 12 };
  const bow = (t) => [middle + BOW.half * t, B.high + BOW.high * (1 - t * t)];
  for (const s of [-1, 1]) for (let k = 0; k < BOW.parts; k++) {
    const [p, q] = [bow(-1 + (2 * k) / BOW.parts), bow(-1 + (2 * (k + 1)) / BOW.parts)];
    const side = B.z + s * (B.half + 0.6);
    beam(p[0], p[1], side, [q[0], q[1], side], 0.9, steel);
    if (k) beam(p[0], p[1], side, [p[0], B.high - 0.4, side], 0.16, metal);
    if (s > 0 && k > 2 && k < BOW.parts - 1) beam(p[0], p[1], side, [p[0], p[1], B.z - B.half - 0.6], 0.5, steel);
  }
  for (const t of [-0.5, 0, 0.5]) beacons.push({ x: bow(t)[0], y: bow(t)[1] + 0.9, z: B.z, kind: 'red' });
  yield;

  // Customs: a roof over the road where the bridge comes down, with a booth on either side and the barriers up.
  const gate = -624;
  for (const s of [-1, 1]) {
    for (const x of [gate - 7, gate + 7]) box(x, 0, B.z + s * 7.4, 0.5, 5.9, 0.5, metal);
    box(gate, -0.05, B.z + s * 9.4, 5, 2.9, 2.6, light, { top: 0x5a5d5c });
    box(gate, 1.05, B.z + s * 9.4, 5.1, 1.1, 2.7, 0x2b3a3e, { solid: false });
    beam(gate + 4, 0.9, B.z + s * 6.6, [gate + 4, 5.3, B.z + s * 5.4], 0.14, 0xb44a36);
    for (let k = 0; k < 7; k++) prop('fence', -617 - k * 0.01, B.z + s * (14 + k * 2.9), Math.PI / 2);
  }
  box(gate, 5.9, B.z, 17, 0.7, 18, 0xa9a48f, { bottom: true });
  box(gate, 6.6, B.z, 17.4, 0.35, 18.4, 0x2e6269);
  prop('lamp', gate + 12, B.z + 8, 0);

  // Terminal: one wide yard, its quay, the ship alongside and three cranes over both.
  const Q = ISLAND.quay;
  box((Q.x0 + Q.x1) / 2, -11, Q.z + 4, Q.x1 - Q.x0, 11.02, 8, 0x77766f);
  for (let x = Q.x0 + 10; x < Q.x1; x += 21) {
    prop('bollard', x, Q.z + 1.2, 0, 1.3, 0.02);
    box(x + 8, -1.7, Q.z - 0.3, 1, 1.5, 0.6, 0x232526, { solid: false });
  }
  for (const s of [229, 245]) paint(-905, s, 420, 0.35, 0x3a3c3c, 0.0);
  const ship = { x: -930, z: Q.z - 12.4, long: 118, wide: 20 };
  const hull = (x0, x1, half0, half1, y0, y1, hex, flare = 1) => block([
    [x0, y0, ship.z - half0 * flare], [x1, y0, ship.z - half1 * flare], [x1, y0, ship.z + half1 * flare], [x0, y0, ship.z + half0 * flare],
    [x0, y1, ship.z - half0], [x1, y1, ship.z - half1], [x1, y1, ship.z + half1], [x0, y1, ship.z + half0]], hex);
  const [back, front] = [ship.x - ship.long / 2, ship.x + ship.long / 2];
  for (const [y0, y1, hex] of [[-6, 0.4, 0x6d2f27], [0.4, 6.2, 0x31444b]]) {
    hull(back, front, 10, 10, y0, y1, hex, 0.97);
    hull(front, front + 13, 10, 5.4, y0, y1, hex, 0.9);
    hull(front + 13, front + 20, 5.4, 0.4, y0, y1 + (y1 > 1 ? 1.2 : 0), hex, 0.7);
  }
  box(ship.x, 6.2, ship.z, ship.long, 0.5, 19, 0x59605f);
  box(back + 12, 6.7, ship.z, 13, 13, 17, 0xc3bda9, { top: 0x5a5d5c });
  for (let y = 9; y < 19; y += 3) box(back + 12, y, ship.z, 13.2, 1.1, 15.6, 0x2a3639, { solid: false });
  box(back + 13, 19.7, ship.z, 10, 2.8, 20, 0xc3bda9, { top: 0x5a5d5c });
  drum(back + 7, 19, ship.z, 2.1, 7, 1.7, 0x8c3f30);
  for (let bay = 0; bay < 6; bay++) for (let row = 0; row < 6; row++) {
    const high = rng.int(0, 3);
    for (let k = 0; k < high; k++) box(back + 29 + bay * 14, 6.7 + k * 2.6, ship.z - 6.6 + row * 2.62, 12.2, 2.55, 2.44, rng.pick(CONTAINER_COLORS), { skin: 'container', solid: k === 0 });
  }
  for (const [x, z1, y] of [[back + 12, ship.z, 23.4], [front + 12, ship.z, 9.4]]) beacons.push({ x, y, z: z1, kind: 'red' });
  yield;
  for (const [n, x] of [-1010, -930, -800].entries()) {
    const hex = [orange, 0x55747c, orange][n];
    for (const dx of [-9, 9]) {
      for (const cz of [229, 245]) {
        box(x + dx, 0, cz, 1.5, 30, 1.5, hex);
        box(x + dx, 0, cz, 4.4, 1.3, 2, metal);
      }
      beam(x + dx, 1.5, 229, [x + dx, 15, 245], 0.6, hex);
      beam(x + dx, 15, 245, [x + dx, 29, 229], 0.6, hex);
      box(x + dx * 0.42, 30, 214, 1.1, 2, 74, hex, { bottom: true });
      beam(x + dx * 0.42, 44, 231, [x + dx * 0.42, 32, 181], 0.4, hex);
      beam(x + dx * 0.42, 44, 231, [x + dx * 0.42, 32, 250], 0.4, hex);
      box(x + dx * 0.42, 32, 231, 1, 12.5, 1, hex, { solid: false });
    }
    for (const [y, cz] of [[9, 229], [9, 245], [29, 229], [29, 245]]) box(x, y, cz, 18, 1.2, 1.2, hex, { bottom: true });
    box(x, 32, 246, 8, 4.6, 9, 0xb9b39e);
    const trolley = ship.z + rng.range(-5, 5);
    box(x, 28.4, trolley, 7, 1.6, 4, metal, { bottom: true });
    const drop = rng.range(13, 20);
    for (const dx of [-2.6, 2.6]) drum(x + dx, drop + 3, trolley, 0.06, 25.5 - drop, 0.06, 0x222425, false);
    box(x, drop, trolley, 12.2, 2.55, 2.44, rng.pick(CONTAINER_COLORS), { skin: 'container' });
    box(x, drop + 2.55, trolley, 11, 0.5, 2, yellow, { solid: false });
    beacons.push({ x: x - 4, y: 45.4, z: 231, kind: 'red' }, { x: x + 4, y: 45.4, z: 231, kind: 'red' }, { x, y: 33.2, z: 178, kind: 'red' });
    // Work lamps under the beam and on the legs, with light on the ground below them.
    for (const dx of [-7, 0, 7]) beacons.push({ x: x + dx, y: 29.6, z: 236, kind: 'work' });
    for (const dx of [-9, 9]) beacons.push({ x: x + dx, y: 11, z: 246.2, kind: 'work' });
    for (const dx of [-5, 5]) prop('lamp', x + dx, 247.6, Math.PI, 2);
    yield;
  }
  // Rows of containers with lanes between them, and a wide one down the middle for whoever likes to go fast.
  for (let col = 0; col < 7; col++) for (let row = 0; row < 6; row++) {
    const [bx, bz] = [-1126 + col * 66 + (col > 3 ? 16 : 0), 290 + row * 27];
    if (rng.chance(0.16)) continue;
    const tall = rng.int(1, 4);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) {
      const high = Math.max(0, tall - rng.int(0, 2));
      for (let k = 0; k < high; k++) box(bx + (a - 1) * 12.9, -0.06 + k * 2.6, bz + b * 2.7, 12.2, 2.55, 2.44, rng.pick(CONTAINER_COLORS), { skin: 'container' });
    }
    for (const s of [-1, 1]) paint(bx, bz + 1.35 + s * 4.2, 41, 0.18, light, -0.045);
    if (row % 2 === 0 && col % 2 === 0) prop('lamp', bx + 24, bz + 1, Math.PI / 2, 2);
    if (row === 5) yield;
  }
  for (const side of [-1, 1]) for (let lz = 300; lz < 430; lz += 48) prop('lamp', -887 + side * 20.5, lz, side * Math.PI / 2, 2);
  for (let x = -1160; x < -700; x += 92) prop('lamp', x, 251, Math.PI, 2);
  yield;

  // The yellow frame of the container job.
  const { x: fx, z: fz, halfX, halfZ } = CARGO.bay;
  for (const s of [-1, 1]) {
    paint(fx, fz + s * halfZ, halfX * 2 + 0.3, 0.3, yellow, -0.04, { rise: 0 });
    paint(fx + s * halfX, fz, 0.3, halfZ * 2, yellow, -0.04, { rise: 0 });
    box(fx + s * 5.5, -0.1, fz - halfZ - 0.5, 10, 0.5, 0.5, 0x8f8c80, { top: yellow }); // stops what is pushed too fast
    for (let k = -2; k <= 2; k++) paint(fx + k * 3.6, fz + s * (halfZ - 1), 0.25, 1.4, yellow, -0.04, { rise: 0 });
  }

  // South side: halls, tanks, the canteen, the fuel dock and the light at the corner.
  const shed = (x, sz, w, d, color, roof = metal) => {
    box(x, -0.1, sz, w, 8, d, color, { skin: 'shed' });
    box(x, 7.9, sz, w + 1, 3, d + 1, roof, { topZ: 0.4, solid: false });
    for (const s of [-1, 1]) for (let a = -w / 2 + 8; a < w / 2 - 4; a += 14) {
      box(x + a, 0, sz + s * d / 2, 6, 5, 0.3, 0x59625f);
      box(x + a, 5.3, sz + s * (d / 2 + 0.5), 7, 0.2, 1.3, 0x3c4241, { solid: false });
    }
  };
  shed(-870, 690, 62, 30, 0x74786f);
  shed(-950, 690, 62, 30, 0x7b5a49, 0x4d4a46);
  shed(-1030, 705, 62, 34, 0x4f6a70);
  for (const [x, tz, r] of [[-1140, 660, 9], [-1140, 686, 9], [-1116, 674, 7]]) {
    drum(x, -0.1, tz, r, 11, r, 0xb9b5a6);
    drum(x, 10.9, tz, r + 0.1, 0.5, r, metal, false);
    for (let k = 0; k < 9; k++) box(x + r + 0.1, 0.8 + k * 1.15, tz, 0.3, 0.12, 0.9, metal, { solid: false });
  }
  for (const x of [-985, -908, -828]) prop('lamp', x, 660, Math.PI, 1.5);
  for (const [x, pz] of [[-985, 672], [-987, 674], [-984, 676], [-905, 712], [-907, 714], [-910, 711]]) prop(rng.chance(0.5) ? 'cableDrum' : 'barrel', x, pz, rng.range(0, 6));
  for (let i = 0; i < 9; i++) prop('pallet', -838 + rng.range(-5, 5), 668 + rng.range(-4, 4), rng.range(0, 6));
  // The canteen.
  const C = { x: -703, z: 662 };
  box(C.x, -0.1, C.z, 24, 4, 10, 0x8d4a38, { top: 0x4c4d4b });
  box(C.x, 1, C.z - 5.05, 20, 1.7, 0.2, 0x263237, { solid: false });
  box(C.x, 3.1, C.z - 6.2, 24.6, 0.24, 2.8, 0xd0c79c, { solid: false });
  box(C.x - 9, 0, C.z - 5.1, 1.5, 2.5, 0.25, 0xc9c2a8, { solid: false });
  for (let k = -2; k <= 2; k++) beacons.push({ x: C.x + 1 + k * 3.6, y: 1.9, z: C.z - 5.4, kind: 'window' });
  for (const k of [-1, 1]) prop('lamp', C.x + k * 6, C.z - 8.6, Math.PI);
  drum(C.x + 9, 3.9, C.z + 2, 0.5, 3.2, 0.4, metal, false);
  for (let k = 0; k < 4; k++) prop('cafeTable', C.x - 7 + k * 5, C.z - 11, k * 0.3);
  for (const k of [-1, 1]) prop('lamp', C.x + k * 15, C.z - 14, Math.PI);
  prop('aBoard', C.x - 10, C.z - 9, 0.3);
  prop('bin', C.x + 12.5, C.z - 6.4);
  walks.push([{ x: C.x - 22, z: C.z - 15 }, { x: C.x + 22, z: C.z - 15 }], [{ x: -1040, z: 667 }, { x: -820, z: 667 }], [{ x: -1100, z: 249.5 }, { x: -710, z: 249.5 }]);
  // Fuel for boats, and a jetty into the channel.
  const F = { x: -622, z: 728 };
  box(F.x - 5, -0.1, F.z + 9, 8, 3.4, 6, 0x5d7a7c, { top: 0x4c4d4b });
  drum(F.x + 2, -0.1, F.z + 10, 1.9, 4, 1.9, 0xb9b5a6);
  for (let k = 0; k < 42; k++) {
    box(-618 + k, -0.34, F.z, 0.96, 0.36, 4, k % 3 ? 0x74695c : 0x867a6a);
    if (k % 7 === 0) for (const s of [-1, 1]) drum(-618 + k, -11, F.z + s * 1.94, 0.2, 11.6, 0.2, 0x4a4139);
  }
  for (const s of [-1, 1]) box(-588, 0.02, F.z + s * 1.2, 0.8, 1.5, 0.6, 0xa8402e);
  prop('lamp', -600, F.z + 1.5, 0, 1, 0.02);
  prop('bench', -610, F.z - 1.4, 0, 1, 0.02);
  // The light on the south-west corner.
  const L = { x: -1196, z: 797 };
  drum(L.x, -3, L.z, 7.5, 3.6, 7, 0x8a877d);
  for (let k = 0; k < 6; k++) drum(L.x, 0.6 + k * 3.6, L.z, 3.1 - k * 0.24, 3.6, 2.86 - k * 0.24, k % 2 ? 0xc9c4b2 : 0x2e6269);
  drum(L.x, 22.2, L.z, 2.7, 0.4, 2.7, metal);
  drum(L.x, 22.6, L.z, 1.25, 2.3, 1.25, 0xe2dcb9);
  drum(L.x, 24.9, L.z, 1.7, 1.5, 0.2, 0x8d3f2f, false);
  for (let k = 0; k < 10; k++) box(L.x + 2.5 * exact.cos(k * 0.6283), 22.6, L.z + 2.5 * exact.sin(k * 0.6283), 0.09, 1, 0.09, metal, { solid: false });
  beacons.push({ x: L.x, y: 23.8, z: L.z, kind: 'light' });
  prop('bench', L.x + 9, L.z - 6, -0.8);
  yield;
  // Rough ground round the edge.
  for (let i = 0; i < 520; i++) {
    const x = rng.range(-1232, -598), pz = rng.range(206, 812);
    const off = offIsland(x, pz);
    if (off > -12 || off < -44 || (pz < 262 && x < -680 && x > -1130) || Math.abs(pz - B.z) < 24 && x > -660) continue;
    if (x > -680 && Math.abs(pz - F.z) < 22 || exact.hypot(x - L.x, pz - L.z) < 15) continue;
    if (Math.abs(x + 640) < 9 || Math.abs(x + 1190) < 9 || Math.abs(pz - 260) < 9 || Math.abs(pz - 780) < 9 || (x < -1100 || x > -730) && (pz < 350 || pz > 690) && off < -30) continue;
    if (rng.chance(0.62)) prop('scrub', x, pz, rng.range(0, 6.28), rng.range(0.8, 1.9), -0.12);
    else prop(rng.chance(0.3) ? 'rubble' : 'stones', x, pz, rng.range(0, 6.28), rng.range(0.7, 1.7), -0.12);
    if (i % 60 === 0) yield;
  }
  return { id: 'island', points, links, structures, props, markings, decals, walks, beacons, z };
}
