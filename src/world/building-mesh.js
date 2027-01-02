import { createRng } from '../core/rng.js';
import { cornersOf, insideCorners } from './footprint.js';
import { insetPolygon } from './polygon.js';
import { DECALS, SHOP_UNITS } from './atlases.js';
import { bayCount, groundUnits, isShop, OPEN_SHOPS, shopSigns, wallPlane } from './shop-fronts.js';
import { FACADE } from './surfaces.js';

const FLOOR = 3.5;
const IRON = 0x34373a;
const DARK = 0x26292b;
const STONE = 0xbab4a7;
const AWNINGS = [[0x5f2e2b, 0x5f2e2b], [0x35503f, 0xaaa390], [0x2f4860, 0x2f4860], [0x7d6239, 0xaca48e], [0x3f4b45, 0x3f4b45], [0x5f2e2b, 0xaaa390]];
/** Openings of the storeys above, as shares of a bay and a storey: from, to. The same as in the shader of the walls. */
const WINDOWS = { brick: [0.27, 0.73, 0.22, 0.82], concrete: [0.12, 0.88, 0.29, 0.84], glazed: [0.09, 0.91, 0.25, 0.86] };
/** Storeys that get real sills: higher up nobody sees them. */
const SILL_FLOORS = 4;
/**
 * Shop fronts as painted in atlases.js, in its 512 pixels: colour of the front and of the frames, then windows and doors as
 * left, top, width, height and panes.
 */
const FRONTS = {
  grocery: { color: 0x4f6a58, frame: 0x39473f, glass: [[48, 128, 270, 300, 3]], doors: [[356, 128, 108, 384]] },
  laundry: { color: 0x8d9aa0, frame: 0xc4c8c7, glass: [[44, 122, 296, 318, 2]], doors: [[376, 122, 100, 390]] },
  diner: { color: 0x7b3b34, frame: 0xaca596, glass: [[44, 132, 190, 262, 2], [330, 132, 140, 262, 1]], doors: [[246, 122, 78, 390]] },
  hardware: { color: 0x6f6552, frame: 0x3f3a30, glass: [[40, 120, 176, 320, 2], [296, 120, 176, 320, 2]], doors: [[226, 120, 60, 392]] },
  electronics: { color: 0x3f5566, frame: 0x22282c, glass: [[44, 126, 300, 306, 3]], doors: [[378, 122, 96, 390]] },
  bakery: { color: 0xb59f7c, frame: 0x6a4f38, glass: [[52, 134, 236, 250, 2]], doors: [[338, 122, 116, 390]] },
  bar: { color: 0x2f3233, frame: 0x54402f, glass: [[54, 150, 160, 210, 2], [330, 150, 128, 210, 2]], doors: [[228, 124, 88, 388]] },
  lobby: { color: 0x8c8a84, frame: 0x33383b, glass: [[40, 112, 110, 400, 1], [362, 112, 110, 400, 1]], doors: [[166, 112, 86, 400], [260, 112, 86, 400]] },
};

/** wallPlane plus helpers that build geometry on it. */
function wallFace(b, t, side) {
  const { width, at } = wallPlane(b, t, side);
  return {
    width,
    at,
    panel: (builder, s, y, out, w, h, hex, uv) =>
      builder.quad(at(s - w / 2, y, out), at(s + w / 2, y, out), at(s + w / 2, y + h, out), at(s - w / 2, y + h, out), hex, uv),
    /** Box centred at s with its back at `out`. slide shears the top along the wall; drop lowers the outer top edge. */
    box(builder, s, y, out, w, h, depth, hex, { slide = 0, drop = 0, bottom = true, top = hex } = {}) {
      const a = s - w / 2;
      const c = s + w / 2;
      const far = out + depth;
      builder.hexa([
        at(a, y, out), at(c, y, out), at(c, y, far), at(a, y, far),
        at(a + slide, y + h, out), at(c + slide, y + h, out), at(c + slide, y + h - drop, far), at(a + slide, y + h - drop, far),
      ], hex, { bottom, top });
    },
  };
}

