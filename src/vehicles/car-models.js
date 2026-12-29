import * as THREE from 'three';
import { GeoBuilder } from '../world/geo-builder.js';

/**
 * Body dimensions in metres. The origin is the middle of the lower hull; -z is forward.
 * cabin: front and back of the base (z0, z1) and of the roof (t0, t1), and its height.
 */
export const BODIES = {
  saloon: {
    width: 1.82, length: 4.6, hull: 0.62, clearance: 0.24,
    cabin: { z0: -0.85, z1: 1.5, t0: -0.2, t1: 0.95, height: 0.6, width: 1.62, topWidth: 1.3 },
    wheel: { radius: 0.34, width: 0.24, front: -1.42, back: 1.4, track: 0.8 },
    eye: [-0.36, 0.68, 0.12],
    colors: [0xb9b7b0, 0x7d868b, 0x3f4f5c, 0x6e2f2c, 0x34383c, 0x8a7c62, 0x55695e, 0xa39c8b, 0x5d5a6b, 0x9aa7ab],
  },
  coupe: {
    width: 1.88, length: 4.25, hull: 0.52, clearance: 0.17,
    cabin: { z0: -0.55, z1: 1.55, t0: 0.12, t1: 0.75, height: 0.5, width: 1.6, topWidth: 1.18 },
    wheel: { radius: 0.35, width: 0.3, front: -1.35, back: 1.28, track: 0.82 },
    eye: [-0.36, 0.56, 0.42],
    colors: [0x8f2f28, 0x2f3b4a, 0xb08a35, 0xa9adae, 0x2c2e30, 0x3f6067, 0x7c3b22, 0xc0bdb4],
  },
  offroader: {
    width: 2.02, length: 4.75, hull: 0.8, clearance: 0.42,
    cabin: { z0: -0.75, z1: 2.2, t0: -0.35, t1: 2.05, height: 0.72, width: 1.84, topWidth: 1.66 },
    wheel: { radius: 0.45, width: 0.32, front: -1.45, back: 1.45, track: 0.86 },
    eye: [-0.42, 0.86, 0.18],
    colors: [0xa8a59b, 0x7b6c55, 0x4d5742, 0x33383d, 0x5e3a32, 0x7f8a8c, 0x3d4d58, 0x8d7440],
  },
};

const DARK = 0x23282b;
const BLACK = 0x111315;
const SEAT = 0x4a4238;
const CHROME = 0x9da3a5;
const WHITE = 0xffffff;

export const SEAT_COLOR = SEAT;
const GLASS_GAP = 0.036; // metres kept between the interior and the glass

const mix = (a, b, t) => a + (b - a) * t;
const ease = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Outline of a body along its length: half width, top edge and lower edge at any z. */
function bodyShape(id) {
  const { width: W, length: L, hull: H, cabin: c, wheel } = BODIES[id];
  const belt = H / 2;
  const boxy = id === 'offroader';
  const sill = -belt + H * 0.2;
  const noseDrop = boxy ? 0.05 : 0.17;
  const hub = -belt - BODIES[id].clearance + wheel.radius + 0.02;
  const arch = wheel.radius + (boxy ? 0.09 : 0.045);
  return {
    W, L, H, c, wheel, belt, boxy, sill,
    front: -L / 2,
    back: L / 2,
    half(z) {
      const t = Math.abs(z) / (L / 2);
      return (W / 2) * (1 - (boxy ? 0.05 : 0.15) * ease(0.72, 1.02, t) * t);
    },
    top(z) {
      if (z < c.z0) return belt - noseDrop * (1 - ease(-L / 2 - 0.1, c.z0, z)) - (boxy ? 0 : 0.05 * ease(-L / 2 + 0.22, -L / 2, z));
      if (z > c.z1) return belt - (boxy ? 0.02 : 0.06) * ease(c.z1, L / 2, z);
      return belt;
    },
    /** Wings rise over the tyres where the bonnet is lower than the wheel. */
    wing(z) {
      let y = this.top(z) - 0.012;
      for (const at of [wheel.front, wheel.back]) {
        const r = arch + 0.06;
        const d = Math.abs(z - at);
        if (d < r) y = Math.max(y, hub + Math.sqrt(r * r - d * d));
      }
      return y;
    },
    bottom(z) {
      for (const at of [wheel.front, wheel.back]) {
        const d = Math.abs(z - at);
        if (d < arch) return Math.max(sill, hub + Math.sqrt(arch * arch - d * d));
      }
      return sill + 0.05 * ease(L / 2 - 0.45, L / 2, Math.abs(z));
    },
    stations(detailed) {
      const list = [-L / 2, -L / 2 + 0.12, -L / 2 + 0.4, c.z0, c.z1, L / 2 - 0.35, L / 2 - 0.1, L / 2];
      if (detailed) for (const at of [wheel.front, wheel.back]) for (let k = -6; k <= 6; k++) list.push(at + Math.sin((k / 6) * (Math.PI / 2)) * arch, at + (k / 6) * (arch + 0.1));
      return list.sort((a, b) => a - b).filter((z, i) => i === 0 || z - list[i - 1] > 0.012);
    },
  };
}

