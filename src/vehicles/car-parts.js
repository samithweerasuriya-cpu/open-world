import * as THREE from 'three';
import { GeoBuilder } from '../world/geo-builder.js';
import { ARCH_STEPS, both } from './car-body.js';

export const DARK = 0x23282b;
export const BLACK = 0x111315;
export const CHROME = 0x9da3a5;
const WHITE = 0xffffff;
const SEAM = 0x0c0d0e;
const RUBBER = 0x1b1e20;
const PLASTIC = 0x33383a;
const SHELL = 0x878f92; // inside of a lamp, under clear glass
const DEEP = 0x34393b; // its shaded upper part
const REFLECTOR = 0xd9dedf;
const BULB = 0xfff4d2;
const ORANGE = 0xc97428;
const RED = 0x9c1f1c;
const BRIGHT_RED = 0xcf352c;
const mix = (a, b, t) => a + (b - a) * t;

/** A round disc that lies on the skin of an end. */
function disc(target, skin, end, d, y, radius, off, hex, sides = 10) {
  const at = skin.spot(end, d);
  const [x, , z] = skin.place(at, y, off);
  for (let i = 0; i < sides; i++) {
    const [a, b] = [(i / sides) * Math.PI * 2, ((i + 1) / sides) * Math.PI * 2];
    const p = [x - at.nz * Math.cos(a) * radius, y + Math.sin(a) * radius, z + at.nx * Math.cos(a) * radius];
    const q = [x - at.nz * Math.cos(b) * radius, y + Math.sin(b) * radius, z + at.nx * Math.cos(b) * radius];
    both(target, [x, y, z], q, p, p, hex);
  }
}

/** A dark band from side to side with round lamps in it. lamps: metres from the middle, radius, colours from the outside in. */
function mask(trim, skin, end, y0, y1, far, lamps) {
  const slim = (t) => 0.035 * t * t; // a little lower at its ends
  skin.patch(trim, end, 0, far, (t) => y0 + slim(t) * 0.4, (t) => y1 - slim(t), 0.005, BLACK, 10);
  for (const [d, radius, colors] of lamps) colors.forEach((hex, i) => disc(trim, skin, end, d, (y0 + y1) / 2 - 0.008, radius * [1, 0.84, 0.6, 0.26][i], 0.013 + i * 0.004, hex, 14));
}

/** A tall narrow housing at each corner with round lamps above each other, and a strip of another colour along its outer edge. lamps: colours from the outside in, from the top down. */
function tower(trim, skin, end, d0, d1, y0, y1, lamps, edge) {
  skin.patch(trim, end, d0, d1, y0, y1, 0.005, BLACK, 4);
  skin.patch(trim, end, d1 - 0.035, d1 - 0.012, y0 + 0.02, y1 - 0.02, 0.01, edge, 1);
  const high = (y1 - y0) / lamps.length;
  const radius = Math.min(high, d1 - d0 - 0.05) * 0.43;
  lamps.forEach((colors, k) => colors.forEach((hex, i) => disc(trim, skin, end, d0 + (d1 - d0 - 0.035) / 2, y1 - high * (k + 0.5), radius * [1, 0.84, 0.6, 0.26][i], 0.012 + i * 0.004, hex, 14)));
}

/** Four square lamps at each corner, each a step higher and smaller than the one inside it; the outermost is orange. colors: from the outside in */
function stairs(trim, skin, end, d0, d1, y0, y1, colors) {
  const wide = (d1 - d0) / 4;
  for (let i = 0; i < 4; i++) {
    const [x, half, high] = [d0 + wide * (i + 0.5), wide * 0.44, (y1 - y0) * (0.5 - i * 0.055)];
    const y = (y0 + y1) / 2 + i * 0.011;
    skin.patch(trim, end, x - half - 0.006, x + half + 0.006, y - high - 0.006, y + high + 0.006, 0.006, BLACK, 2);
    (i === 3 ? [ORANGE] : colors).forEach((hex, k) => {
      const size = [0.96, 0.8, 0.56, 0.24][k];
      skin.patch(trim, end, x - half * size, x + half * size, y - high * size, y + high * size, 0.011 + k * 0.004, hex, 2);
    });
  }
}

/** Lamps, grille, bumpers and everything else on the two ends. @returns {{ front: number[], back: number[] }} middle of the right lamps */
const FACE_LAMPS = { flat: [0.76, 0.115], round: [0.7, 0.06] };
/**
 * The front of the fire engine: a pale band, two lamps beside each other in a dark panel, a grille of upright bars. That of the ice cream van:
 * one large round lamp on each side in a bright ring, a rosy band that dips in the middle, and three short slots under it.
 */
function addFace(paint, trim, skin, face) {
  const lamp = (d, y, size) => {
    for (const [share, off, hex, down] of [[1.2, 0.012, CHROME, 0], [1, 0.016, DEEP, 0], [0.86, 0.019, 0x858e92, 0.08], [0.62, 0.022, REFLECTOR, 0.16], [0.26, 0.026, BULB, 0.04]]) disc(trim, skin, 'front', d, y - down * size, size * share, off, hex, 16);
  };
  const { shoulder, front } = skin;
  const top = shoulder(front);
  const [d, y] = FACE_LAMPS[face];
  if (face === 'flat') {
    skin.patch(trim, 'front', 0, 1.06, top - 0.135, top - 0.065, 0.006, 0xd8d5c8, 8);
    skin.patch(trim, 'front', 0, 1.0, y - 0.115, y + 0.115, 0.006, CHROME, 8);
    skin.patch(trim, 'front', 0, 0.985, y - 0.1, y + 0.1, 0.01, BLACK, 8);
    for (let i = 0; i < 7; i++) skin.patch(trim, 'front', 0.03 + i * 0.065, 0.055 + i * 0.065, y - 0.085, y + 0.085, 0.018, 0x8d9396, 1);
    lamp(d - 0.115, y, 0.068);
    lamp(d + 0.055, y, 0.068);
    skin.patch(trim, 'front', 0.92, 0.975, y - 0.07, y + 0.07, 0.016, ORANGE, 2);
    return;
  }
  const dip = (t) => top - 0.2 + 0.09 * t * t;
  skin.patch(trim, 'front', 0, 0.54, (t) => dip(t) - 0.02, (t) => dip(t) + 0.035, 0.007, 0xc98f93, 8);
  skin.patch(trim, 'front', 0, 0.54, (t) => dip(t) - 0.035, (t) => dip(t) - 0.02, 0.009, CHROME, 8);
  for (let i = 0; i < 3; i++) skin.patch(trim, 'front', 0, 0.36 - i * 0.05, y - 0.01 - i * 0.05, y + 0.014 - i * 0.05, 0.008, BLACK, 5);
  lamp(d, y, 0.115);
  disc(trim, skin, 'front', 0.95, y - 0.02, 0.04, 0.014, ORANGE, 10);
}