/** Walls, roofs and anything that shapes the skyline. Always drawn. */
export function addBuildingShell(b, walls, far) {
  const rng = createRng('look', b.x.toFixed(2), b.z.toFixed(2));
  const style = rng.next() * 0.98;
  b.tiers.forEach((t, index) => {
    const ground = index === 0 || t.y < 1;
    for (let side = 0; side < 4; side++) {
      const face = wallFace(b, t, side);
      let from = 0;
      if (ground) {
        from = Math.min(FLOOR, t.h);
        const count = bayCount(face.width);
        const w = face.width / count;
        const units = groundUnits(b, t, side, count);
        for (let i = 0; i < count; i++) {
          walls.facade = [FACADE.shop, SHOP_UNITS[units[i]] + ((style + i * 0.137) % 0.98), w, FLOOR];
          face.panel(walls, (i + 0.5) * w - face.width / 2, 0, 0, w, from, t.tint, [0, 0, 1, 1]);
        }
      }
      if (t.h - from < 0.5) continue;
      const bays = Math.max(1, Math.round(face.width / (t.wall === 'brick' ? 3 : 3.6)));
      const floors = Math.max(1, Math.round((t.h - from) / FLOOR));
      walls.facade = [FACADE[t.wall], style, face.width / bays, (t.h - from) / floors];
      face.panel(walls, 0, from, 0, face.width, t.h - from, t.tint, [side * 40, index * 60, side * 40 + bays, index * 60 + floors]);
    }
    const brick = b.cornice && t.wall === 'brick';
    addRoof(cornersOf(b, t), t.y + t.h, brick ? 0.7 : 0.16, b.cornice ? b.trim : b.roof, brick ? b.trim : 0x77766f, b.roof, far);
  });
  const top = b.tiers[b.tiers.length - 1];
  const corners = cornersOf(b, top);
  const roofY = top.y + top.h + 0.55;
  if (b.mast) {
    onRoof(far, corners, 0.7, 0.5, (x, z) => far.box(x, roofY, z, 0.7, b.mast, 0.7, 0x5d6468, { topX: 0.15, topZ: 0.15 }));
    onRoof(far, corners, 0.35, 0.5, (x, z) => far.box(x, roofY, z, top.sx * 0.4, 3, top.sz * 0.5, 0x6d6c68));
  }
  if (b.clutter && !b.mast) {
    const [u, v] = b.clutter;
    onRoof(far, corners, 0.5 - v, 0.5 - u, (x, z) => far.box(x, roofY, z, 2.2, 2.3, 2.6, b.trim, { top: b.roof }));
  }
  if (b.tank) onRoof(far, corners, 0.3, 0.7, (x, z) => addTank(x, roofY, z, far));
}

/** Work at a place on the roof, u and v from 0 to 1, turned the way the building stands. */
function onRoof(builder, corners, u, v, work) {
  const { x, z } = insideCorners(corners, u, v);
  const [a, b] = corners;
  const width = Math.hypot(b.x - a.x, b.z - a.z);
  builder.turn = { x, z, cos: (b.x - a.x) / width, sin: (b.z - a.z) / width };
  work(x, z);
  builder.turn = null;
}

/** A real parapet: a ledge that leans out, a rim on it, and the roof below that rim. */
function addRoof(corners, y, lip, ledge, rimColor, roof, far) {
  const RIM = 0.35;
  const foot = insetPolygon(corners, -lip * 0.2);
  const out = insetPolygon(corners, -lip * 0.5);
  const back = insetPolygon(out, RIM);
  const at = ({ x, z }, height) => [x, height, z];
  const [low, edge, rim] = [y - 0.25, y + 0.55, y + 0.83];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    far.quad(at(foot[j], low), at(foot[i], low), at(out[i], edge), at(out[j], edge), ledge);
    far.quad(at(out[j], edge - 0.02), at(out[i], edge - 0.02), at(out[i], rim), at(out[j], rim), rimColor);
    far.quad(at(back[i], edge), at(back[j], edge), at(back[j], rim), at(back[i], rim), rimColor);
    far.quad(at(out[j], rim), at(out[i], rim), at(back[i], rim), at(back[j], rim), rimColor);
  }
  far.shape(back, edge, roof);
}