/** Sides, bonnet and boot as one skin. The cabin stretch is left open on top. */
function loftBody(builder, shape, detailed) {
  const { c, belt, front, back } = shape;
  const at = shape.stations(detailed);
  const ring = (z) => {
    const w = shape.half(z);
    const top = shape.top(z);
    const low = shape.bottom(z);
    const wing = shape.wing(z);
    const waist = Math.max(low + 0.01, mix(shape.sill, top, 0.5));
    return [
      [w * 0.965, low, z], [w, Math.max(low + 0.005, waist), z], [w * 0.985, Math.max(low + 0.01, wing - 0.09), z],
      [w * 0.93, wing, z], [w * 0.62, top + 0.02, z], [0, top + 0.03, z],
    ];
  };
  const mirror = (p) => [-p[0], p[1], p[2]];
  for (let i = 0; i + 1 < at.length; i++) {
    const a = ring(at[i]);
    const b = ring(at[i + 1]);
    const open = at[i] >= c.z0 - 0.01 && at[i + 1] <= c.z1 + 0.01;
    for (let k = 0; k + 1 < a.length; k++) {
      if (open && k >= 3) continue;
      builder.quad(b[k], a[k], a[k + 1], b[k + 1], WHITE);
      builder.quad(mirror(a[k]), mirror(b[k]), mirror(b[k + 1]), mirror(a[k + 1]), WHITE);
    }
    if (open) {
      // Window sill between the outer skin and the glass.
      const inner = (p) => [c.width / 2 - 0.05, belt, p[2]];
      builder.quad(b[3], a[3], inner(a[3]), inner(b[3]), WHITE);
      builder.quad(mirror(a[3]), mirror(b[3]), mirror(inner(b[3])), mirror(inner(a[3])), WHITE);
    }
  }
  for (const [z, flip] of [[front, false], [back, true]]) {
    const r = ring(z);
    for (let k = 0; k + 1 < r.length; k++) {
      const quad = [mirror(r[k]), r[k], r[k + 1], mirror(r[k + 1])];
      builder.quad(...(flip ? [quad[1], quad[0], quad[3], quad[2]] : quad), WHITE);
    }
  }
}