export function addEnds(paint, trim, skin, id) {
  const { style, sill, front, back } = skin;
  const boxy = id === 'offroader' || id === 'towtruck';
  const nose = skin.shoulder(front);
  const tail = skin.shoulder(back);
  const spots = {};
  const middleOf = (end, d, y) => {
    const [x, , z] = skin.place(skin.spot(end, d), y);
    return [x, y, z];
  };

  // Front lamps: a dark housing, two reflectors with a bulb, the orange part at the corner, a bright rim below.
  const [in0, out0] = { saloon: [0.42, 1.08], coupe: [0.34, 1.06], offroader: [0.72, 0.97], towtruck: [0.56, 0.96], rear: [0.5, 0.94], estate: [0.7, 0.95], wedge: [0.44, 0.94] }[id];
  const top = nose - (boxy ? 0.075 : id === 'coupe' ? 0.12 : 0.07);
  const foot = top - style.lamp;
  const plain = boxy || id === 'coupe';
  const lower = (t) => (plain ? foot : foot + 0.045 * (1 - t) ** 2 + 0.035 * t ** 3);
  const upper = (t) => (plain ? top : top - 0.02 * (1 - t) + 0.012 * t);

  const turn = in0 + (out0 - in0) * 0.8; // where the orange part begins
  const { face } = skin.body; // two of the trucks have one of their own
  if (face) addFace(paint, trim, skin, face);
  else if (id === 'rear') mask(trim, skin, 'front', foot, top, out0, [[0.58, 0.046, [DEEP, 0x858e92, REFLECTOR, BULB]], [0.73, 0.036, [DEEP, 0x858e92, REFLECTOR, BULB]], [0.855, 0.024, [ORANGE]]]);
  else if (id === 'wedge') stairs(trim, skin, 'front', in0, out0, foot, top, [DEEP, 0x858e92, REFLECTOR, BULB]);
  else if (id === 'estate') tower(trim, skin, 'front', in0, out0, foot, top, [[DEEP, 0x858e92, REFLECTOR, BULB], [DEEP, 0x858e92, REFLECTOR, BULB]], ORANGE);
  else {
    skin.patch(trim, 'front', in0 - 0.012, out0 + 0.012, (t) => lower(t) - 0.012, (t) => upper(t) + 0.012, 0.003, SEAM, 7);
    skin.patch(trim, 'front', in0, out0, lower, upper, 0.007, SHELL, 7);
    const share = (d) => (d - in0) / (out0 - in0);
    skin.patch(trim, 'front', turn, out0 - 0.01, (t) => lower(mix(0.8, 0.98, t)) + 0.01, (t) => upper(mix(0.8, 0.98, t)) - 0.01, 0.011, ORANGE, 3);
    skin.patch(trim, 'front', in0 + 0.015, turn - 0.01, (t) => lower(t * 0.78) + 0.006, (t) => lower(t * 0.78) + 0.016, 0.012, CHROME, 4);
    // Shade under the upper edge, then bowls: round on the saloon, square cells on the others, stacked on the off-roader.
    skin.patch(trim, 'front', in0 + 0.006, turn - 0.006, (t) => mix(lower(t * 0.78), upper(t * 0.78), 0.72), (t) => upper(t * 0.78) - 0.004, 0.009, DEEP, 4);
    // Every ring sits a little lower than the one around it: the dark crescent above makes a hollow of it.
    const bowl = (d0, d1, y0, y1) => {
      const [d, y] = [(d0 + d1) / 2, (y0 + y1) / 2];
      const [w, h] = [(d1 - d0) / 2, (y1 - y0) / 2];
      for (const [size, off, hex, down] of [[1, 0.012, DEEP, 0], [0.84, 0.015, 0x858e92, 0.1], [0.6, 0.018, REFLECTOR, 0.2], [0.26, 0.022, BULB, 0.06]]) skin.patch(trim, 'front', d - w * size, d + w * size, y - h * (size + down), y + h * (size - down), off, hex, 2);
    };
    if (id === 'saloon') {
      for (const d of [in0 + 0.135, in0 + 0.34]) {
        const y = (lower(share(d)) + upper(share(d))) / 2 + 0.002;
        for (const [size, off, hex, down] of [[0.058, 0.013, DEEP, 0], [0.049, 0.016, 0x858e92, 0.006], [0.036, 0.019, REFLECTOR, 0.012], [0.015, 0.023, BULB, 0.003]]) disc(trim, skin, 'front', d, y - down, size, off, hex, 14);
      }
    } else if (id === 'coupe') {
      for (let i = 0; i < 3; i++) bowl(mix(in0, turn, i / 3) + 0.012, mix(in0, turn, (i + 1) / 3) - 0.012, foot + 0.008, top - 0.008);
    } else if (id === 'offroader') {
      for (const [a, b] of [[0.03, 0.49], [0.53, 0.97]]) bowl(in0 + 0.014, turn - 0.012, mix(foot, top, a), mix(foot, top, b));
    } else bowl(in0 + 0.016, turn - 0.016, foot + 0.014, top - 0.014);
  }
  spots.front = face ? middleOf('front', ...FACE_LAMPS[face]) : middleOf('front', mix(in0, turn, 0.5), (top + foot) / 2);

  // Grille between them, with slats and a frame.
  // The coupe has one slot from lamp to lamp, the off-roader a bar in the colour of the car across its grille.
  const wide = { saloon: 0.34, coupe: 0.315, offroader: 0.66, towtruck: 0.5, rear: 0.4, estate: 0.6, wedge: 0.4 }[id];
  const [g0, g1] = id === 'estate' ? [foot, foot + 0.12] : id === 'coupe' ? [foot + 0.012, top - 0.012] : boxy ? [foot - 0.005, top] : [foot + 0.055, top - 0.03];
  const grille = !face && id !== 'rear' && id !== 'wedge'; // the engines of those breathe behind the doors
  if (grille) skin.patch(trim, 'front', 0, wide + 0.014, g0 - 0.014, (t) => g1 + 0.014 - 0.012 * t * t, 0.005, id === 'coupe' ? PLASTIC : CHROME, 5);
  if (grille) skin.patch(trim, 'front', 0, wide, g0, (t) => g1 - 0.012 * t * t, 0.009, BLACK, 5);
  const slats = { saloon: 3, coupe: 1, offroader: 5, towtruck: 3, rear: 0, estate: 2, wedge: 0 }[id];
  if (grille) for (let i = 1; i <= slats; i++) {
    const y = mix(g0, g1, i / (slats + 1));
    skin.patch(trim, 'front', 0, wide - 0.012, y - 0.004, y + 0.005, 0.016, 0x4a5053, 4);
  }
  if (id === 'offroader') skin.patch(paint, 'front', 0, wide + 0.02, mix(g0, g1, 0.38), mix(g0, g1, 0.62), 0.03, WHITE, 5);
  if (id === 'towtruck' && !face) for (const d of [0.12, 0.27]) skin.patch(trim, 'front', d - 0.006, d + 0.006, g0, g1, 0.018, 0x4a5053, 1);

  // Bumpers: on the cars part of the body, with a gap above, air intake and fog lamps; dark plastic on the other two.
  const line = foot - (boxy ? 0.05 : 0.03);
  if (boxy) {
    for (const [end, y1] of [['front', line - 0.005], ['back', sill + 0.23]]) {
      const far = end === 'front' ? skin.style.front[0] * 0.3 + 1.0 : skin.W / 2 + 0.06;
      skin.patch(trim, end, 0, far, sill - 0.03, sill + 0.03, 0.045, PLASTIC, 8);
      skin.patch(trim, end, 0, far, sill + 0.03, y1 - 0.02, 0.06, PLASTIC, 8);
      cap(trim, skin, end, far, y1 - 0.02, 0.06, 0.012, 0x3d4346);
      skin.patch(trim, end, 0, 0.4, y1 - 0.075, y1 - 0.045, 0.063, BLACK, 3);
    }
    disc(trim, skin, 'front', 0.66, sill + 0.13, 0.05, 0.066, REFLECTOR, 10);
    disc(trim, skin, 'front', 0.66, sill + 0.13, 0.025, 0.07, BULB, 8);
  } else {
    skin.patch(trim, 'front', wide + 0.06, 1.16, (t) => mix(line, foot - 0.012, t) - 0.004, (t) => mix(line, foot - 0.012, t) + 0.003, 0.003, SEAM, 7);
    skin.patch(trim, 'front', 0, id === 'coupe' ? 0.5 : 0.44, sill + 0.045, (t) => sill + 0.135 - 0.02 * t, 0.004, BLACK, 6);
    skin.patch(trim, 'front', 0, id === 'coupe' ? 0.49 : 0.43, sill + 0.085, sill + 0.092, 0.01, PLASTIC, 5);
    skin.patch(trim, 'front', 0.56, 0.78, sill + 0.05, (t) => sill + 0.13 - 0.02 * t, 0.004, BLACK, 3);
    disc(trim, skin, 'front', 0.66, sill + 0.088, 0.033, 0.014, REFLECTOR, 10);
    skin.patch(trim, 'front', 0, 0.95, sill - 0.022, sill + 0.016, -0.03, BLACK, 8);
    skin.patch(trim, 'back', 0, 1.02, sill - 0.022, sill + 0.075, 0.004, PLASTIC, 8);
  }

  // Rear lamps: red, with a brighter round lamp for the brake, a white and an orange field.
  if (boxy) {
    const [d0, d1] = id === 'offroader' ? [0.74, 0.96] : [0.8, 1.04];
    const [y0, y1] = id === 'offroader' ? [tail - 0.42, tail - 0.07] : [tail - 0.36, tail - 0.12];
    skin.patch(trim, 'back', d0 - 0.01, d1 + 0.01, y0 - 0.01, y1 + 0.01, 0.004, SEAM, 3);
    skin.patch(trim, 'back', d0, d1, mix(y0, y1, 0.54), y1, 0.01, RED, 3);
    skin.patch(trim, 'back', d0 + 0.02, d1 - 0.03, mix(y0, y1, 0.62), y1 - 0.02, 0.013, BRIGHT_RED, 3);
    skin.patch(trim, 'back', d0, d1, mix(y0, y1, 0.28), mix(y0, y1, 0.51), 0.01, ORANGE, 3);
    skin.patch(trim, 'back', d0, d1, y0, mix(y0, y1, 0.25), 0.01, 0xc9cccb, 3);
    spots.back = middleOf('back', (d0 + d1) / 2, (y0 + y1) / 2);
  } else {
    const [d0, d1] = { coupe: [0.3, 1.02], rear: [0.5, 0.92], estate: [0.82, 1.0], wedge: [0.48, 0.94] }[id] ?? [0.48, 1.06];
    const y1 = tail - 0.075;
    const y0 = y1 - ({ coupe: 0.085, rear: 0.13, estate: 0.43, wedge: 0.1 }[id] ?? 0.15);
    const under = (t) => y0 + (id === 'coupe' ? 0 : 0.045) * (1 - t) ** 2;
    if (id === 'rear') mask(trim, skin, 'back', y0, y1, d1, [[0.56, 0.048, [0x6e1512, BRIGHT_RED, 0xe0574a]], [0.71, 0.048, [0x6e1512, BRIGHT_RED, 0xe0574a]], [0.84, 0.03, [ORANGE]], [0.44, 0.03, [0xc9cccb]]]);
    else if (id === 'wedge') {
      skin.patch(trim, 'back', 0, 0.4, y1 - 0.05, y1 - 0.022, 0.006, BLACK, 5);
      stairs(trim, skin, 'back', d0, d1, y0, y1, [0x6e1512, BRIGHT_RED, 0xe0574a]);
    }
    else if (id === 'estate') tower(trim, skin, 'back', d0, d1, y0, y1, [[0x6e1512, BRIGHT_RED, 0xe0574a], [0x6e1512, BRIGHT_RED, 0xe0574a], [0x858e92, 0xc9cccb]], ORANGE);
    else {
      skin.patch(trim, 'back', d0 - 0.01, d1 + 0.012, (t) => under(t) - 0.01, y1 + 0.01, 0.003, SEAM, 7);
      skin.patch(trim, 'back', d0, d1, under, y1, 0.008, RED, 7);
      skin.patch(trim, 'back', d0 + 0.012, d0 + 0.13, (t) => under(t * 0.2) + 0.014, y1 - 0.03, 0.012, 0xc9cccb, 2);
      skin.patch(trim, 'back', d1 - 0.17, d1 - 0.01, (t) => under(0.72 + t * 0.26) + 0.014, y1 - (id === 'coupe' ? 0.02 : 0.075), 0.012, ORANGE, 3);
      if (id === 'coupe') for (let i = 0; i < 3; i++) skin.patch(trim, 'back', d0 + 0.155 + i * 0.13, d0 + 0.265 + i * 0.13, y0 + 0.014, y1 - 0.014, 0.013, BRIGHT_RED, 2);
      else for (const [size, off, hex] of [[0.056, 0.012, 0x6e1512], [0.046, 0.015, BRIGHT_RED], [0.02, 0.018, 0xe0574a]]) disc(trim, skin, 'back', d0 + 0.225, (under(0.38) + y1) / 2, size, off, hex, 12);
    }
    // The lid of the boot down to the bumper, with a strip above the plate.
    const gap = tail - style.lamp - 0.12;
    skin.patch(trim, 'back', 0, 1.16, gap - 0.034, gap - 0.027, 0.003, SEAM, 8);
    if (id !== 'rear' && id !== 'wedge') skin.patch(trim, 'back', 0, 0.3, y1 - 0.045, y1 - 0.02, 0.012, id === 'coupe' ? PLASTIC : CHROME, 3);
    spots.back = middleOf('back', (d0 + d1) / 2, (y0 + y1) / 2);
  }
  return spots;
}