function addTank(x, y, z, far) {
  for (const dx of [-0.9, 0.9]) for (const dz of [-0.9, 0.9]) far.box(x + dx, y, z + dz, 0.16, 2.2, 0.16, IRON);
  far.box(x, y + 2.1, z, 2.6, 0.14, 2.6, IRON, { bottom: true });
  far.prism(x, y + 2.24, z, 1.45, 1.4, 2.5, 12, 0x6e5846, { top: null });
  for (const band of [2.6, 3.4, 4.2]) far.prism(x, y + band, z, 1.47, 1.46, 0.07, 12, IRON, { top: null });
  far.prism(x, y + 4.74, z, 1.62, 0.05, 1.1, 12, 0x4c4238);
}

/**
 * Relief seen from down the street: fire escapes, air conditioners, pipes, roof plant.
 * `fine` takes the parts too thin to see from further away.
 */
export function addBuildingRelief(b, mid, fine) {
  const rng = createRng('relief', b.x.toFixed(2), b.z.toFixed(2));
  const top = b.tiers[b.tiers.length - 1];
  if (b.fireEscape) addFireEscape(wallFace(b, top, b.face), top, mid, fine);

  for (const t of b.tiers) {
    const from = t.y < 1 ? FLOOR : 0;
    if (t.h - from < 3) continue;
    for (let side = 0; side < 4; side++) {
      const face = wallFace(b, t, side);
      const front = b.fronts?.includes(side);
      if (t.wall === 'brick') {
        if (front && b.cornice) {
          const count = Math.round(face.width / 1.5);
          for (let i = 0; i < count; i++) face.box(mid, ((i + 0.5) / count - 0.5) * face.width, t.h - 0.72, 0, 0.24, 0.5, 0.3, b.trim, { bottom: true, top: null });
          face.box(mid, 0, from ? from - 0.12 : 0.1, 0, face.width, 0.24, 0.16, b.trim);
        }
        if (front || rng.chance(0.4)) {
          const bays = Math.max(1, Math.round(face.width / 3));
          const w = face.width / bays;
          const floors = Math.max(1, Math.round((t.h - from) / FLOOR));
          for (let f = 0; f < Math.min(floors, 9); f++) {
            for (let i = 0; i < bays; i++) {
              if (!rng.chance(0.1)) continue;
              if (b.fireEscape && side === b.face && Math.abs((i + 0.5) * w - face.width / 2) < 2.6) continue;
              const s = (i + 0.5) * w - face.width / 2;
              face.box(mid, s, from + f * FLOOR + 0.8, -0.1, 0.72, 0.46, 0.5, 0x8e8f8a, { top: 0x6f716e });
              face.box(mid, s, from + f * FLOOR + 0.86, 0.4, 0.56, 0.32, 0.015, 0x3c4143, { top: null, bottom: false });
            }
          }
        }
      }
      if (rng.chance(front ? 0.7 : 0.95)) {
        const s = rng.pick([-1, 1]) * (face.width / 2 - 0.3);
        face.box(mid, s, 0, 0.03, 0.13, t.h, 0.13, t.wall === 'brick' ? 0x4c4a45 : 0x7b7d7b, { top: null, bottom: false });
      }
      if (!front && rng.chance(0.5)) {
        // Kitchen or boiler flue climbing a side wall.
        const s = rng.range(-0.3, 0.3) * face.width;
        face.box(mid, s, 2.6, 0.05, 0.42, t.h - 1.6, 0.4, 0x7f8280);
        face.box(mid, s, 2.6, 0.45, 0.42, 0.42, 0.3, 0x7f8280);
      }
    }
  }

  const corners = cornersOf(b, top);
  const y = top.y + top.h + 0.55;
  const somewhere = (work) => onRoof(mid, corners, rng.range(0.16, 0.84), rng.range(0.16, 0.84), work);
  const plant = Math.min(5, 1 + Math.floor((top.sx * top.sz) / 90));
  for (let i = 0; i < plant; i++) {
    somewhere((px, pz) => {
      const w = rng.range(1.2, 2.4);
      mid.box(px, y, pz, w, 0.25, w * 0.8, DARK);
      mid.box(px, y + 0.25, pz, w, rng.range(0.7, 1.2), w * 0.75, 0x86898a, { top: 0x6d7071 });
      mid.prism(px, y + 0.25 + 1.2, pz, w * 0.3, w * 0.3, 0.12, 8, DARK, { top: 0x1d2022 });
    });
  }
  for (let i = 0; i < 3; i++) somewhere((px, pz) => mid.prism(px, y, pz, 0.12, 0.12, rng.range(0.5, 1.3), 6, 0x6a6d6c, { top: 0x1d2022 }));
  if (rng.chance(0.6)) {
    const run = Math.min(rng.range(3, 6), top.sx * 0.3);
    somewhere((px, pz) => {
      mid.box(px, y + 0.35, pz, run, 0.5, 0.6, 0x90928f, { bottom: true });
      mid.box(px + run / 2, y, pz, 0.6, 1.1, 0.7, 0x90928f);
    });
  }
  if (rng.chance(0.5)) {
    somewhere((px, pz) => {
      mid.box(px, y, pz, 0.06, 3.4, 0.06, 0x4d5052);
      for (const h of [2.2, 2.7, 3.2]) mid.box(px, y + h, pz, 1.3 - h * 0.2, 0.04, 0.04, 0x4d5052);
    });
  }
}

