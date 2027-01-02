
/**
 * How each body is rounded. front, back: how deep the rounding of that end goes in metres, and how square it is (2 is an
 * ellipse). nose, tail: how far the bonnet and the boot drop. crown: how far bonnet and roof bulge. lamp: height of the front lamps.
 * lift: how far the bonnet rises between wheels that stand higher than it.
 * pillar: width of the rear one at its foot and its head. posts: black posts between the side windows, as a share of the cabin.
 */
export const STYLES = {
  saloon: {
    front: [0.62, 2.7], back: [0.5, 3], nose: 0.14, tail: 0.015, crown: 0.035, roof: 0.05, lamp: 0.135, flare: 0.016, pillar: [0.36, 0.24], posts: [0.49], doors: 2, sill: -0.045, fender: 0.075,
  },
  coupe: {
    front: [0.5, 3.1], back: [0.42, 3.4], nose: 0.115, tail: 0, crown: 0.03, roof: 0.04, lamp: 0.075, flare: 0.024, pillar: [0.5, 0.34], posts: [], doors: 1, sill: -0.03, fender: 0.045, lift: 0.075,
  },
  offroader: {
    front: [0.3, 3.6], back: [0.24, 4], nose: 0.05, tail: 0.01, crown: 0.03, roof: 0.04, lamp: 0.24, flare: 0.035, pillar: [0.5, 0.62], posts: [0.42], doors: 2, sill: 0.02, fender: 0.09,
  },
  towtruck: {
    front: [0.32, 3.6], back: [0.14, 6], nose: 0.07, tail: 0, crown: 0.035, roof: 0.035, lamp: 0.2, flare: 0.03, pillar: [0.2, 0.16], posts: [], doors: 1, sill: 0.06, fender: 0.07,
  },
};

STYLES.rear = {
  front: [0.72, 2.5], back: [0.7, 2.6], nose: 0.13, tail: 0.06, crown: 0.055, roof: 0.075, lamp: 0.12, flare: 0.024, pillar: [0.46, 0.3], posts: [], doors: 1, sill: -0.03, fender: 0.05,
};
STYLES.estate = {
  front: [0.46, 3.1], back: [0.34, 3.4], nose: 0.07, tail: 0.02, crown: 0.045, roof: 0.05, lamp: 0.27, flare: 0.024, pillar: [0.95, 0.72], posts: [0.42], doors: 2, sill: -0.01, fender: 0.07,
};
STYLES.wedge = {
  front: [0.56, 2.7], back: [0.3, 3.8], nose: 0.19, tail: 0, crown: 0.02, roof: 0.03, lamp: 0.09, flare: 0.03, pillar: [0.72, 0.4], posts: [], doors: 1, sill: -0.02, fender: 0.06, lift: 0.085,
};
STYLES.roadster = {
  ...STYLES.coupe, front: [0.77, 2.25], back: [0.58, 2.35], nose: 0.125, tail: 0.055, crown: 0.06, flare: 0.04,
};
STYLES.buggy = {
  front: [0.62, 2.6], back: [0.46, 2.9], nose: 0.05, tail: 0.02, crown: 0.03, roof: 0.03, lamp: 0.04, flare: 0.03, pillar: [0.2, 0.16], posts: [], doors: 1, sill: -0.03, fender: 0.05, lift: 0.07,
};
STYLES.patrol = STYLES.saloon;
STYLES.sweeper = STYLES.towtruck;
STYLES.hauler = { ...STYLES.towtruck, front: [0.16, 5.5], back: [0.16, 5.5], nose: 0.01, crown: 0.012, roof: 0.03, pillar: [0.14, 0.12] };
STYLES.firetruck = { ...STYLES.towtruck, front: [0.2, 5], nose: 0.01, crown: 0.012, roof: 0.05, posts: [0.6], pillar: [0.16, 0.13] };
STYLES.icecream = { ...STYLES.towtruck, front: [0.62, 2.5], nose: 0.1, crown: 0.05, roof: 0.07, flare: 0.036 };

/** Share of a wheel's size in the physics that is drawn. The drawn wheel stands lower by the rest, so it touches the road. */
export const DRAWN_WHEEL = 0.93;

const FOOT = 0.006; // metres: how wide the step is from the foot of an arch down to the sill
export const ARCH_STEPS = 20; // corners of a wheel arch close up
const WHITE = 0xffffff;
const LINING = 0x3a3630;
const mix = (a, b, t) => a + (b - a) * t;
const ease = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Value of a curve given as rising [at, value] pairs. */
const along = (keys, at) => {
  if (at <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (at <= keys[i][0]) return mix(keys[i - 1][1], keys[i][1], (at - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0] || 1));
  }
  return keys[keys.length - 1][1];
};