/** Upper side of a bumper that stands out from the skin. */
function cap(target, skin, end, far, y, from, to, hex) {
  const CUTS = 8;
  for (let i = 0; i < CUTS; i++) {
    const [p, q] = [skin.spot(end, (far * i) / CUTS), skin.spot(end, (far * (i + 1)) / CUTS)];
    const [a, b, c, d] = [skin.place(q, y, from), skin.place(p, y, from), skin.place(p, y + 0.022, to), skin.place(q, y + 0.022, to)];
    if (end === 'front') both(target, a, b, c, d, hex);
    else both(target, b, a, d, c, hex);
  }
}

/** Doors, handles, mirrors, skirts and shut lines. handle: where doorPoint has the front one. */
export function addSides(paint, trim, skin, id, handle) {
  const { c, belt, wheel, sill, style, arch } = skin;
  const boxy = id === 'offroader' || id === 'towtruck';
  const first = c.z0 + 0.12;
  const last = handle[2] + 0.13;
  const seam = (z, from = skin.low(z) + 0.03) => {
    const y1 = belt - 0.03;
    skin.strip(trim, z - 0.005, z + 0.005, Math.max(from, skin.low(z) + 0.01), y1, 0.005, SEAM, 5);
  };
  seam(first);
  seam(last);
  const ends = [handle];
  if (style.doors > 1) {
    const second = Math.min(c.z1 - 0.12, wheel.back - arch * 0.8);
    seam(second);
    ends.push([handle[0], handle[1], second - 0.13]);
  }
  const foot = style.doors > 1 ? wheel.back - arch - 0.01 : last;
  // Not across the front wheel, where the door lies over it.
  const parts = first < wheel.front + arch ? [[first, Math.min(foot, wheel.front - arch)], [wheel.front + arch, foot]] : [[first, foot]];
  for (const [a, b] of parts) if (b > a) skin.strip(trim, a, b, sill + 0.062, sill + 0.069, 0.003, SEAM);
  for (const [, y, z] of ends) {
    // A dark hollow behind a grip that stands off the panel.
    skin.strip(trim, z - 0.085, z + 0.075, y - 0.026, y + 0.03, 0.003, SEAM);
    const out = skin.side(z, y);
    for (const side of [-1, 1]) (boxy ? trim : paint).box(side * (out[0] + 0.019), y - 0.013, z - 0.005, 0.02, 0.028, 0.18, boxy ? BLACK : WHITE, { bottom: true, topX: 0.014, topZ: 0.17 });
  }
  // A strip that takes knocks, a dark skirt, and the filler flap.
  const [from, to] = [wheel.front + arch + 0.04, wheel.back - arch - 0.04];
  if (boxy) {
    skin.strip(trim, from, to, sill + 0.17, sill + 0.24, 0.012, PLASTIC);
    skin.strip(trim, from - 0.03, to + 0.03, sill - 0.04, sill + 0.05, 0.02, PLASTIC, 2);
    for (const at of [wheel.front, wheel.back]) arc(trim, skin, at, arch, 0.055, 0.014, PLASTIC);
  } else {
    if (id === 'estate') skin.strip(trim, from + 0.02, to - 0.02, sill + 0.1, sill + 0.118, 0.007, CHROME);
    if (id === 'saloon') skin.strip(trim, from + 0.02, to - 0.02, sill + 0.215, sill + 0.245, 0.007, PLASTIC);
    skin.strip(trim, from - 0.03, to + 0.03, sill - 0.022, sill + 0.022, 0.004, BLACK);
  }
  // Mirrors: a rounded shell in the colour of the car on a short foot, its glass facing back.
  const [mx, my, mz] = [skin.side(c.z0 + 0.4, belt - 0.03)[0] + 0.1, belt + 0.03, c.z0 + 0.36];
  const tall = boxy ? 0.2 : 0.13;
  const shell = new GeoBuilder();
  const rows = [[0, 0.8, 0.75], [0.25, 1, 1], [0.75, 1, 1], [1, 0.78, 0.7]];
  const ring = ([h, w, deep]) => [[-0.1 * w, 0.05], [0.1 * w, 0.05], [0.09 * w, -0.02 * deep], [0.03 * w, -0.055 * deep], [-0.06 * w, -0.05 * deep]].map(([x, z]) => [mx + x, my + h * tall, mz + z]);
  for (let r = 0; r + 1 < rows.length; r++) {
    const [a, b] = [ring(rows[r]), ring(rows[r + 1])];
    for (let k = 1; k < 5; k++) both(shell, a[k], a[(k + 1) % 5], b[(k + 1) % 5], b[k], WHITE);
  }
  for (const [r, up] of [[0, false], [3, true]]) {
    const p = ring(rows[r]);
    for (let k = 1; k + 1 < 5; k++) both(shell, p[0], p[up ? k : k + 1], p[up ? k + 1 : k], p[up ? k + 1 : k], WHITE);
  }
  paint.merge(shell);
  const [g0, g1] = [mz + 0.052, tall];
  both(trim, [mx - 0.085, my + 0.012, g0], [mx + 0.085, my + 0.012, g0], [mx + 0.08, my + g1 - 0.012, g0], [mx - 0.08, my + g1 - 0.012, g0], 0x8c979c);
  for (const side of [-1, 1]) trim.box(side * (mx - 0.1), my - 0.015, mz, 0.13, 0.05, 0.055, BLACK, { bottom: true });
}