// Keep the strip beside the parapet clear of the tank and the mast.
export function addRoofDetails(b, mid) {
  const t = b.tiers[b.tiers.length - 1];
  if (Math.min(t.sx, t.sz) < 10 || b.mast) return;
  const y = t.y + t.h + 0.55;
  onRoof(mid, cornersOf(b, t), 0.5, 0.16, (x, z) => {
    const run = Math.min(9, t.sx * 0.6);
    if (t.wall === 'brick') {
      // Raised hatch and a low dividing wall with stone coping.
      mid.box(x, y, z, 2.2, 0.38, 1.65, b.trim, { top: DARK });
      mid.box(x, y + 0.38, z, 2, 0.08, 1.45, 0x82796d);
      mid.box(x, y, z + 1.2, run, 0.74, 0.28, t.tint, { top: STONE });
    } else if (t.wall === 'glazed') {
      mid.box(x, y, z, run, 0.48, 0.85, 0x8a9094, { top: 0xabadab });
      for (const side of [-1, 1]) {
        mid.box(x + side * (run / 2 - 0.65), y, z, 1.45, 1.12, 1.45, 0x767e80, { top: DARK });
      }
    } else {
      // A bank of tilted glass with pale transverse bars.
      mid.box(x, y, z, run, 0.68, 2.35, 0x646967, { topZ: 1.7, top: 0x79a2ad });
      for (const u of [-0.47, 0, 0.47]) mid.box(x + run * u, y + 0.68, z, 0.14, 0.06, 1.73, STONE);
    }
  });
}

function addFireEscape(face, t, mid, fine) {
  const { width } = face;
  const LENGTH = Math.min(4.2, width * 0.6);
  const first = t.y < 1 ? FLOOR : 0; // keep the pavement clear
  const half = LENGTH / 2;
  for (let y = first, k = 0; y < t.h - 1; y += FLOOR, k++) {
    const side = k % 2 ? 1 : -1;
    for (let i = 0; i < 4; i++) face.box(mid, 0, y, 0.06 + i * 0.28, LENGTH, 0.05, 0.2, IRON);
    face.box(mid, 0, y - 0.08, 0.02, LENGTH, 0.1, 0.05, IRON);
    face.box(mid, 0, y - 0.08, 1.12, LENGTH, 0.14, 0.05, IRON);
    face.box(mid, 0, y + 0.98, 1.12, LENGTH, 0.05, 0.05, IRON);
    face.box(mid, 0, y + 0.52, 1.12, LENGTH, 0.035, 0.035, IRON);
    for (let i = 0; i <= 7; i++) face.box(fine, -half + 0.02 + (i / 7) * (LENGTH - 0.04), y, 1.125, 0.025, 0.98, 0.025, IRON, { top: null, bottom: false });
    for (const end of [-1, 1]) {
      face.box(mid, end * (half - 0.02), y + 0.98, 0.04, 0.04, 0.05, 1.1, IRON);
      face.box(mid, end * (half - 0.35), y - 0.5, 0, 0.06, 0.46, 0.9, IRON, { drop: 0.02 });
    }
    if (y + FLOOR < t.h - 1) {
      const slide = side * (LENGTH - 1.2);
      const from = -side * (half - 0.6);
      for (const out of [0.42, 0.98]) {
        face.box(mid, from, y, out, 0.16, FLOOR, 0.04, IRON, { slide, top: null, bottom: false });
        face.box(fine, from, y + 0.85, out + 0.01, 0.05, FLOOR, 0.025, IRON, { slide, top: null, bottom: false }); // the handrail
      }
      for (let i = 1; i < 9; i++) {
        const s = from + (slide * i) / 9;
        const h = y + (FLOOR * i) / 9;
        fine.quad(face.at(s + 0.14, h, 0.44), face.at(s - 0.14, h, 0.44), face.at(s - 0.14, h, 0.98), face.at(s + 0.14, h, 0.98), IRON);
        fine.quad(face.at(s - 0.14, h - 0.02, 0.44), face.at(s + 0.14, h - 0.02, 0.44), face.at(s + 0.14, h - 0.02, 0.98), face.at(s - 0.14, h - 0.02, 0.98), IRON);
      }
    }
  }
}