/** The same face on the right side and mirrored on the left. Corners as for GeoBuilder.quad, for the right side. */
export function both(builder, a, b, c, d, hex) {
  const m = (p) => [-p[0], p[1], p[2]];
  builder.quad(a, b, c, d, hex);
  builder.quad(m(b), m(a), m(d), m(c), hex);
}

/**
 * The outer skin of a car as a surface that can be asked for any of its points: an outline seen from above,
 * and for every height how far the panel lies inside it. Sizes come from BODIES, which the colliders share.
 * @param {object} body one of BODIES @param {object} style one of STYLES @param {number} detail 2 near, 1 far, 0 at the horizon
 */
export function createSkin(body, style, detail = 2) {
  const { width: W, length: L, hull: H, cabin: c, wheel, clearance } = body;
  const belt = H / 2;
  const sill = -belt + style.sill;
  const tyre = wheel.radius * DRAWN_WHEEL;
  const hub = -belt - clearance + tyre + 0.02;
  const arch = tyre + (style.flare > 0.025 ? 0.055 : 0.03);
  const middle = (z) => { // height of bonnet and boot in the middle of the car, without the bulge
    if (z < c.z0) return belt - style.nose * (1 - ease(-L / 2 - 0.25, c.z0 + 0.1, z)) + (style.lift ?? 0) * (1 - ease(0.05, Math.abs(c.z0 - wheel.front) + 0.02, Math.abs(z - wheel.front)));
    if (z > c.z1) return belt - style.tail * ease(c.z1, L / 2, z);
    return belt;
  };
  const wheelAt = (z) => Math.min(Math.abs(z - wheel.front), Math.abs(z - wheel.back));
  const shoulder = (z) => {
    const over = hub + arch + style.fender; // wings rise over the wheels where the bonnet is low
    return Math.max(middle(z) - 0.012, mix(middle(z) - 0.012, over, 1 - ease(0, arch * 1.9, wheelAt(z))));
  };
  const low = (z) => {
    const d = wheelAt(z);
    return d < arch + FOOT / 2 ? Math.max(sill, hub + Math.sqrt(Math.max(0, arch * arch - d * d))) : sill; // below the hub an arch runs straight down
  };

  // Right half of the outline, from the middle of the nose to the middle of the tail.
  const outline = [];
  const [frontDeep, frontSquare] = style.front;
  const [backDeep, backSquare] = style.back;
  const half = (z) => (W / 2) * (1 - 0.018 * (z / (L / 2)) ** 2);
  const steps = [3, 5, 10][detail];
  const curl = (k, deep, square) => {
    const turn = (k / steps) * (Math.PI / 2);
    return [Math.sin(turn) ** (2 / square), deep * (1 - Math.max(0, Math.cos(turn)) ** (2 / square))];
  };
  const [sideFrom, sideTo] = [-L / 2 + frontDeep, L / 2 - backDeep];
  const cuts = [c.z0, c.z1, sideFrom, sideTo];
  const fine = [2, 3, ARCH_STEPS / 2][detail];
  for (const at of [wheel.front, wheel.back]) for (let k = -fine; k <= fine; k++) cuts.push(at + Math.sin((k / fine) * (Math.PI / 2)) * arch);
  if (detail === 2) for (const at of [wheel.front, wheel.back]) cuts.push(at - arch - FOOT, at + arch + FOOT);
  if (detail === 2) for (let z = c.z0; z < c.z1; z += 0.4) cuts.push(z);
  if (detail > 0) for (const at of [wheel.front, wheel.back]) cuts.push(at - arch * 1.45, at + arch * 1.45);
  const ends = { front: [], back: [] };
  for (let k = 0; k <= steps; k++) {
    const [, deep] = curl(k, frontDeep, frontSquare);
    ends.front.push(-L / 2 + deep);
    const [, deepBack] = curl(k, backDeep, backSquare);
    ends.back.push(L / 2 - deepBack);
  }
  /** Half width at any z, round the ends too. */
  const reach = (z) => {
    let share = 1;
    if (z < sideFrom) share = Math.max(0, 1 - (1 - (z + L / 2) / frontDeep) ** frontSquare) ** (1 / frontSquare);
    if (z > sideTo) share = Math.max(0, 1 - (1 - (L / 2 - z) / backDeep) ** backSquare) ** (1 / backSquare);
    return share * half(z);
  };
  const at = [...new Set([...ends.front, ...cuts.filter((z) => Math.abs(z) < L / 2), ...ends.back].map((z) => +z.toFixed(4)))].sort((a, b) => a - b).filter((z, i, all) => i === 0 || z - all[i - 1] > 0.004 || z === +c.z0.toFixed(4) || z === +c.z1.toFixed(4));
  for (const z of at) outline.push({ x: reach(z), z });
  outline[0].x = outline[outline.length - 1].x = 0;
  const normalAt = (x, z) => {
    // From the equation of the rounding, so that it is the same at every detail.
    let [nx, nz] = [1, 0];
    const u = Math.min(1, x / half(z));
    if (z < sideFrom) [nx, nz] = [u ** (frontSquare - 1) / (W / 2), -(((sideFrom - z) / frontDeep) ** (frontSquare - 1)) / frontDeep];
    if (z > sideTo) [nx, nz] = [u ** (backSquare - 1) / (W / 2), ((z - sideTo) / backDeep) ** (backSquare - 1) / backDeep];
    const length = Math.hypot(nx, nz) || 1;
    return [nx / length, nz / length];
  };
  for (const p of outline) [p.nx, p.nz] = normalAt(p.x, p.z);

  /** Heights and insets of the panel from the sill to the shoulder: a side, and an end with its bumper. */
  const profile = (p) => {
    const s = shoulder(p.z);
    const end = ease(0.3, 0.8, Math.abs(p.nz));
    const crease = mix(sill, s, 0.66);
    const bumper = shoulder(p.nz < 0 ? -L / 2 : L / 2) - (p.nz < 0 ? style.lamp + 0.075 : style.lamp + 0.12);
    const side = [[sill, 0.055], [sill + 0.05, 0.016], [sill + 0.14, 0], [crease - 0.035, 0.014], [crease, 0.003], [s - 0.075, 0.02], [s - 0.024, 0.045], [s, 0.095]];
    const face = [[sill, 0.075], [sill + 0.05, 0.022], [sill + 0.13, 0], [bumper - 0.025, 0.004], [bumper, 0.032], [s - 0.065, 0.05], [s - 0.022, 0.078], [s, 0.135]];
    return side.map(([y, inset], k) => [mix(y, face[k][0], end), mix(inset, face[k][1], end)]);
  };
  /** @returns {number[]} a point of the skin; off: metres in front of it */
  const place = (p, y, off = 0, keys = profile(p)) => {
    const flare = style.flare * (1 - ease(arch, arch + 0.1, Math.hypot(p.z - (p.z < 0 ? wheel.front : wheel.back), y - hub))) * (1 - ease(0.3, 0.8, Math.abs(p.nz)));
    const inset = along(keys, y) - off - flare;
    return [Math.max(0, p.x - p.nx * inset), y, p.z - p.nz * inset];
  };
  // Distance along the outline from the middle of each end, to lay lamps and grilles on it.
  const track = { front: [], back: [] };
  for (const [end, sign] of [['front', -1], ['back', 1]]) {
    let run = 0;
    let before = null;
    for (let k = 0; k <= 60; k++) {
      const turn = (k / 60) * (Math.PI / 2);
      const [deep, square] = style[end];
      const z = sign * (L / 2 - deep * (1 - Math.max(0, Math.cos(turn)) ** (2 / square)));
      const p = { x: Math.sin(turn) ** (2 / square) * half(z), z };
      if (before) run += Math.hypot(p.x - before.x, p.z - before.z);
      track[end].push([run, p]);
      before = p;
    }
  }
  const spot = (end, d) => {
    const list = track[end];
    let i = 1;
    while (i < list.length - 1 && list[i][0] < d) i++;
    const [[d0, a], [d1, b]] = [list[i - 1], list[i]];
    const t = (d - d0) / (d1 - d0);
    const p = { x: mix(a.x, b.x, t), z: mix(a.z, b.z, t) };
    [p.nx, p.nz] = normalAt(p.x, p.z);
    return p;
  };

  const skin = {
    body, style, detail, belt, sill, hub, arch, tyre, outline, middle, shoulder, low, spot, place, profile, W, L, H, c, wheel,
    front: -L / 2, back: L / 2,
    /** How far bonnet and boot rise in the middle: flat at the windows and at the ends. */
    bulge: (z) => style.crown * Math.min(1, Math.min(Math.abs(z - c.z0), Math.abs(z - c.z1)) / 0.3) * ease(0.1, 0.75, L / 2 - Math.abs(z)),
    /** 0 at the edge of bonnet or boot, 1 where it has its full height. x: half width, f: share of it. */
    inland: (x, f) => Math.min(ease(1, 0.72, f), ease(0, 0.24, x * (1 - f))),
    /** A point of the side at z. */
    side: (z, y, off = 0) => {
      const p = { x: reach(z), z };
      [p.nx, p.nz] = normalAt(p.x, z);
      return place(p, y, off);
    },
    /**
     * A piece that lies on the skin of an end, on both sides. d0, d1: metres from the middle along the outline;
     * y0, y1: heights, or functions of 0 to 1 along it.
     */
    patch(builder, end, d0, d1, y0, y1, off, hex, cutsAcross = 4) {
      const f = (y, t) => (typeof y === 'function' ? y(t) : y);
      if (detail === 2) cutsAcross = Math.max(cutsAcross, Math.ceil((d1 - d0) / 0.1)); // close to the bend, or it would sink in
      for (let i = 0; i < cutsAcross; i++) {
        const [t0, t1] = [i / cutsAcross, (i + 1) / cutsAcross];
        const [p, q] = [spot(end, mix(d0, d1, t0)), spot(end, mix(d0, d1, t1))];
        // In rows no taller than the bends of the skin, so that one patch lies safely over another.
        const rows = detail < 2 ? 1 : Math.max(1, Math.ceil((f(y1, 0.5) - f(y0, 0.5)) / 0.045));
        for (let r = 0; r < rows; r++) {
          const [u0, u1] = [r / rows, (r + 1) / rows];
          const point = (s, t, u) => place(s, mix(f(y0, t), f(y1, t), u), detail === 2 ? off + 0.004 : off);
          const [a, b, cc, d] = [point(q, t1, u0), point(p, t0, u0), point(p, t0, u1), point(q, t1, u1)];
          if (end === 'front') both(builder, a, b, cc, d, hex);
          else both(builder, b, a, d, cc, hex);
        }
      }
    },
    /** A strip on both sides: from z0 to z1 at heights y0 to y1. */
    strip(builder, z0, z1, y0, y1, off, hex, rows = 1) {
      rows = Math.max(rows, Math.ceil((y1 - y0) / 0.045));
      for (let k = 0; k < rows; k++) {
        const [low0, high] = [mix(y0, y1, k / rows), mix(y0, y1, (k + 1) / rows)];
        both(builder, this.side(z1, low0, off), this.side(z0, low0, off), this.side(z0, high, off), this.side(z1, high, off), hex);
      }
    },
  };
  return skin;
}