/** A lip round a wheel arch, on the corners of the skin and straight down to the sill at both ends. */
function arc(target, skin, at, arch, wide, off, hex) {
  const STEPS = ARCH_STEPS;
  const point = (k, r) => {
    const a = (k / STEPS) * Math.PI;
    const y = Math.max(skin.sill, skin.hub + Math.sin(a) * r);
    return skin.side(at - Math.cos(a) * r, y, off);
  };
  for (let k = 0; k < STEPS; k++) both(target, point(k + 1, arch - 0.004), point(k, arch - 0.004), point(k, arch + wide), point(k + 1, arch + wide), hex);
  if (skin.hub < skin.sill + 0.001) return;
  const low = (r) => skin.side(at + r, skin.sill, off);
  both(target, low(arch - 0.004), point(STEPS, arch - 0.004), point(STEPS, arch + wide), low(arch + wide), hex);
  both(target, point(0, arch - 0.004), low(0.004 - arch), low(-arch - wide), point(0, arch + wide), hex);
}

/** Bonnet and boot lines, cowl, wipers' trough, exhaust, aerial and what only one type has. */
export function addTop(paint, trim, skin, id) {
  const { c, belt, middle, style, W, back, front, H, wheel } = skin;
  const height = (x, z) => {
    const edge = skin.side(z, skin.shoulder(z))[0];
    const f = Math.min(1, Math.abs(x) / edge);
    const bulge = skin.bulge(z);
    return mix(skin.shoulder(z), middle(z) + bulge * (1 - f * f), skin.inland(edge, f)) + 0.006;
  };
  /** Thin line over the bonnet from one point to another, on both sides. Thinner, and it breaks into dots. */
  const line = (x0, z0, x1, z1, wide = 0.011, hex = SEAM, cuts = 12) => {
    const [dx, dz] = [x1 - x0, z1 - z0];
    const long = Math.hypot(dx, dz);
    const [nx, nz] = [(-dz / long) * wide * 0.5, (dx / long) * wide * 0.5];
    const p = (t, s) => {
      const [x, z] = [x0 + dx * t + nx * s, z0 + dz * t + nz * s];
      return [x, height(x, z), z];
    };
    for (let i = 0; i < cuts; i++) {
      const [t, u] = [i / cuts, (i + 1) / cuts];
      const face = [p(t, -1), p(u, -1), p(u, 1), p(t, 1)];
      const up = (face[1][2] - face[0][2]) * (face[2][0] - face[0][0]) - (face[1][0] - face[0][0]) * (face[2][2] - face[0][2]) > 0;
      both(trim, ...(up ? face : face.reverse()), hex);
    }
  };
  const w = W / 2;
  const lip = front + (id === 'coupe' ? 0.3 : id === 'saloon' ? 0.27 : 0.2);
  const [rear, fore] = id === 'coupe' ? [0.62, 0.6] : [0.8, 0.74]; // inside the high wings
  line(w * rear, c.z0 - 0.1, w * fore, lip + 0.12);
  line(0, lip - 0.05, w * 0.4, lip - 0.01);
  line(w * 0.4, lip - 0.01, w * fore, lip + 0.12);
  line(0, c.z0 - 0.09, w * rear, c.z0 - 0.1, 0.012);
  if (back - c.z1 > 0.4 && id !== 'towtruck') {
    // The gap across lies under the foot of the window: as a line it is so thin from behind that it flickers.
    line(w * 0.72, c.z1 + 0.02, w * 0.74, back - 0.2);
  }
  trim.box(0, belt - 0.02, c.z0 - 0.01, c.width - 0.06, 0.028, 0.07, BLACK); // the trough in front of the windscreen
  if (id !== 'towtruck') {
    const pipe = new GeoBuilder();
    pipe.prism(0, 0, 0, 0.034, 0.034, 0.16, 8, 0x8b9092, { top: BLACK });
    pipe.transform(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(W * 0.27, -H / 2 + 0.01, back - 0.13));
    trim.merge(pipe);
  }
  trim.box(-c.topWidth * 0.36, belt + c.height + 0.05, c.t1 - 0.12, 0.01, 0.3, 0.01, BLACK, { shiftZ: 0.12 });
  if (id === 'coupe') {
    // A low spoiler that grows out of the boot.
    const z = back - 0.17;
    const h = belt + 0.028;
    for (const [x0, x1] of [[0, 0.35], [0.35, 0.72]]) {
      const drop = (x) => (x > 0.7 ? 0.035 : 0);
      const p = (x, y, dz) => [x, h + y - drop(x), z + dz];
      both(paint, p(x1, -0.01, -0.12), p(x0, -0.01, -0.12), p(x0, 0.045, 0.05), p(x1, 0.045, 0.05), WHITE);
      both(paint, p(x0, -0.05, 0.075), p(x1, -0.05, 0.075), p(x1, 0.045, 0.05), p(x0, 0.045, 0.05), WHITE);
    }
  }
  if (id === 'rear') {
    // Slots over the engine, wider towards the back, and one at each side behind the door.
    for (let i = 0; i < 5; i++) {
      const z = c.z1 + 0.07 + i * 0.055;
      line(0, z, 0.3 + i * 0.02, z, 0.026, BLACK, 6);
    }
    for (let i = 0; i < 3; i++) skin.strip(trim, wheel.back - skin.arch - 0.2 + i * 0.045, wheel.back - skin.arch - 0.175 + i * 0.045, belt - 0.2, belt - 0.07, 0.004, BLACK);
  }
  if (id === 'wedge') {
    // Slots over the engine up to the flap, and a deep opening behind each door.
    for (let i = 0; i < 7; i++) line(0, c.z1 + 0.08 + i * 0.085, 0.5 - i * 0.02, c.z1 + 0.08 + i * 0.085, 0.04, BLACK, 6);
    const z = wheel.back - skin.arch;
    skin.strip(trim, z - 0.2, z - 0.05, belt - 0.3, belt - 0.06, 0.004, BLACK);
  }
  if (id === 'estate') {
    beam(trim, [0, -H / 2 + 0.02, back - 0.3], [0, skin.body.hitch[0] - 0.05, skin.body.hitch[1]], 0.055, DARK);
    trim.box(0, skin.body.hitch[0] - 0.05, skin.body.hitch[1], 0.06, 0.08, 0.06, CHROME, { topX: 0.04, topZ: 0.04 });
  }
  if (id === 'offroader') addSpareAndRack(trim, skin);
}

function addSpareAndRack(trim, { c, belt, back }) {
  const spare = new GeoBuilder();
  spare.prism(0, -0.12, 0, 0.35, 0.37, 0.05, 20, RUBBER);
  spare.prism(0, -0.07, 0, 0.37, 0.37, 0.12, 20, RUBBER);
  spare.prism(0, 0.05, 0, 0.37, 0.33, 0.05, 20, RUBBER);
  spare.smooth(50);
  spare.prism(0, 0.1, 0, 0.225, 0.2, 0.012, 16, 0x7d8386);
  spare.prism(0, 0.112, 0, 0.07, 0.06, 0.03, 8, 0x9aa0a2);
  for (let i = 0; i < 6; i++) spare.box(Math.cos((i / 6) * Math.PI * 2) * 0.15, 0.106, Math.sin((i / 6) * Math.PI * 2) * 0.15, 0.05, 0.012, 0.05, 0x25282a);
  spare.transform(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.1, back + 0.13));
  trim.merge(spare);
  const top = belt + c.height;
  const tw = c.topWidth / 2;
  const long = (c.t1 - c.t0) * 0.84;
  const middle = (c.t0 + c.t1) / 2;
  for (const side of [-1, 1]) {
    trim.box(side * tw * 0.84, top + 0.1, middle, 0.035, 0.03, long, DARK, { bottom: true, topX: 0.02 });
    for (const t of [-0.46, 0, 0.46]) trim.box(side * tw * 0.84, top + 0.02, middle + t * long, 0.04, 0.09, 0.06, DARK);
  }
  for (let i = 0; i < 4; i++) trim.box(0, top + 0.105, mix(c.t0 + 0.3, c.t1 - 0.3, i / 3), tw * 1.68, 0.02, 0.04, DARK, { bottom: true });
}