function addRoof(paint, shape, thin) {
  const { c, belt } = shape;
  const bw = c.width / 2;
  const tw = c.topWidth / 2;
  const top = belt + c.height;
  const pillar = (x0, z0, x1, z1, size, deep = size) => {
    const s = size / 2;
    const d = deep / 2;
    paint.hexa([
      [x0 - s, belt - 0.02, z0 - d], [x0 + s, belt - 0.02, z0 - d], [x0 + s, belt - 0.02, z0 + d], [x0 - s, belt - 0.02, z0 + d],
      [x1 - s, top, z1 - d], [x1 + s, top, z1 - d], [x1 + s, top, z1 + d], [x1 - s, top, z1 + d],
    ], WHITE);
  };
  const middle = [(c.z0 + c.z1) / 2 + 0.12, (c.t0 + c.t1) / 2 + 0.12];
  for (const side of [-1, 1]) {
    pillar(side * (bw - 0.04), c.z0 + 0.05, side * (tw - 0.04), c.t0 + 0.04, 0.055, 0.075);
    if (thin) pillar(side * (bw - 0.035), middle[0], side * (tw - 0.035), middle[1], 0.04, 0.09);
    pillar(side * (bw - 0.045), c.z1 - 0.08, side * (tw - 0.045), c.t1 - 0.06, 0.07, shape.boxy ? 0.12 : 0.2);
  }
  // Roof with rolled edges.
  const w = tw + 0.02;
  const z0 = c.t0 - 0.03;
  const z1 = c.t1 + 0.03;
  const rows = [[0, top - 0.035], [0.035, top + 0.012], [0.16, top + 0.04]];
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, ya] = rows[i];
    const [b, yb] = rows[i + 1];
    const lo = [[-w + a, ya, z0 + a], [w - a, ya, z0 + a], [w - a, ya, z1 - a], [-w + a, ya, z1 - a]];
    const hi = [[-w + b, yb, z0 + b], [w - b, yb, z0 + b], [w - b, yb, z1 - b], [-w + b, yb, z1 - b]];
    paint.hexa([...lo, ...hi], WHITE, { top: i ? WHITE : null, bottom: i === 0 });
  }
}

/**
 * Close-up car in four parts, plus `far`: the same outline as one cheap mesh.
 * @returns {{ paint: THREE.BufferGeometry, trim: THREE.BufferGeometry, glass: THREE.BufferGeometry, far: THREE.BufferGeometry }}
 */