/** Street-level detail, only built and drawn close by. */
export function addBuildingStreetLevel(b, near, decals) {
  const rng = createRng('street-level', b.x.toFixed(2), b.z.toFixed(2));
  const t = b.tiers[0];
  rng.next(); // shopSigns uses the first number of this stream
  if (t.wall in WINDOWS) for (const side of b.fronts ?? []) addSills(b, t, side, near);
  const signs = shopSigns(b);
  let nextSign = 0;
  for (let side = 0; side < 4; side++) {
    const face = wallFace(b, t, side);
    const front = b.fronts?.includes(side);
    const count = bayCount(face.width);
    const w = face.width / count;
    const units = groundUnits(b, t, side, count);
    contactStrip(decals, face);
    for (let i = 0; i < count; i++) {
      const s = (i + 0.5) * w - face.width / 2;
      const unit = units[i];
      if (front && FRONTS[unit]) addFront(face, s, w, FRONTS[unit], near);
      if (front && isShop(unit)) {
        const sign = DECALS[`sign${signs[nextSign++].name}`];
        face.box(near, s, 2.84, 0, w - 0.3, 0.6, 0.12, DARK, { bottom: true });
        face.box(near, s, 3.44, 0, w - 0.1, 0.09, 0.26, DARK);
        if (rng.chance(0.45)) for (const dx of [-w / 4, w / 4]) addSignLamp(face, s + dx, near);
        decals.alpha = 1;
        face.panel(decals, s, 2.88, 0.125, w - 0.4, 0.52, 0xffffff, sign);
        if (OPEN_SHOPS.has(unit) && (rng.chance(0.62) || b.zone === 'quay')) addAwning(face, s, w - 0.35, rng.pick(AWNINGS), rng.chance(0.4), near);
        if (rng.chance(0.14)) {
          // Blade sign on a bracket.
          face.box(near, s + w / 2 - 0.2, 3.62, 0, 0.05, 0.05, 1, IRON);
          const blade = sign;
          face.box(near, s + w / 2 - 0.2, 3.05, 0.16, 0.05, 0.5, 0.86, DARK);
          for (const flip of [1, -1]) {
            const x = s + w / 2 - 0.2 + flip * 0.03;
            const [o0, o1] = flip > 0 ? [1.0, 0.18] : [0.18, 1.0];
            decals.quad(face.at(x, 3.08, o0), face.at(x, 3.08, o1), face.at(x, 3.52, o1), face.at(x, 3.52, o0), 0xffffff, blade);
          }
        }
      }
      if (unit === 'stoop') {
        for (let k = 0; k < 3; k++) face.box(near, s, k * 0.16, 0, 1.7 - k * 0.1, 0.16, 0.95 - k * 0.3, 0x8f897d, { bottom: false });
        // A stone surround, and railings that come down with the steps.
        const half = 0.186 * w;
        for (const dx of [-half, half]) {
          face.box(near, s + dx, 0, 0, 0.22, 2.78, 0.16, STONE);
          face.box(near, s + dx, 0, 0.9, 0.05, 1, 0.05, IRON, { bottom: false });
          near.hexa([
            face.at(s + dx - 0.025, 1.28, 0.16), face.at(s + dx + 0.025, 1.28, 0.16), face.at(s + dx + 0.025, 0.96, 0.95), face.at(s + dx - 0.025, 0.96, 0.95),
            face.at(s + dx - 0.025, 1.33, 0.16), face.at(s + dx + 0.025, 1.33, 0.16), face.at(s + dx + 0.025, 1.01, 0.95), face.at(s + dx - 0.025, 1.01, 0.95),
          ], IRON, { bottom: true });
          for (let k = 0; k < 5; k++) face.box(near, s + dx, 0.1, 0.27 + k * 0.13, 0.02, 1.12 - k * 0.053, 0.02, IRON, { top: null });
        }
        face.box(near, s, 2.74, 0, 2 * half + 0.24, 0.22, 0.2, STONE, { bottom: true });
        face.box(near, s, 2.62, 0.06, 0.4, 0.1, 0.16, 0xe6d3a4, { bottom: true }); // the lamp of `doorLamps`
        face.box(near, s, 2.96, 0, 2 * half + 0.42, 0.09, 0.36, STONE, { bottom: true });
      }
      if (unit === 'service') {
        face.box(near, s + 0.52, 1.35, 0, 1.05, 0.8, 0.28, 0x737879, { top: 0x5a5f60 });
        face.box(near, s + 1.7, 0, 0.02, 0.12, Math.min(3.5, t.h), 0.12, 0x7f8385, { top: null, bottom: false });
        face.box(near, s - 0.8, 2.6, 0, 1.4, 0.1, 0.6, 0x5a5f60, { drop: 0.06 });
        face.box(near, s - 0.8, 2.76, 0, 0.3, 0.16, 0.2, 0xcfc49a);
      }
      if (unit === 'barred' && front) for (const dx of [-0.88, 0.92]) face.box(near, s + dx, 0.86, 0, 1.4, 0.1, 0.14, 0x9a9488);
      if (unit === 'dock') {
        for (const dx of [-1.55, 1.55]) face.box(near, s + dx, 0, 0.05, 0.24, 1, 0.24, 0xa8863a, { bottom: false });
        face.box(near, s, 2.95, 0, 3.4, 0.1, 1.1, 0x5b5f61, { drop: 0.08 });
      }
      const plainWall = unit === 'service' || unit === 'barred' || unit === 'boarded' || unit === 'shutter';
      if (plainWall && rng.chance(front ? 0.28 : 0.42)) {
        if (rng.chance(0.5)) {
          const n = rng.int(1, 4);
          for (let k = 0; k < n; k++) face.panel(decals, s - w * 0.36 + k * 0.62, 1.05 + rng.range(-0.06, 0.06), 0.02, 0.8, 0.8, 0xd8d6ce, DECALS[`poster${rng.int(0, 3)}`]);
        } else {
          decals.alpha = 0.86;
          face.panel(decals, s, rng.range(0.35, 0.75), 0.018, Math.min(3, w * 0.8), 1.35, 0xffffff, DECALS[`tag${rng.int(0, 4)}`]);
          decals.alpha = 1;
        }
      }
    }
  }
}