/** The high body of the fire engine: lockers with shutters, a pale band, a ladder and hoses on its roof, lights, and the cannon behind the cab. */
export function addPump(paint, trim, skin, { deck: [z0, z1, high], cannon }) {
  const { c, belt, W, wheel, arch } = skin;
  const [half, top, middle, long] = [W / 2 - 0.05, belt + high, (z0 + z1) / 2, z1 - z0];
  paint.box(0, belt - 0.02, middle, half * 2, high + 0.02, long, WHITE, { topX: half * 2 - 0.08, topZ: long - 0.06 });
  trim.box(0, belt - 0.3, c.z1 + 0.1, W * 0.8, 0.34, 0.24, BLACK);
  for (const side of [-1, 1]) {
    const flat = (z, y, wide, tall, hex, out = 0.012) => trim.box(side * half, y, z, out * 2, tall, wide, hex, { bottom: true });
    flat(middle, belt + 0.02, long - 0.02, 0.09, 0xd8d5c8);
    for (const [a, b] of [[z0 + 0.1, wheel.back - arch * 0.75], [wheel.back - arch * 0.7, wheel.back + arch * 0.7], [wheel.back + arch * 0.75, z1 - 0.1]]) {
      flat((a + b) / 2, belt + 0.17, b - a, high - 0.3, 0x7b8183, 0.008);
      for (let y = belt + 0.23; y < top - 0.17; y += 0.075) flat((a + b) / 2, y, b - a - 0.03, 0.012, 0x565c5f, 0.014);
      flat((a + b) / 2, belt + 0.185, 0.22, 0.025, 0x24282a, 0.022);
    }
    beam(trim, [side * 0.27 - 0.42, top + 0.12, z0 + 0.5], [side * 0.27 - 0.42, top + 0.12, z1 + 0.12], 0.055, 0x9aa0a2);
    trim.box(side * (half - 0.25), top - 0.1, z1 + 0.005, 0.22, 0.06, 0.02, 0xbd2d23, { bottom: true });
  }
  for (let i = 0; i < 8; i++) trim.box(-0.42, top + 0.1, z0 + 0.62 + (i * (long - 0.7)) / 7, 0.54, 0.035, 0.035, 0x9aa0a2, { bottom: true });
  trim.box(0.5, top - 0.02, middle + 0.3, 0.7, 0.09, long * 0.66, 0x544e3c, { topX: 0.62 });
  trim.box(0, belt + 0.14, z1 + 0.005, 1.3, high - 0.34, 0.02, 0x7b8183, { bottom: true });
  // The cannon stands on the front edge of the roof and looks over the cab.
  const [, y, z] = cannon;
  trim.box(0, top - 0.02, z0 + 0.36, 0.3, y - top - 0.02, 0.3, 0x3c4144, { topX: 0.18, topZ: 0.18 });
  beam(trim, [0, y - 0.05, z0 + 0.5], [0, y, z - 0.5], 0.11, 0x8b9092);
  beam(trim, [0, y - 0.01, z - 0.5], [0, y, z - 0.62], 0.16, BLACK);
  const roof = belt + c.height;
  trim.box(0, roof, (c.t0 + c.t1) / 2, 1.34, 0.05, 0.24, 0x2a2e30);
  for (const side of [-1, 1]) trim.box(side * 0.44, roof + 0.05, (c.t0 + c.t1) / 2, 0.42, 0.11, 0.2, 0xd98a24, { topX: 0.38, topZ: 0.14 });
}

/** The cone on the roof: a wafer and two scoops. */
export function addCone(target, y, z, sides = 12, scoops = 2) {
  target.box(0, y - 0.01, z, 0.34, 0.07, 0.34, 0x8b9092);
  target.prism(0, y + 0.05, z, 0.06, 0.2, 0.42, sides, 0xb48a4e);
  target.prism(0, y + 0.47, z, 0.235, 0.235, 0.035, sides, 0xa1783f);
  for (const [up, r, hex] of [[0.5, 0.23, 0xc98f93], [0.7, 0.17, 0xe4dcc6]].slice(0, scoops)) {
    target.prism(0, y + up, z, r * 0.92, r, 0.09, sides, hex);
    target.prism(0, y + up + 0.09, z, r, r * 0.72, 0.1, sides, hex);
    target.prism(0, y + up + 0.19, z, r * 0.72, r * 0.2, 0.06, sides, hex);
  }
}

/** The high body of the ice cream van: a hatch on the side of the pavement with a counter and a striped awning, a band, dots like sprinkles, the cone. */
export function addStall(paint, trim, skin, { deck: [z0, z1, high] }) {
  const { belt, W, wheel, arch } = skin;
  const [half, top, middle, long] = [W / 2 - 0.05, belt + high, (z0 + z1) / 2, z1 - z0];
  const [MINT, ROSE, CREAM] = [0x7fa79a, 0xc98f93, 0xe4dcc6];
  paint.box(0, belt - 0.02, middle, half * 2, high + 0.02, long, WHITE, { topX: half * 2 - 0.14, topZ: long - 0.1 });
  const lean = (y) => half - 0.07 * ((y - belt) / high);
  const flat = (side, z, y, wide, tall, hex, out = 0.012) => trim.box(side * (lean(y + tall / 2) - 0.02), y, z, 0.04 + out * 2, tall, wide, hex, { bottom: true });
  for (const side of [-1, 1]) {
    flat(side, middle, belt + 0.04, long - 0.03, 0.13, MINT, 0.008);
    flat(side, middle, belt + 0.19, long - 0.03, 0.03, ROSE, 0.008);
    for (let i = 0; i < 9; i++) flat(side, z0 + 0.16 + (i * (long - 0.32)) / 8, belt + 0.075 + (i % 2) * 0.03, 0.05, 0.05, i % 3 ? CREAM : ROSE, 0.013);
  }
  // The hatch, on the right.
  const [a, b] = [z0 + 0.42, z1 - 0.36];
  flat(1, (a + b) / 2, belt + 0.36, b - a + 0.08, 0.6, 0x9aa0a2, 0.006);
  flat(1, (a + b) / 2, belt + 0.4, b - a, 0.52, 0x23282a, 0.012);
  for (let i = 0; i < 4; i++) flat(1, a + 0.24 + i * ((b - a - 0.48) / 3), belt + 0.4, 0.1, 0.17 + (i % 2) * 0.05, [ROSE, CREAM, MINT, 0xb48a4e][i], 0.016);
  trim.box(half + 0.08, belt + 0.33, (a + b) / 2, 0.26, 0.035, b - a + 0.1, 0xa9aeae, { bottom: true });
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const [s0, s1] = [mix(a - 0.06, b + 0.06, i / stripes), mix(a - 0.06, b + 0.06, (i + 1) / stripes)];
    const [y0, y1, x0, x1] = [belt + 0.86, belt + 1.03, half - 0.06, half + 0.42];
    trim.hexa([[x0, y1 - 0.02, s0], [x1, y0 - 0.02, s0], [x1, y0 - 0.02, s1], [x0, y1 - 0.02, s1], [x0, y1, s0], [x1, y0, s0], [x1, y0, s1], [x0, y1, s1]], i % 2 ? CREAM : ROSE, { bottom: true });
  }
  // Left: a board with what there is; behind: a door with a window.
  flat(-1, middle, belt + 0.4, long * 0.6, 0.5, CREAM);
  for (let i = 0; i < 4; i++) for (const [up, wide] of [[0.12, 0.1], [0.28, 0.06]]) flat(-1, middle - long * 0.22 + i * long * 0.147, belt + 0.4 + up, wide, 0.11, [ROSE, MINT, 0xb48a4e, 0x8a5a48][i], 0.018);
  trim.box(0, belt + 0.06, z1 - 0.012, 0.95, high - 0.2, 0.03, 0xbdb59f, { bottom: true, shiftZ: -0.03 });
  trim.box(0, belt + 0.62, z1 - 0.03, 0.62, 0.34, 0.05, 0x2a3134, { bottom: true });
  for (const side of [-1, 1]) trim.box(side * (half - 0.2), top - 0.13, z1 - 0.035, 0.16, 0.06, 0.03, 0xbd2d23, { bottom: true });
  for (const side of [-1, 1]) trim.prism(side * 0.42, top - 0.01, z0 + 0.4, 0.05, 0.14, 0.2, 10, 0x7b8183); // horns of the chime
  trim.box(0, top - 0.02, z1 - 0.6, 0.6, 0.12, 0.5, 0x9aa0a2, { topX: 0.52, topZ: 0.42 });
  addCone(trim, top, z0 + 0.45);
}