export function buildCarGeometry(id) {
  const shape = bodyShape(id);
  const { W, L, c, wheel, belt, boxy, sill, front, back } = shape;
  const { eye, hull: H } = BODIES[id];
  const paint = new GeoBuilder();
  const trim = new GeoBuilder();
  const glass = new GeoBuilder();
  const top = belt + c.height;
  const bw = c.width / 2;
  const tw = c.topWidth / 2;
  loftBody(paint, shape, true);
  addRoof(paint, shape, true);

  // Dark underside and wheel wells, narrower than the skin so arches read as holes.
  trim.box(0, -belt, 0, W * 0.62, H * 0.5, L * 0.93, BLACK, { bottom: true });
  for (const [z0, z1] of [[front + 0.06, wheel.front - wheel.radius - 0.08], [wheel.front + wheel.radius + 0.08, wheel.back - wheel.radius - 0.08], [wheel.back + wheel.radius + 0.08, back - 0.06]]) {
    if (z1 > z0) trim.box(0, -belt + 0.02, (z0 + z1) / 2, W * 0.93, sill + belt + 0.02, z1 - z0, DARK, { bottom: true });
  }
  for (const z of [wheel.front, wheel.back]) {
    const r = wheel.radius * 1.025;
    const roof = Math.min(shape.top(z - r), shape.top(z + r)) - 0.03; // stay under a sloping bonnet
    trim.box(0, 0, z, W * 0.86, roof, r * 2, BLACK, { bottom: true });
  }

  const g = 0.02;
  glass.hexa([
    [-bw + g, belt, c.z0 + g], [bw - g, belt, c.z0 + g], [bw - g, belt, c.z1 - g], [-bw + g, belt, c.z1 - g],
    [-tw + g, top, c.t0 + g], [tw - g, top, c.t0 + g], [tw - g, top, c.t1 - g], [-tw + g, top, c.t1 - g],
  ], 0x2a3134, { top: null });

  addInterior(trim, shape, eye);

  // Bumpers, grille, lamps.
  const lamps = { front: null, back: null }; // middle of the right one, seen from the driver
  const wide = boxy ? 0.96 : 0.9;
  for (const [z, d] of [[front, -1], [back, 1]]) {
    const end = shape.half(z) * 2;
    trim.box(0, sill - 0.02, z + d * 0.02, end * wide, 0.17, 0.16, boxy ? 0x3a3f41 : DARK, { bottom: true, topX: end * wide * 0.98, topZ: 0.12 });
  }
  const nose = shape.top(front);
  const grille = boxy ? 0.24 : 0.15;
  const gy = nose - (boxy ? 0.34 : 0.24);
  trim.box(0, gy, front - 0.004, W * (id === 'coupe' ? 0.34 : 0.4), grille, 0.02, BLACK, { bottom: true });
  for (let i = 1; i < (boxy ? 6 : 5); i++) {
    if (boxy) trim.box(-W * 0.2 + (i * W * 0.4) / 6, gy, front - 0.012, 0.03, grille, 0.02, CHROME);
    else trim.box(0, gy + (i * grille) / 5, front - 0.012, W * 0.38, 0.01, 0.02, id === 'coupe' ? 0x3a3d3f : CHROME);
  }
  const lampW = id === 'coupe' ? 0.36 : boxy ? 0.24 : 0.3;
  const lampH = id === 'coupe' ? 0.1 : boxy ? 0.22 : 0.15;
  const lampY = nose - lampH - (boxy ? 0.09 : 0.075);
  const end = shape.half(front);
  const tail = shape.half(back);
  const tailY = shape.top(back);
  for (const side of [-1, 1]) {
    const x = side * (end - lampW / 2 - 0.05);
    trim.box(x, lampY - 0.012, front - 0.002, lampW + 0.03, lampH + 0.024, 0.03, 0x2a2e30, { bottom: true });
    trim.box(x, lampY, front - 0.012, lampW, lampH, 0.03, 0xd6dbdc, { bottom: true });
    for (const dx of boxy ? [0] : [-lampW * 0.22, lampW * 0.22]) trim.box(x + dx, lampY + lampH * 0.18, front - 0.02, lampH * 0.75, lampH * 0.64, 0.03, 0xfff4d2, { bottom: true });
    trim.box(side * (end - 0.025), lampY, front + 0.09, 0.03, lampH, 0.13, 0xc0752b, { bottom: true });
    const tw2 = id === 'coupe' ? 0.46 : boxy ? 0.16 : 0.34;
    const th = id === 'coupe' ? 0.09 : boxy ? 0.36 : 0.14;
    const tx = side * (tail - tw2 / 2 - 0.05);
    const ty = tailY - th - 0.08;
    trim.box(tx, ty, back + 0.004, tw2, th, 0.03, 0x9c2521, { bottom: true });
    if (boxy) {
      trim.box(tx, ty + th * 0.4, back + 0.01, tw2 * 0.9, th * 0.2, 0.03, 0xc0752b, { bottom: true });
      trim.box(tx, ty + th * 0.1, back + 0.01, tw2 * 0.9, th * 0.22, 0.03, 0xc9cccb, { bottom: true });
    } else {
      trim.box(tx - side * tw2 * 0.3, ty + th * 0.15, back + 0.01, tw2 * 0.26, th * 0.7, 0.03, 0xc9cccb, { bottom: true });
      trim.box(tx + side * tw2 * 0.25, ty + th * 0.2, back + 0.01, tw2 * 0.32, th * 0.6, 0.03, 0xd23a30, { bottom: true });
    }
    if (side > 0) Object.assign(lamps, { front: [x, lampY + lampH / 2, front], back: [tx, ty + th / 2, back] });
    // Mirror on a stalk, in body colour.
    trim.box(side * (bw + 0.05), belt + 0.05, c.z0 + 0.42, 0.14, 0.03, 0.04, DARK, { bottom: true });
    paint.box(side * (bw + 0.16), belt + 0.03, c.z0 + 0.4, 0.17, 0.12, 0.1, WHITE, { bottom: true, topX: 0.15, topZ: 0.06 });
    trim.box(side * (bw + 0.16), belt + 0.045, c.z0 + 0.452, 0.14, 0.09, 0.006, 0x8c979c);
    // Door seams, handles and a rubbing strip follow the skin.
    const middle = (c.z0 + c.z1) / 2 + 0.12;
    const doors = id === 'saloon' || boxy ? [c.z0 + 0.12, middle, Math.min(c.z1 - 0.25, wheel.back - 0.02)] : [c.z0 + 0.1, c.z1 - 0.55];
    for (const z of doors) {
      const y = shape.bottom(z) + 0.02;
      const w = shape.half(z);
      trim.box(side * (w - 0.006), y, z, 0.016, mix(sill, belt, 0.5) - y, 0.012, 0x0c0d0e, { shiftX: side * 0.004 });
      trim.box(side * (w - 0.004), mix(sill, belt, 0.5), z, 0.014, belt - 0.02 - mix(sill, belt, 0.5), 0.012, 0x0c0d0e, { shiftX: -side * 0.05 });
    }
    for (const z of doors.slice(1)) trim.box(side * (shape.half(z) - 0.012), belt - 0.15, z - 0.17, 0.04, 0.03, 0.17, boxy ? DARK : CHROME, { bottom: true });
    const run = wheel.back - wheel.front - wheel.radius * 2 - 0.2;
    trim.box(side * (shape.half(0) - 0.006), mix(sill, belt, 0.36), (wheel.front + wheel.back) / 2, 0.024, 0.035, run, DARK, { bottom: true });
    // Black line under the windows.
    trim.box(side * (bw - 0.012), belt - 0.004, (c.z0 + c.z1) / 2, 0.03, 0.02, c.z1 - c.z0 - 0.1, BLACK);
    if (boxy) trim.box(side * (W / 2 - 0.05), -belt + 0.02, 0, 0.2, 0.05, run, DARK, { bottom: true });
  }
  // Bonnet and boot shut lines, wipers, exhaust, aerial.
  const lineAt = (z, w) => trim.box(0, shape.top(z) + 0.012, z, w, 0.012, 0.012, 0x0c0d0e);
  lineAt(c.z0 - 0.07, W * 0.8);
  if (back - c.z1 > 0.35) lineAt(c.z1 + 0.1, W * 0.78);
  trim.box(W * 0.28, -belt - 0.01, back - 0.02, 0.07, 0.06, 0.14, 0x6b6f70, { bottom: true });
  trim.box(-tw * 0.8, top + 0.02, c.t1 - 0.12, 0.012, 0.42, 0.012, BLACK, { shiftZ: 0.16 });
  if (id === 'coupe') {
    paint.box(0, belt + 0.15, back - 0.2, W * 0.84, 0.035, 0.26, WHITE, { bottom: true, topZ: 0.22 });
    for (const side of [-1, 1]) {
      paint.box(side * W * 0.32, belt - 0.04, back - 0.2, 0.05, 0.2, 0.14, WHITE);
      trim.box(side * 0.28, belt - 0.01, -1.35, 0.2, 0.05, 0.34, BLACK, { topZ: 0.2 }); // bonnet vents
    }
  }
  if (boxy) {
    const spare = new GeoBuilder();
    spare.prism(0, -0.12, 0, 0.38, 0.38, 0.22, 16, 0x1a1c1e);
    spare.prism(0, 0.1, 0, 0.24, 0.22, 0.03, 12, 0x6b6f70);
    spare.transform(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.12, back + 0.14));
    trim.merge(spare);
    for (const side of [-1, 1]) {
      trim.box(side * tw * 0.82, top + 0.04, (c.t0 + c.t1) / 2, 0.04, 0.09, (c.t1 - c.t0) * 0.86, DARK);
    }
    for (let i = 0; i < 4; i++) trim.box(0, top + 0.09, mix(c.t0 + 0.25, c.t1 - 0.25, i / 3), tw * 1.66, 0.03, 0.05, DARK, { bottom: true });
  }
  return { paint: paint.smooth(35).build(), trim: trim.build(), glass: glass.build(), far: buildFar(shape), lamps, wipers: wiperSpots(shape) };
}