/** Stone under and over the windows of a brick wall, a thin sill in a concrete one. */
function addSills(b, t, side, near) {
  const from = t.y < 1 ? Math.min(FLOOR, t.h) : 0;
  if (t.h - from < 0.5) return;
  const face = wallFace(b, t, side);
  const brick = t.wall === 'brick';
  const bays = Math.max(1, Math.round(face.width / (brick ? 3 : 3.6)));
  const floors = Math.max(1, Math.round((t.h - from) / FLOOR));
  const [w, h] = [face.width / bays, (t.h - from) / floors];
  const [x0, x1, y0, y1] = WINDOWS[t.wall];
  for (let f = 0; f < Math.min(floors, SILL_FLOORS); f++) {
    for (let i = 0; i < bays; i++) {
      const s = (i + 0.5) * w - face.width / 2;
      const y = from + f * h;
      face.box(near, s, y + y0 * h - 0.16, 0, (x1 - x0) * w + 0.22, 0.16, brick ? 0.13 : 0.08, brick ? STONE : t.tint, { bottom: true });
      if (brick) face.box(near, s, y + y1 * h, 0, (x1 - x0) * w + 0.2, 0.26, 0.05, STONE, { bottom: true });
    }
  }
}

/** Real frames around the painted glass, a base and a post at each end: the front gets depth. */
function addFront(face, s, w, { color, frame, glass, doors }, near) {
  const x = (px) => s + (px / 512 - 0.5) * w;
  const y = (py) => (1 - py / 512) * FLOOR;
  const post = (px, from, to, wide, depth, hex) => face.box(near, x(px), from, 0, wide, to - from, depth, hex, { top: null });
  for (const px of [12, 500]) post(px, 0, 2.84, 0.18, 0.16, color);
  for (const [left, top, width, height, panes] of glass) {
    const [a, c, low, high] = [x(left), x(left + width), y(top + height), y(top)];
    const middle = (a + c) / 2;
    if (low > 0.3) face.box(near, middle, 0, 0, c - a + 0.16, low - 0.06, 0.07, color, { top: null });
    if (low > 0.3) face.box(near, middle, low - 0.07, 0, c - a + 0.2, 0.08, 0.15, frame);
    face.box(near, middle, high - 0.01, 0, c - a + 0.16, 0.08, 0.1, frame, { bottom: true, top: null });
    for (let i = 0; i <= panes; i++) post(left + (width * i) / panes, low, high, i % panes ? 0.05 : 0.08, i % panes ? 0.07 : 0.1, frame);
  }
  for (const [left, top, width] of doors) {
    for (const px of [left - 4, left + width + 4]) post(px, 0, y(top), 0.08, 0.13, frame);
    face.box(near, (x(left) + x(left + width)) / 2, y(top), 0, x(left + width) - x(left) + 0.16, 0.08, 0.13, frame, { bottom: true, top: null });
    face.box(near, x(left + width - 21), y(300), 0, 0.03, 0.36, 0.07, 0xa39a82);
  }
}