/** The sweeper: a hopper that slopes to the back, a hose over it, a lamp, a wide mouth between the wheels, and two round brushes in front. */
export function addHopper(paint, trim, skin, { deck: [z0, z1, high], brushes: [across, ahead], clearance }) {
  const { c, belt, W } = skin;
  const [half, top, middle, long] = [W / 2 - 0.05, belt + high, (z0 + z1) / 2, z1 - z0];
  paint.box(0, belt - 0.02, middle, half * 2, high + 0.02, long, WHITE, { topX: half * 2 - 0.36, topZ: long - 0.44, shiftZ: -0.2 });
  for (const side of [-1, 1]) {
    for (const z of [z0 + 0.36, z1 - 0.7]) trim.box(side * (half - 0.075), belt + 0.06, z, 0.05, high - 0.16, 0.07, 0x6d3a1c, { shiftX: -side * 0.14, bottom: true });
    trim.box(side * (half + 0.004), belt + 0.01, middle, 0.02, 0.1, long - 0.04, 0xd8d5c8, { bottom: true });
    for (let i = 0; i < 6; i++) trim.box(side * (half + 0.012), belt + 0.01, z0 + 0.2 + i * ((long - 0.4) / 5), 0.012, 0.1, 0.15, 0xb03a26, { bottom: true });
  }
  for (let i = 0; i < 5; i++) trim.box(0, belt + 0.1 + i * 0.075, z1 + 0.004 - (0.42 * (0.12 + i * 0.075)) / high, 1.1, 0.045, 0.03, 0x24282a, { bottom: true });
  // The hose, from the mouth up behind the cab and over the hopper.
  const hose = [[0.62, belt - 0.1, z0 + 0.02], [0.62, top + 0.06, z0 + 0.06], [0.5, top + 0.2, z0 + 0.3], [0.12, top + 0.2, z0 + 0.62], [0, top - 0.04, z0 + 0.84]];
  for (let i = 0; i + 1 < hose.length; i++) beam(trim, hose[i], hose[i + 1], 0.2, i % 2 ? 0x2b2f31 : 0x34393b);
  const roof = belt + c.height;
  trim.prism(0, roof + 0.03, (c.t0 + c.t1) / 2, 0.1, 0.09, 0.05, 10, BLACK);
  trim.prism(0, roof + 0.08, (c.t0 + c.t1) / 2, 0.075, 0.06, 0.12, 10, 0xd98a24);
  trim.box(0, -belt - clearance + 0.07, 0, W * 0.8, 0.26, 0.5, 0x24282a, { bottom: true });
  for (const side of [-1, 1]) {
    const [x, z, y] = [side * across, ahead, -belt - clearance + 0.05];
    trim.prism(x, y, z, 0.36, 0.2, 0.17, 16, 0x9a8347, { top: 0x4a4e50 });
    trim.prism(x, y + 0.17, z, 0.2, 0.2, 0.05, 12, 0x4a4e50);
    trim.prism(x, y + 0.22, z, 0.07, 0.07, 0.12, 8, 0x24282a);
    beam(trim, [x, y + 0.3, z], [side * 0.5, -belt + 0.14, z + 0.5], 0.07, 0x4a4e50);
  }
}

/** The harbour tractor: a push bar in front, steps, a tall pipe, a deck with the turning plate, guard rails behind the cab, a hitch and a lamp on the roof. */
export function addRig(paint, trim, skin, { rig: [plate, up], hitch: [hookY, hookZ], clearance }) {
  const { c, belt, W, front, back } = skin;
  const [IRON, YELLOW] = [0x2b3032, 0xd8a53a];
  trim.box(0, belt - 0.005, (c.z1 + back) / 2, W * 0.86, 0.05, back - c.z1 - 0.16, 0x3c4144);
  for (let i = 0; i < 5; i++) trim.box(0, belt + 0.045, c.z1 + 0.3 + i * 0.13, W * 0.5, 0.02, 0.05, 0x53595b, { bottom: true });
  trim.prism(0, belt + 0.04, plate, 0.6, 0.6, up - 0.06, 16, IRON);
  trim.prism(0, belt + up - 0.02, plate, 0.66, 0.6, 0.07, 16, 0x555c5e);
  trim.box(0, belt + up + 0.045, plate + 0.34, 0.14, 0.02, 0.6, BLACK, { bottom: true });
  // The bar that pushes: two plates with rubber, on arms.
  const low = -belt - clearance + 0.34;
  trim.box(0, low, front - 0.13, W * 0.94, 0.4, 0.14, IRON, { bottom: true });
  for (const s of [-1, 1]) {
    trim.box(s * W * 0.3, low + 0.04, front - 0.22, W * 0.24, 0.32, 0.08, BLACK, { bottom: true });
    trim.box(s * W * 0.3, low + 0.1, front, 0.16, 0.3, 0.3, 0x3c4144, { bottom: true });
  }
  for (let i = -3; i <= 3; i++) trim.box(i * 0.3, low + 0.405, front - 0.13, 0.15, 0.03, 0.145, i % 2 ? BLACK : YELLOW, { bottom: true });
  // Rail behind the cab, with the hoses.
  const z = c.z1 + 0.12;
  for (const s of [-1, 1]) trim.box(s * 0.7, belt, z, 0.06, 1.0, 0.06, YELLOW);
  for (const h of [0.5, 0.97]) trim.box(0, belt + h, z, 1.46, 0.05, 0.05, YELLOW, { bottom: true });
  for (const [x, hex] of [[-0.12, 0x8c3326], [0, 0x24282a], [0.12, 0x31586b]]) beam(trim, [x, belt + 0.5, z + 0.02], [x * 1.6, belt + up, plate - 0.5], 0.032, hex);
  // Pipe with a cap, and the steps to the door.
  trim.prism(0.94, belt - 0.02, c.z1 + 0.02, 0.085, 0.085, 1.5, 10, 0x7d8386);
  trim.prism(0.94, belt + 0.25, c.z1 + 0.02, 0.12, 0.12, 0.72, 10, 0x4a4f51);
  for (const s of [-1, 1]) for (const h of [0.14, 0.46]) trim.box(s * (W / 2 + 0.03), -belt - clearance + h + 0.16, -0.46, 0.14, 0.04, 0.42, 0x555c5e, { bottom: true });
  beam(trim, [0, hookY + 0.05, back - 0.2], [0, hookY, hookZ], 0.11, IRON);
  trim.prism(0, hookY - 0.07, hookZ, 0.085, 0.085, 0.16, 10, 0x7d8386);
  for (let i = -3; i <= 3; i++) trim.box(i * 0.28, belt - 0.2, back + 0.012, 0.14, 0.14, 0.02, i % 2 ? BLACK : YELLOW, { bottom: true });
  const roof = belt + c.height;
  trim.prism(0.3, roof + 0.02, (c.t0 + c.t1) / 2, 0.1, 0.09, 0.05, 10, BLACK);
  trim.prism(0.3, roof + 0.07, (c.t0 + c.t1) / 2, 0.075, 0.06, 0.13, 10, 0xd98a24);
  for (const s of [-1, 1]) trim.box(s * 0.5, roof + 0.02, c.t1 - 0.1, 0.2, 0.13, 0.1, IRON);
}