/** Where the wipers turn, and the way up the windscreen. */
function wiperSpots({ c, belt }) {
  const tilt = Math.atan2(c.height, c.t0 - c.z0);
  return { pivots: [-0.65, -0.11], y: belt + 0.03, z: c.z0 + 0.02, up: [0, Math.sin(tilt), Math.cos(tilt)], out: [0, Math.cos(tilt), -Math.sin(tilt)] };
}

/** One wiper blade, from where it turns along +x. */
export function buildWiperGeometry() {
  const g = new GeoBuilder();
  g.box(0.23, 0, 0, 0.46, 0.014, 0.014, BLACK, { bottom: true });
  return g.build();
}

/** Room inside the sloping glass at a height: back, front and half width, less a safe gap. */
function cabinRoom({ c, belt }, y) {
  const f = Math.max(0, (y - belt) / c.height);
  const inset = (from, to) => 0.02 + GLASS_GAP * Math.hypot(1, (from - to) / c.height);
  return {
    back: mix(c.z1, c.t1, f) - inset(c.z1, c.t1),
    front: mix(c.z0, c.t0, f) + inset(c.t0, c.z0),
    half: mix(c.width, c.topWidth, f) / 2 - inset(c.width / 2, c.topWidth / 2),
  };
}

/** Seats, dash, wheel and door cards. The driver's eye line must stay clear. */
function addInterior(target, shape, eye) {
  const { c, belt, W, boxy } = shape;
  const trim = new GeoBuilder();
  const floor = -belt + 0.12;
  const middle = (c.z0 + c.z1) / 2;
  const long = c.z1 - c.z0;
  trim.box(0, floor - 0.02, middle, W * 0.8, 0.02, long, 0x1d1f20);
  for (const side of [-1, 1]) trim.box(side * (c.width / 2 - 0.06), floor, middle, 0.03, belt - floor - 0.01, long, 0x3a3630);
  trim.box(0, floor, c.z0 + 0.02, W * 0.84, belt - floor, 0.05, DARK);
  trim.box(0, floor, c.z1 - 0.02, W * 0.84, belt - floor, 0.05, DARK);
  const dash = eye[2] - 0.72;
  trim.box(0, belt - 0.1, dash, c.width - 0.16, 0.22, 0.34, DARK, { topZ: 0.2, bottom: true });
  trim.box(eye[0], belt + 0.12, dash + 0.04, 0.34, 0.05, 0.14, BLACK, { topZ: 0.06 });
  trim.box(0.02, belt - 0.02, dash + 0.17, 0.24, 0.1, 0.02, 0x3f4547);
  /** rise: how far the backrest stands above the window line. It leans back as far as the glass allows. */
  const seat = (x, z, w, rise, headrests) => {
    trim.box(x, floor, z - 0.12, w, 0.26, 0.5, SEAT, { topZ: 0.44 });
    const base = floor + 0.2;
    const lean = Math.min(0.14, cabinRoom(shape, belt + rise).back - (z + 0.185));
    trim.box(x, base, z + 0.12, w, belt + rise - base, 0.13, SEAT, { shiftZ: lean, topX: w * 0.86 });
    const headTop = belt + rise + 0.15;
    const headZ = Math.min(z + 0.12 + lean, cabinRoom(shape, headTop).back - 0.04);
    for (const dx of headrests) trim.box(x + dx, belt + rise + 0.02, headZ, 0.24, 0.13, 0.08, SEAT, { bottom: true });
  };
  const frontRise = Math.min(0.3, c.height * 0.45);
  for (const x of [eye[0], -eye[0]]) seat(x, eye[2] + 0.26, 0.48, frontRise, [0]);
  if (c.z1 - eye[2] > 1.05) {
    const rise = boxy ? 0.3 : c.height * 0.16;
    const z = Math.min(c.z1 - 0.42, cabinRoom(shape, belt + rise).back - 0.3);
    seat(0, z, c.width - 0.35, rise, boxy ? [-0.42, 0.42] : []);
    // Parcel shelf under the sloping rear window.
    if (!boxy) trim.box(0, belt - 0.05, (z + 0.2 + c.z1) / 2, c.width - 0.14, 0.03, c.z1 - z - 0.24, 0x1d1f20);
  }
  trim.box(0, floor, eye[2], 0.18, 0.24, 0.9, 0x2b2e30);

  // Steering wheel, tilted toward the driver.
  const wheel = new GeoBuilder();
  const RIM = 0x15181a;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const b = ((i + 1) / 14) * Math.PI * 2;
    const p = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r];
    wheel.hexa([p(b, 0.17, 0), p(a, 0.17, 0), p(a, 0.195, 0), p(b, 0.195, 0), p(b, 0.17, 0.024), p(a, 0.17, 0.024), p(a, 0.195, 0.024), p(b, 0.195, 0.024)], RIM, { bottom: true });
  }
  wheel.box(0, 0, 0, 0.34, 0.015, 0.04, RIM, { bottom: true });
  wheel.box(0, -0.01, 0.02, 0.12, 0.04, 0.1, 0x202426, { bottom: true });
  wheel.transform(new THREE.Matrix4().makeRotationX(WHEEL.tilt).setPosition(eye[0], belt + WHEEL.up, eye[2] - WHEEL.ahead));
  trim.merge(wheel);
  // The dash follows the windscreen: nothing may reach the glass.
  const p = trim.position.data;
  for (let i = 0; i < trim.position.length; i += 3) {
    if (p[i + 1] < belt) continue;
    const room = cabinRoom(shape, p[i + 1]);
    p[i] = Math.max(-room.half, Math.min(room.half, p[i]));
    p[i + 2] = Math.max(room.front, Math.min(room.back, p[i + 2]));
  }
  target.merge(trim);
}

