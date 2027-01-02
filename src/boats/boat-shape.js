import { GeoBuilder } from '../world/geo-builder.js';

/** Cuts through the hull from stern to bow: z, half width at the rim, at the chine, height of rim, chine and keel. */
const CUTS = [
  [2.7, 0.98, 0.86, 0.36, -0.2, -0.38],
  [1.4, 1.05, 0.9, 0.38, -0.2, -0.43],
  [-0.2, 1.05, 0.86, 0.43, -0.17, -0.45],
  [-1.5, 0.88, 0.62, 0.52, -0.08, -0.42],
  [-2.35, 0.52, 0.28, 0.62, 0.08, -0.25],
  [-2.85, 0.07, 0.03, 0.7, 0.3, 0.1],
];
const FLOOR = -0.12; // of the cockpit
const WELL = { from: 2.3, to: -0.75, half: 0.78 }; // the open part
const DECK = 0xb9b2a0;
const TRIM = 0x2b2e30;
const METAL = 0x9aa0a2;

/** Sides, bottom and deck. @param {boolean} open with a cockpit @returns {(z: number) => number} height of the rim */
function hull(g, paint, low, open) {
  const side = (s, a, b) => {
    const [za, ra, ca, ta, ha, ka] = a;
    const [zb, rb, cb, tb, hb, kb] = b;
    const band = (pa, pb, qb, qa, hex) => (s > 0 ? g.quad(pa, pb, qb, qa, hex) : g.quad(pb, pa, qa, qb, hex));
    const lerp = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
    const [rimA, rimB, chA, chB] = [[s * ra, ta, za], [s * rb, tb, zb], [s * ca, ha, za], [s * cb, hb, zb]];
    const [lineA, lineB] = [lerp(rimA, chA, 0.22), lerp(rimB, chB, 0.22)];
    band(lineA, lineB, rimB, rimA, DECK);
    band(chA, chB, lineB, lineA, paint);
    band([0, ka, za], [0, kb, zb], chB, chA, low);
  };
  for (let i = 1; i < CUTS.length; i++) for (const s of [-1, 1]) side(s, CUTS[i - 1], CUTS[i]);
  // Stern.
  const [z, r, c, t, h, k] = CUTS[0];
  g.quad([-c, h, z], [c, h, z], [r, t, z], [-r, t, z], paint);
  const end = [-c, h, z];
  g.quad([0, k, z], [c, h, z], end, end, low);

  // Deck: forward of the well, beside it and behind it.
  const half = (at) => {
    for (let i = 1; i < CUTS.length; i++) {
      const [a, b] = [CUTS[i - 1], CUTS[i]];
      if (at <= a[0] && at >= b[0]) {
        const u = (a[0] - at) / (a[0] - b[0]);
        return [a[1] + (b[1] - a[1]) * u, a[3] + (b[3] - a[3]) * u];
      }
    }
    return [CUTS[0][1], CUTS[0][3]];
  };
  const across = (z0, z1, in0, in1) => { // z0 is further back
    const [[w0, y0], [w1, y1]] = [half(z0), half(z1)];
    for (const s of [-1, 1]) {
      const q = [[s * in0, y0, z0], [s * w0, y0, z0], [s * w1, y1, z1], [s * in1, y1, z1]];
      if (s > 0) g.quad(...q, DECK);
      else g.quad(q[1], q[0], q[3], q[2], DECK);
    }
  };
  for (const [a, b] of [[2.7, WELL.from]]) across(a, b, 0, 0);
  for (const [a, b] of [[WELL.from, 1.4], [1.4, -0.2], [-0.2, WELL.to]]) across(a, b, open ? WELL.half : 0, open ? WELL.half : 0);
  for (const [a, b] of [[WELL.to, -1.5], [-1.5, -2.35], [-2.35, -2.85]]) across(a, b, 0, 0);
  const rim = (at) => half(at)[1];
  if (!open) return rim;
  // Inside of the well.
  const w = WELL.half;
  g.quad([-w, FLOOR, WELL.from], [w, FLOOR, WELL.from], [w, FLOOR, WELL.to], [-w, FLOOR, WELL.to], 0x6d665a);
  g.quad([w, FLOOR, WELL.to], [w, FLOOR, WELL.from], [w, rim(WELL.from), WELL.from], [w, rim(WELL.to), WELL.to], DECK);
  g.quad([-w, FLOOR, WELL.from], [-w, FLOOR, WELL.to], [-w, rim(WELL.to), WELL.to], [-w, rim(WELL.from), WELL.from], DECK);
  g.quad([w, FLOOR, WELL.from], [-w, FLOOR, WELL.from], [-w, rim(WELL.from), WELL.from], [w, rim(WELL.from), WELL.from], DECK);
  g.quad([-w, FLOOR, WELL.to], [w, FLOOR, WELL.to], [w, rim(WELL.to), WELL.to], [-w, rim(WELL.to), WELL.to], TRIM);
  return rim;
}