/** The cage of the buggy: pipes over the seats, stays to the back, and a sheet of iron for a roof. @param {number} detail 2 near, 1 far, 0 at the horizon */
export function addCage(target, skin, detail = 2) {
  const { c, belt, back } = skin;
  const [PIPE, thick] = [0x3f4548, detail === 2 ? 0.055 : 0.075];
  const [bw, tw, top] = [c.width / 2, c.topWidth / 2, belt + c.height];
  const pipe = (a, b) => beam(target, a, b, thick, PIPE);
  for (const s of [-1, 1]) {
    pipe([s * bw, belt - 0.04, c.z0], [s * tw, top, c.t0]);
    pipe([s * bw, belt - 0.04, c.z1], [s * tw, top, c.t1]);
    pipe([s * tw, top, c.t0 - 0.02], [s * tw, top, c.t1 + 0.02]);
    if (detail) pipe([s * tw, top - 0.02, c.t1], [s * bw * 0.72, belt, back - 0.24]);
  }
  for (const z of [c.t0, c.t1]) pipe([-tw, top, z], [tw, top, z]);
  target.box(0, top + 0.03, mix(c.t0, c.t1, 0.55), tw * 1.9, 0.025, (c.t1 - c.t0) * 0.82, 0x7c5541, { bottom: true });
  if (detail < 2) return;
  pipe([-bw, belt, c.z1], [tw, top, c.t1]);
  for (let i = 0; i < 7; i++) target.box(0, top + 0.055, mix(c.t0, c.t1, 0.2 + i * 0.115), tw * 1.86, 0.014, 0.05, 0x8d6549, { topZ: 0.02 });
}

/** What the buggy is made of: panels of other cars, a bar with two lamps, the bare engine and its pipes. @returns {{ front: number[], back: number[] }} middle of the right lamps */
export function addScrap(paint, trim, skin) {
  const { c, belt, W, wheel, sill, back, front, arch } = skin;
  const [STEEL, DARKER, RUSTY] = [0x8b9092, 0x24282a, 0x7c5541];
  // A panel that came from elsewhere, riveted on.
  skin.strip(trim, c.z0 + 1.22, wheel.back - arch - 0.05, sill + 0.06, belt - 0.05, 0.008, 0x4c6a6c, 2);
  skin.patch(trim, 'front', 0, 0.36, belt - 0.26, belt - 0.1, 0.012, DARKER, 4);
  for (let i = 0; i < 4; i++) skin.patch(trim, 'front', 0, 0.34, belt - 0.245 + i * 0.036, belt - 0.232 + i * 0.036, 0.02, STEEL, 3);
  trim.box(0.22, belt + 0.05, mix(front, c.z0, 0.62), 0.5, 0.012, 0.42, 0x877e6b, { bottom: true });
  for (const x of [0.01, 0.43]) for (const z of [-0.17, 0.17]) trim.box(x, belt + 0.06, mix(front, c.z0, 0.62) + z, 0.03, 0.012, 0.03, DARKER);
  // Bar in front, and the lamps on top of it.
  const [y0, y1, z] = [sill + 0.02, belt + 0.16, front - 0.06];
  for (const s of [-1, 1]) {
    beam(trim, [s * 0.4, y0, z + 0.05], [s * 0.4, y1, z + 0.02], 0.055, 0x3f4548);
    beam(trim, [s * 0.4, y1 - 0.01, z + 0.02], [s * 0.46, belt + 0.03, z + 0.62], 0.05, 0x3f4548);
    const lamp = new GeoBuilder();
    lamp.prism(0, 0, 0, 0.07, 0.105, 0.09, 12, DARKER);
    lamp.prism(0, 0.09, 0, 0.105, 0.105, 0.02, 12, STEEL);
    lamp.prism(0, 0.11, 0, 0.088, 0.07, 0.012, 12, REFLECTOR);
    lamp.prism(0, 0.122, 0, 0.034, 0.03, 0.006, 8, BULB);
    trim.merge(lamp.transform(new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(s * 0.45, y1 + 0.09, z + 0.24)));
  }
  for (const y of [y0 + 0.06, y1]) beam(trim, [-0.56, y, z + 0.03], [0.56, y, z + 0.03], 0.055, 0x3f4548);
  // The engine lies open behind the seats.
  const e = (c.z1 + back) / 2 - 0.02;
  trim.box(0, belt - 0.05, e, 0.62, 0.2, 0.56, 0x5a5f60, { topX: 0.44, bottom: true });
  for (const s of [-1, 1]) {
    for (const dz of [-0.16, 0.1]) trim.box(s * 0.3, belt - 0.02, e + dz, 0.2, 0.17, 0.19, STEEL, { shiftX: s * 0.05 });
    beam(trim, [s * 0.36, belt + 0.04, e + 0.2], [s * 0.42, belt + 0.02, back - 0.02], 0.07, RUSTY);
    beam(trim, [s * 0.42, belt + 0.02, back - 0.04], [s * 0.42, belt + 0.36, back + 0.03], 0.075, RUSTY);
    skin.patch(trim, 'back', 0.56, 0.72, belt - 0.2, belt - 0.09, 0.014, 0xbd2d23, 2);
    skin.patch(trim, 'back', 0.73, 0.79, belt - 0.2, belt - 0.09, 0.014, ORANGE, 1);
  }
  trim.prism(0, belt + 0.15, e, 0.08, 0.08, 0.09, 10, STEEL);
  trim.prism(0, belt + 0.24, e, 0.17, 0.17, 0.09, 14, DARKER);
  trim.prism(0, belt + 0.33, e, 0.17, 0.12, 0.02, 14, 0xb03a26);
  paint.box(0, belt - 0.03, c.z1 + 0.05, W * 0.62, 0.07, 0.05, WHITE);
  return { front: [0.45, y1 + 0.09, z + 0.11], back: skin.place(skin.spot('back', 0.64), belt - 0.145).map((v, i) => (i === 1 ? belt - 0.145 : v)) };
}

/** Tool boxes, deck, headboard, boom with its winch, and the light bar. */
export function addDeck(paint, trim, skin, [tipY, tipZ]) {
  const { c, belt, W, back, wheel, arch } = skin;
  const STEEL = 0x565c5f;
  const BOOM = 0x24282a;
  const from = c.z1 + 0.14;
  const long = back - from;
  trim.box(0, belt + 0.01, (from + back) / 2, W * 0.82, 0.045, long - 0.06, 0x3c4144);
  // Rails with rounded tops, in the colour of the truck.
  for (const side of [-1, 1]) {
    paint.box(side * (W / 2 - 0.16), belt - 0.02, (from + back) / 2, 0.16, 0.13, long - 0.08, WHITE, { topX: 0.1, topZ: long - 0.14 });
    trim.box(side * 0.74, belt + 0.02, from + 0.05, 0.08, c.height + 0.02, 0.08, STEEL);
  }
  // Lids of the boxes in front of and behind the wheel.
  for (const [z0, z1] of [[from + 0.02, wheel.back - arch - 0.14], [wheel.back + arch + 0.14, back - 0.14]]) {
    if (z1 - z0 < 0.2) continue;
    const [y0, y1] = [belt - 0.5, belt - 0.1];
    for (const [a, b, d, e] of [[z0, z1, y0, y0 + 0.008], [z0, z1, y1 - 0.008, y1], [z0, z0 + 0.008, y0, y1], [z1 - 0.008, z1, y0, y1]]) skin.strip(trim, a, b, d, e, 0.004, SEAM, e - d > 0.1 ? 4 : 1);
    skin.strip(trim, (z0 + z1) / 2 - 0.05, (z0 + z1) / 2 + 0.05, y1 - 0.1, y1 - 0.055, 0.012, CHROME);
  }
  skin.strip(trim, c.z1 + 0.05, c.z1 + 0.07, belt - 0.62, belt - 0.03, 0.003, SEAM, 5); // the gap between cab and boxes
  for (const up of [0.2, 0.5, 0.98]) trim.box(0, belt + c.height * up, from + 0.05, 1.48, 0.06, 0.05, STEEL, { bottom: true });
  for (let i = -3; i <= 3; i++) trim.box(i * 0.17, belt + c.height * 0.5, from + 0.05, 0.02, c.height * 0.48, 0.02, STEEL);
  // A strong boom: two beams that meet at the tip, a cross piece, and the rams that hold it up.
  const foot = back - 1.95;
  for (const side of [-1, 1]) {
    beam(trim, [side * 0.34, belt + 0.1, foot], [side * 0.05, tipY - 0.05, tipZ - 0.08], 0.13, BOOM);
    beam(trim, [side * 0.36, belt + 0.03, foot + 0.95], [side * 0.2, mix(belt, tipY, 0.5) - 0.03, mix(foot, tipZ, 0.5)], 0.075, CHROME);
    trim.box(side * 0.34, belt + 0.02, foot, 0.2, 0.2, 0.3, STEEL, { topZ: 0.16 });
  }
  beam(trim, [-0.24, mix(belt, tipY, 0.45), mix(foot, tipZ, 0.42)], [0.24, mix(belt, tipY, 0.45), mix(foot, tipZ, 0.42)], 0.08, BOOM);
  const roll = (radius, wide, x, y, z, hex, sides = 12) => {
    const drum = new GeoBuilder();
    drum.prism(0, -wide / 2, 0, radius, radius, wide, sides, hex);
    trim.merge(drum.transform(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, y, z)));
  };
  trim.box(0, belt + 0.03, from + 0.5, 0.66, 0.14, 0.42, DARK, { topZ: 0.34 }); // the winch
  roll(0.12, 0.44, 0, belt + 0.27, from + 0.5, 0x7d8386);
  for (const side of [-1, 1]) roll(0.17, 0.04, side * 0.24, belt + 0.27, from + 0.5, BOOM);
  beam(trim, [0, belt + 0.38, from + 0.55], [0, tipY + 0.02, tipZ - 0.02], 0.018, 0x8b9194); // its cable
  roll(0.085, 0.09, 0, tipY - 0.04, tipZ, STEEL);
  trim.box(0, -belt + 0.13, back + 0.12, W * 0.66, 0.1, 0.2, DARK, { bottom: true }); // the step
  for (const side of [-1, 1]) roll(0.05, 0.03, side * 0.55, belt + 0.12, back - 0.06, 0xb03028, 8);
  // Light bar with a foot and three fields.
  const roof = belt + c.height + 0.06;
  const middle = (c.t0 + c.t1) / 2;
  trim.box(0, roof, middle, 1.14, 0.035, 0.24, BLACK, { topZ: 0.2 });
  for (const side of [-1, 1]) trim.box(side * 0.36, roof + 0.035, middle, 0.36, 0.1, 0.19, 0xe08a22, { topX: 0.33, topZ: 0.12 });
  trim.box(0, roof + 0.035, middle, 0.34, 0.075, 0.17, 0xc9cdcd, { topZ: 0.12 });
}