/** One mesh, one draw: body, dark glass, lamps and wheel discs. */
function buildFar(shape) {
  const { belt, c, front, back, W, wheel, sill, boxy } = shape;
  const g = new GeoBuilder();
  loftBody(g, shape, false);
  addRoof(g, shape, false);
  g.smooth(35);
  const bw = c.width / 2 - 0.03;
  const tw = c.topWidth / 2 - 0.03;
  const top = belt + c.height;
  const GLASS = 0x3b4347;
  g.hexa([[-bw, belt - 0.02, c.z0], [bw, belt - 0.02, c.z0], [bw, belt - 0.02, c.z1], [-bw, belt - 0.02, c.z1], [-tw, top, c.t0], [tw, top, c.t0], [tw, top, c.t1], [-tw, top, c.t1]], GLASS, { top: null });
  g.box(0, -belt, 0, W * 0.9, sill + belt + 0.03, shape.L * 0.95, DARK, { bottom: true });
  for (const [z, hex] of [[front, 0xe8e3d0], [back, 0xb03028]]) {
    const w = shape.half(z);
    for (const side of [-1, 1]) g.box(side * (w - 0.22), shape.top(z) - (boxy ? 0.32 : 0.22), z, 0.3, 0.13, 0.05, hex, { bottom: true });
  }
  const hub = -belt - (boxy ? 0.42 : c.height > 0.55 ? 0.24 : 0.17) + wheel.radius;
  for (const z of [wheel.front, wheel.back]) {
    for (const side of [-1, 1]) {
      const disc = new GeoBuilder();
      disc.prism(0, -0.13, 0, wheel.radius, wheel.radius, 0.26, 10, 0x191b1d);
      disc.prism(0, 0.13, 0, wheel.radius * 0.6, wheel.radius * 0.55, 0.02, 8, 0x7f8587);
      disc.transform(new THREE.Matrix4().makeRotationZ(-side * Math.PI / 2).setPosition(side * (W / 2 - 0.12), hub, z));
      g.merge(disc);
    }
  }
  return g.build();
}