/** Sides, ends, bonnet and boot in one piece. The cabin is left open on top. */
export function loftSkin(paint, skin) {
  const { outline, c, belt, middle, low, place, profile, style, detail } = skin;
  const rowsOf = [[0, 2, 5, 7], [0, 2, 4, 5, 7], [0, 1, 2, 3, 4, 5, 6, 7]][detail];
  const across = [[1, 0.5, 0], [1, 0.8, 0.4, 0], [1, 0.9, 0.72, 0.4, 0]][detail];
  const rings = outline.map((p) => {
    const keys = profile(p);
    const floor = low(p.z);
    const wall = rowsOf.map((k) => place(p, Math.max(floor, keys[k][0]), 0, keys));
    const edge = wall[wall.length - 1];
    const bulge = skin.bulge(p.z);
    const inCabin = p.z > c.z0 - 0.001 && p.z < c.z1 + 0.001;
    const deck = across.map((f) => [edge[0] * f, mix(edge[1], middle(p.z) + bulge * (1 - f * f), skin.inland(edge[0], f)), edge[2]]);
    return { wall, deck, inCabin, z: p.z, inner: [c.width / 2 - 0.05, belt, p.z] };
  });
  const flat = (a, b) => Math.abs(a[1] - b[1]) < 1e-6;
  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, b] = [rings[i], rings[i + 1]];
    for (let k = 0; k + 1 < a.wall.length; k++) {
      if (flat(a.wall[k], a.wall[k + 1]) && flat(b.wall[k], b.wall[k + 1])) continue;
      both(paint, b.wall[k], a.wall[k], a.wall[k + 1], b.wall[k + 1], WHITE);
    }
    if (a.inCabin && b.inCabin) {
      both(paint, b.deck[0], a.deck[0], a.inner, b.inner, WHITE);
      continue;
    }
    for (let k = 0; k + 1 < a.deck.length; k++) {
      // At the very ends a row shrinks to a point: a triangle then, as a square without width has no direction.
      if (a.deck[0][0] < 1e-4) both(paint, b.deck[k], a.deck[k], b.deck[k + 1], b.deck[k + 1], WHITE);
      else if (b.deck[0][0] < 1e-4) both(paint, b.deck[k], a.deck[k], a.deck[k + 1], a.deck[k + 1], WHITE);
      else both(paint, b.deck[k], a.deck[k], a.deck[k + 1], b.deck[k + 1], WHITE);
    }
  }
}