/** A square bar from one point to another. */
export function beam(target, from, to, size, hex) {
  const bar = new GeoBuilder();
  const a = new THREE.Vector3(...from);
  const way = new THREE.Vector3(...to).sub(a);
  bar.box(0, 0, 0, size, way.length(), size, hex, { bottom: true });
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
  target.merge(bar.transform(new THREE.Matrix4().compose(a, turn, new THREE.Vector3(1, 1, 1))));
}

/** Rims by type: how many spokes, how wide at the hub and at the rim, and their colour. */
const RIMS = {
  saloon: { spokes: 5, hub: 0.2, rim: 0.2, hex: 0x8b9193, tyre: 0.63 },
  coupe: { spokes: 5, hub: 0.17, rim: 0.23, hex: 0x92989a, tyre: 0.67 },
  estate: { spokes: 7, hub: 0.15, rim: 0.25, hex: 0x888e8f, tyre: 0.63 },
  wedge: { spokes: 6, hub: 0.12, rim: 0.3, hex: 0x6f7577, tyre: 0.7 },
  rear: { spokes: 10, hub: 0.1, rim: 0.12, hex: 0x868c8d, tyre: 0.66 },
  offroader: { spokes: 6, hub: 0.2, rim: 0.2, hex: 0x7c8385, tyre: 0.56 },
  towtruck: { spokes: 8, hub: 0.17, rim: 0.17, hex: 0x8f9493, tyre: 0.6 },
  bike: { spokes: 10, hub: 0.1, rim: 0.09, hex: 0x8b9193, tyre: 0.76 },
  roadster: { spokes: 12, hub: 0.19, rim: 0.18, hex: 0xc5b997, tyre: 0.4 },
  buggy: { spokes: 5, hub: 0.24, rim: 0.2, hex: 0x8d8466, tyre: 0.5 },
  icecream: { spokes: 10, hub: 0.12, rim: 0.12, hex: 0x9da2a0, tyre: 0.64 },
  hauler: { spokes: 8, hub: 0.2, rim: 0.2, hex: 0xb9b4a4, tyre: 0.58 },
  sweeper: { spokes: 6, hub: 0.2, rim: 0.18, hex: 0x8f9493, tyre: 0.58 },
  firetruck: { spokes: 8, hub: 0.17, rim: 0.17, hex: 0x9a9f9e, tyre: 0.6 },
  patrol: { spokes: 8, hub: 0.24, rim: 0.24, hex: 0x4c5254, tyre: 0.6 },
};

/**
 * Unit wheel: radius 1, width 1, axle along x, outside +x. A tyre with side walls, a rim with a lip and depth, and spokes.
 * @param {string} id car type @param {boolean} [twin] a second tyre inside the first, and a rim that lies deep
 */
export function buildWheelGeometry(id = 'saloon', twin = false) {
  const g = new GeoBuilder();
  const SIDES = 32;
  const { spokes, hub, rim, hex, tyre } = RIMS[id];
  const ring = (profile) => {
    const point = ([y, r], k) => [Math.cos((k / SIDES) * Math.PI * 2) * r, y, Math.sin((k / SIDES) * Math.PI * 2) * r];
    for (let i = 0; i + 1 < profile.length; i++) {
      for (let k = 0; k < SIDES; k++) g.quad(point(profile[i], k + 1), point(profile[i], k), point(profile[i + 1], k), point(profile[i + 1], k + 1), profile[i + 1][2]);
    }
  };
  const [SIDE, TREAD, EDGE] = [0x24272a, 0x121415, 0x191b1d];
  const deep = twin ? -0.25 : 0.12;
  const wall = [[0.36, 1, TREAD], [0.445, 0.965, EDGE], [0.49, 0.91, EDGE], [0.515, 0.82, SIDE], [0.505, tyre + 0.07, SIDE], [0.46, tyre + 0.015, EDGE], [0.47, tyre, hex], [0.42, tyre - 0.045, hex], [deep, tyre - 0.09, 0x5d6365]];
  ring(twin ? [[-0.02, 0.9, EDGE], [0.08, 1, EDGE], ...wall] : [[-0.5, 0.62, EDGE], [-0.48, 0.9, EDGE], [-0.36, 1, EDGE], ...wall]);
  if (twin) ring([[-1.05, 0.62, EDGE], [-1.03, 0.9, EDGE], [-0.93, 1, EDGE], [-0.25, 1, TREAD], [-0.13, 0.92, EDGE], [-0.13, 0.6, EDGE]]);
  g.smooth(38);
  g.prism(0, deep - 0.02, 0, tyre - 0.08, tyre - 0.08, 0.02, SIDES, 0x25292b, {}); // brake and dark behind the spokes
  g.prism(0, deep, 0, tyre * 0.62, tyre * 0.62, 0.03, 16, 0x53595b, {});
  const face = twin ? 0.02 : 0.34;
  g.prism(0, deep, 0, 0.17, 0.14, face - deep + 0.05, 10, hex);
  g.prism(0, face + 0.05, 0, 0.075, 0.06, 0.02, 8, 0x4a4f51);
  for (let i = 0; i < spokes; i++) {
    const spoke = new GeoBuilder();
    // From the hub outwards, a little lower at the rim, with sloping flanks.
    const [r0, r1] = [0.1, tyre - 0.05];
    const p = (r, y, w) => [[r, y, -w], [r, y, w]];
    const [a, b] = [p(r0, face + 0.03, hub * 0.5), p(r1, face + 0.06, rim * 0.5)];
    const [c, d] = [p(r0, face - 0.14, hub * 0.66), p(r1, face - 0.16, rim * 0.62)];
    spoke.quad(a[1], b[1], b[0], a[0], hex);
    spoke.quad(c[1], d[1], b[1], a[1], 0x5c6264);
    spoke.quad(d[0], c[0], a[0], b[0], 0x5c6264);
    g.merge(spoke.transform(new THREE.Matrix4().makeRotationY((i / spokes) * Math.PI * 2)));
  }
  return g.transform(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)).build();
}