/** Unit wheel: radius 1, width 1, axle along x. Tyre with shoulders, recessed rim, five spokes. */
export function buildWheelGeometry() {
  const g = new GeoBuilder();
  const SIDES = 20;
  const profile = [[-0.5, 0.6, 0x141617], [-0.5, 0.9, 0x1a1c1e], [-0.36, 1, 0x1a1c1e], [0.36, 1, 0x131516], [0.5, 0.92, 0x1a1c1e], [0.5, 0.7, 0x1a1c1e], [0.47, 0.64, 0x8f9597], [0.12, 0.56, 0x33373a]];
  const point = ([y, r], k) => [Math.cos((k / SIDES) * Math.PI * 2) * r, y, Math.sin((k / SIDES) * Math.PI * 2) * r];
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let k = 0; k < SIDES; k++) g.quad(point(profile[i], k + 1), point(profile[i], k), point(profile[i + 1], k), point(profile[i + 1], k + 1), profile[i + 1][2]);
  }
  g.smooth(32);
  g.prism(0, 0.1, 0, 0.58, 0.58, 0.02, SIDES, 0x232628, {});
  g.prism(0, 0.2, 0, 0.16, 0.13, 0.24, 8, 0x9aa0a2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new GeoBuilder();
    spoke.box(0.36, 0.2, 0, 0.52, 0.2, 0.17, 0xa4aaac, { topZ: 0.11 });
    spoke.transform(new THREE.Matrix4().makeRotationY(a));
    g.merge(spoke);
  }
  return g.transform(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)).build();
}