/** Roof, pillars and window frames round the glass, which stays the plain sloping box the seats are fitted into. */
export function loftCabin(paint, trim, skin) {
  const { c, belt, style, detail } = skin;
  const G = 0.02;
  const out = 0.012;
  const x = (f, off = out) => mix(c.width, c.topWidth, f) / 2 - G + off;
  const y = (f) => belt + c.height * f;
  const zf = (f, off = out) => mix(c.z0, c.t0, f) + G - off;
  const zb = (f, off = out) => mix(c.z1, c.t1, f) - G + off;
  const levels = detail === 2 ? [-0.02, 0.33, 0.62, 0.76, 0.85, 0.93] : [-0.02, 0.93];
  const R = 0.02; // bevel of the corners: any more, and the corner of the glass would show
  // The pillars widen at their heads, which rounds the upper corners of the side windows.
  const round = (f, size) => (detail === 2 ? size * Math.max(0, (f - 0.62) / 0.31) ** 3 : 0);
  const post = (f) => 0.042 + round(f, 0.075);
  const [foot, head] = style.pillar;
  /** Two edges running up, each a function of the level; seen from inside there is a dark lining. */
  const band = (a, b) => {
    for (let i = 0; i + 1 < levels.length; i++) {
      const [f, g] = [levels[i], levels[i + 1]];
      both(paint, a(f), b(f), b(g), a(g), WHITE);
      if (detail === 2) both(trim, b(f), a(f), a(g), b(g), LINING);
    }
  };
  // Seen from the right: `a` is the edge further back, `b` the one further forward.
  band((f) => [x(f), y(f), zf(f) + R + post(f)], (f) => [x(f), y(f), zf(f) + R]);
  band((f) => [x(f), y(f), zf(f) + R], (f) => [x(f) - R, y(f), zf(f)]);
  band((f) => [x(f) - R, y(f), zf(f)], (f) => [x(f) - R - 0.03, y(f), zf(f)]);
  const wide = (f) => mix(foot, head, Math.max(0, f) ** 0.7) + round(f, 0.09);
  band((f) => [x(f), y(f), zb(f) - R], (f) => [x(f), y(f), zb(f) - R - wide(f)]);
  band((f) => [x(f) - R, y(f), zb(f)], (f) => [x(f), y(f), zb(f) - R]);
  band((f) => [x(f) - R - 0.07, y(f), zb(f)], (f) => [x(f) - R, y(f), zb(f)]);
  // Roof: a rail along the top of the windows, a rolled edge, and a bulge.
  const rim = detail === 2 ? [[0.9, 0], [1.005, 0.006], [1.04, 0.036], [1.058, 0.075], [1.066, 0.125]] : [[0.9, 0], [0.985, 0], [1.03, 0.025], [1.06, 0.1]].slice(detail === 0 ? 1 : 0);
  const loop = (f, inset) => {
    const [w, z0, z1] = [x(Math.min(1, f)) - inset, zf(Math.min(1, f)) + inset, zb(Math.min(1, f)) - inset];
    const cut = R + inset * 0.9; // the higher, the rounder seen from above
    return [[0, z0], [w - cut, z0], [w, z0 + cut], [w, z1 - cut], [w - cut, z1], [0, z1]].map(([px, pz]) => [px, y(f), pz]);
  };
  for (let i = 0; i + 1 < rim.length; i++) {
    const [a, b] = [loop(rim[i][0], rim[i][1]), loop(rim[i + 1][0], rim[i + 1][1])];
    for (let k = 0; k + 1 < a.length; k++) both(paint, a[k + 1], a[k], b[k], b[k + 1], WHITE);
  }
  const [f, inset] = rim[rim.length - 1];
  const edge = loop(f, inset);
  const curve = R + inset * 0.9;
  const [w, z0, z1] = [edge[2][0], edge[0][2], edge[5][2]];
  const rows = detail === 2 ? [0, 0.09, 0.3, 0.7, 0.91, 1] : [0, 0.09, 0.91, 1];
  const cols = detail === 2 ? [0, 0.35, 0.7, 1] : [0, 0.6, 1];
  const roof = (s, t) => {
    const corner = t === 0 || t === 1 ? w - curve : w;
    return [corner * s, edge[0][1] + style.roof * (1 - s * s) * (1 - (2 * t - 1) ** 4), mix(z0, z1, t)];
  };
  const fix = (s, t) => {
    const p = roof(s, t);
    if (t === rows[1]) p[2] = z0 + curve;
    if (t === rows[rows.length - 2]) p[2] = z1 - curve;
    return p;
  };
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < cols.length; k++) {
    both(paint, fix(cols[k], rows[i + 1]), fix(cols[k + 1], rows[i + 1]), fix(cols[k + 1], rows[i]), fix(cols[k], rows[i]), WHITE);
  }
  if (detail < 2) return;
  const under = [x(1, 0), y(0.99), zf(1, 0), zb(1, 0)];
  trim.quad([-under[0], under[1], under[2]], [under[0], under[1], under[2]], [under[0], under[1], under[3]], [-under[0], under[1], under[3]], 0x8a857a);
  // Posts between the side windows, a seal along their foot and one under the roof rail.
  const BLACK = 0x111315;
  const pane = (a, b, from, to, hex, off) => {
    const cuts = [from, ...levels.filter((g) => g > from && g < to), to];
    for (let i = 0; i + 1 < cuts.length; i++) piece(a, b, cuts[i], cuts[i + 1], hex, off);
  };
  const piece = (a, b, from, to, hex, off) => both(trim, [x(from, off), y(from), b(from)], [x(from, off), y(from), a(from)], [x(to, off), y(to), a(to)], [x(to, off), y(to), b(to)], hex);
  for (const share of style.posts) {
    const at = (g) => mix(zf(g), zb(g), share) + (g - 0.5) * 0.05;
    pane((g) => at(g) - 0.045, (g) => at(g) + 0.045, 0, 0.93, BLACK, 0.008);
    both(trim, [x(0, 0.004), y(0), at(0) - 0.045], [x(0, 0.004), y(0), at(0) + 0.045], [x(0.93, 0.004), y(0.93), at(0.93) + 0.045], [x(0.93, 0.004), y(0.93), at(0.93) - 0.045], LINING);
  }
  const [zA, zC] = [(g) => zf(g) + R + post(g) - 0.004, (g) => zb(g) - R - wide(g) + 0.004];
  pane(zA, zC, -0.012, 0.035, BLACK, 0.01);
  pane(zA, zC, 0.875, 0.91, BLACK, 0.01);
  pane((g) => zA(g), (g) => zA(g) + 0.02, 0, 0.9, BLACK, 0.01);
  pane((g) => zC(g) - 0.02, (g) => zC(g), 0, 0.9, BLACK, 0.01);
}