/** A small open motorboat for two: a deck forward, a low windscreen, two seats and an outboard. Middle of the hull at 0, bow to -z. @param {number} paint of the sides @param {number} low of the bottom */
export function buildBoat(paint, low) {
  const g = new GeoBuilder();
  const rim = hull(g, paint, low, true);
  // Two seats, a bench at the back, the console with its wheel.
  for (const x of [-0.42, 0.42]) {
    g.box(x, FLOOR, 0.35, 0.16, 0.22, 0.16, METAL);
    g.box(x, FLOOR + 0.2, 0.35, 0.48, 0.12, 0.46, 0x7a4638, { top: 0x8a5142 });
    g.box(x, FLOOR + 0.3, 0.6, 0.48, 0.46, 0.09, 0x7a4638, { topZ: 0.06, shiftZ: 0.06 });
  }
  g.box(0, FLOOR, 1.95, 1.5, 0.34, 0.5, DECK, { top: 0x8a5142 });
  g.box(0.42, FLOOR, -0.55, 0.6, 0.62, 0.34, TRIM, { topZ: 0.22, shiftZ: -0.05 });
  // Rails along the bow.
  for (const s of [-1, 1]) {
    for (const [x, at] of [[0.72, -1.3], [0.42, -2.2]]) g.box(s * x, rim(at), at, 0.03, 0.24, 0.03, METAL);
    const [a, b] = [[s * 0.72, rim(-1.3) + 0.24, -1.3], [s * 0.42, rim(-2.2) + 0.24, -2.2]];
    const o = 0.018;
    g.hexa([[a[0] - o, a[1] - o, a[2]], [a[0] + o, a[1] - o, a[2]], [b[0] + o, b[1] - o, b[2]], [b[0] - o, b[1] - o, b[2]],
      [a[0] - o, a[1] + o, a[2]], [a[0] + o, a[1] + o, a[2]], [b[0] + o, b[1] + o, b[2]], [b[0] - o, b[1] + o, b[2]]].map((p) => p), METAL, { bottom: true });
  }
  for (const s of [-1, 1]) g.box(s * 0.8, rim(2.5), 2.5, 0.06, 0.1, 0.2, METAL); // cleats
  return g;
}

/** The outboard, turning about its own post: 0 is where it hangs on the stern. */
export function buildOutboard() {
  const g = new GeoBuilder();
  g.box(0, -0.05, 0.12, 0.3, 0.14, 0.2, TRIM);
  g.box(0, 0.05, 0.22, 0.34, 0.42, 0.5, 0x3a4044, { topX: 0.28, topZ: 0.4, top: 0x4a5155 });
  g.box(0, 0.2, 0.22, 0.36, 0.05, 0.52, 0xa8863a);
  g.box(0, -0.75, 0.2, 0.12, 0.78, 0.2, TRIM);
  g.box(0, -0.8, 0.22, 0.1, 0.1, 0.42, TRIM);
  return g;
}

/** A working boat with a closed deck and a small wheelhouse, for those who are always on the water. */
export function buildLaunch(paint, low) {
  const g = new GeoBuilder();
  hull(g, paint, low, false);
  const y = 0.34;
  g.box(0, y, 0.15, 1.15, 0.95, 1.5, 0xc4bda9, { topX: 1.05, topZ: 1.35, top: 0x5a5d5c });
  g.box(0, y + 0.46, 0.15, 1.17, 0.34, 1.3, 0x2c3538, { topX: 1.1, topZ: 1.25 });
  g.box(0, y + 0.95, 0.1, 1.3, 0.06, 1.75, 0x74523f, { top: 0x80604c });
  g.box(0.35, y + 1, 0.5, 0.05, 1.1, 0.05, METAL);
  g.box(-0.3, y, 1.75, 0.6, 0.36, 0.5, 0x6b5a42);
  g.prism(0.45, y, 1.8, 0.24, 0.24, 0.5, 8, 0x4f6069, { top: 0x3c4a50 });
  for (const s of [-1, 1]) for (const z of [-0.9, 0.5, 1.7]) g.prism(s * 1.08, -0.12, z, 0.13, 0.13, 0.42, 6, 0x26282a);
  return g;
}