/** Where number plates sit: height, and how far the ends are from the middle. */
export function plateSpot(id) {
  const shape = bodyShape(id);
  return { y: shape.sill + 0.12, reach: shape.L / 2 + 0.105 };
}

/** The door that swings when someone gets in. Hinge at the origin, panel toward +z, outside +x. */
export function buildDoorGeometry() {
  const g = new GeoBuilder();
  const { L } = DOOR;
  const h = 0.5;
  g.box(-0.03, -h * 0.55, L / 2, 0.055, h, L, WHITE, { bottom: true });
  g.box(-0.05, h * 0.45, L * 0.5, 0.03, 0.03, L, WHITE);
  g.box(-0.066, -h * 0.5, L / 2, 0.02, h * 0.9, L * 0.92, 0x3a3630, { bottom: true });
  g.box(DOOR.handle[0], DOOR.handle[1], DOOR.handle[2], 0.03, 0.03, 0.16, CHROME, { bottom: true });
  g.box(DOOR.pull[0], DOOR.pull[1], DOOR.pull[2], 0.05, 0.04, 0.24, 0x1d1f20, { bottom: true });
  g.box(-0.08, -0.02, L * 0.45, 0.05, 0.05, L * 0.5, 0x2b2e30, { bottom: true }); // armrest
  return g.build();
}
/** L: length. swing: radians when open. handle and pull: outside and inside, from the hinge. */
export const DOOR = { L: 1.02, swing: 1.15, hinge: 0.14, handle: [0.006, 0.09, 0.85], pull: [-0.095, 0.05, 0.72] };

/**
 * A point of an open front door in the car's frame.
 * @param {THREE.Vector3} out @param {number} side -1 left, 1 right @param {number} open 0..1 @param {'handle' | 'pull'} what
 */
export function doorPoint(out, id, side, open, what) {
  const { width, cabin, hull } = BODIES[id];
  const [x, y, z] = DOOR[what];
  const angle = open * DOOR.swing;
  const across = x * Math.cos(angle) + z * Math.sin(angle);
  return out.set(side * (width / 2 + 0.012 + across), hull * 0.08 + y + 0.015, cabin.z0 + DOOR.hinge - x * Math.sin(angle) + z * Math.cos(angle));
}

const WHEEL = { tilt: 1.12, radius: 0.183, up: 0.06, ahead: 0.44 };
/** A point on the rim of the steering wheel in the car's frame. @param {number} angle 0 on the right, below for positive */
export function wheelPoint(out, id, angle) {
  const { eye } = BODIES[id];
  const down = Math.sin(angle) * WHEEL.radius;
  return out.set(eye[0] + Math.cos(angle) * WHEEL.radius, bodyShape(id).belt + WHEEL.up - down * Math.sin(WHEEL.tilt), eye[2] - WHEEL.ahead + down * Math.cos(WHEEL.tilt));
}

/** Height of the ankles of whoever sits in front, in the car's frame. */
export const cabinFloor = (id) => -bodyShape(id).belt + 0.12 + 0.085;