/** A lamp on a bent arm over a sign. */
function addSignLamp(face, s, near) {
  face.box(near, s, 3.72, 0, 0.03, 0.03, 0.42, IRON, { bottom: true });
  const ring = (y, half, out) => [face.at(s - half, y, out - half), face.at(s + half, y, out - half), face.at(s + half, y, out + half), face.at(s - half, y, out + half)];
  near.hexa([...ring(3.53, 0.15, 0.46), ...ring(3.72, 0.04, 0.42)], IRON, { bottom: true });
}

/** From the wall out and down: straight, or round like a barrel. */
const AWNING_SHAPES = { straight: [[0.12, 2.82], [1.25, 2.24]], round: [[0.12, 2.82], [0.55, 2.78], [0.92, 2.64], [1.16, 2.44], [1.25, 2.22]] };
function addAwning(face, s, w, [dark, light], round, near) {
  const STRIPES = dark === light ? 1 : 9;
  const shape = AWNING_SHAPES[round ? 'round' : 'straight'];
  const [out0, y0] = shape[shape.length - 1];
  const step = w / STRIPES;
  for (let i = 0; i < STRIPES; i++) {
    const a = s - w / 2 + i * step;
    const hex = i % 2 ? light : dark;
    for (let k = 1; k < shape.length; k++) {
      const [[o1, h1], [o0, h0]] = [shape[k - 1], shape[k]];
      near.quad(face.at(a, h0, o0), face.at(a + step, h0, o0), face.at(a + step, h1, o1), face.at(a, h1, o1), hex);
      near.quad(face.at(a + step, h0 - 0.01, o0), face.at(a, h0 - 0.01, o0), face.at(a, h1 - 0.01, o1), face.at(a + step, h1 - 0.01, o1), 0x3a3733);
    }
    near.quad(face.at(a, y0 - 0.2, out0 + 0.01), face.at(a + step, y0 - 0.2, out0 + 0.01), face.at(a + step, y0, out0 + 0.01), face.at(a, y0, out0 + 0.01), hex);
  }
  for (const end of [-1, 1]) {
    const x = s + (end * w) / 2;
    const inner = face.at(x, y0, shape[0][0]);
    for (let k = 1; k < shape.length; k++) {
      const [q, r] = [face.at(x, shape[k][1], shape[k][0]), face.at(x, shape[k - 1][1], shape[k - 1][0])];
      if (end > 0) near.quad(q, inner, r, r, dark);
      else near.quad(inner, q, r, r, dark);
    }
  }
}

/** Soft shade on the ground along the foot of a wall. */
function contactStrip(decals, face) {
  const y = 0.02;
  const half = face.width / 2 + 0.5;
  decals.alpha = 0.95;
  decals.quad(face.at(half, y, 0), face.at(-half, y, 0), face.at(-half, y, 1.5), face.at(half, y, 1.5), 0xffffff, DECALS.edge);
  decals.alpha = 1;
}