/** Wheel wells with depth: a dark lining that runs inwards from the edge of each arch. */
export function lineArches(trim, skin) {
  const { wheel, arch, hub, sill, W } = skin;
  const inner = W / 2 - (skin.body.boom ? 0.6 : 0.46); // the truck has two tyres on each side at the back
  const STEPS = ARCH_STEPS; // the cuts of the skin itself, so that both follow the same corners
  for (const at of [wheel.front, wheel.back]) {
    const point = (k) => {
      const a = (k / STEPS) * Math.PI;
      const [z, y] = [at + Math.sin(((k * 2) / STEPS - 1) * (Math.PI / 2)) * arch, Math.max(sill, hub + Math.sin(a) * arch)];
      const edge = skin.side(z, y, -0.014);
      return [edge, [inner, y, z]];
    };
    for (const [end, sign] of [[0, 1], [STEPS, -1]]) { // from the hub straight down to the sill
      const [a, b] = point(end);
      if (a[1] < sill + 0.001) continue;
      const [d, e] = [skin.side(a[2], sill, -0.014), [inner, sill, b[2]]];
      if (sign > 0) both(trim, d, a, b, e, 0x0d0f10);
      else both(trim, a, d, e, b, 0x0d0f10);
    }
    for (let k = 0; k < STEPS; k++) {
      const [[a, b], [d, e]] = [point(k), point(k + 1)];
      both(trim, a, d, e, b, 0x0d0f10);
      both(trim, [inner, sill, e[2]], [inner, sill, b[2]], b, e, 0x0d0f10); // and a wall behind the wheel
    }
  }
}

