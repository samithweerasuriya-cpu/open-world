import { VERGE } from '../config.js';
import { createRng } from '../core/rng.js';
import { CONTAINER_COLORS } from './plan-waterfront.js';

const STEEL_BLUE = 0x56687a;
const RAIL = 0x43505c;
const SHEET = [0xaaa79b, 0x9a9f9f, 0xa39c8c];
const PANEL = 3; // metres of one piece of fence, see fence() in props.js
const FROM_ROAD = 2.6;

/**
 * A gantry crane of real beams. Only its legs are solid. along: 'x' or 'z', the way its girders run.
 * u is along them, v across, h up.
 */
export function planCrane(add, x, y, z, along, { hex = STEEL_BLUE, front = 22, back = 14, high = 15 } = {}) {
  const at = (u, h, v) => (along === 'x' ? [x + u, y + h, z + v] : [x + v, y + h, z + u]);
  const beam = (a, b, thick, color = hex) => add.beam(at(...a), at(...b), thick, color);
  for (const u of [-7, 7]) {
    for (const v of [-4, 4]) {
      const [px, , pz] = at(u, 0, v);
      add.box(px, y, pz, 0.8, high, 0.8, 0, { hidden: true });
      add.box(px, y, pz, 1.3, 0.7, 1.3, 0x3a4249, { solid: false });
      beam([u, 0.3, v], [u * 0.8, high, v * 0.7], 0.8);
    }
    beam([u * 0.94, 5, -3.7], [u * 0.94, 5, 3.7], 0.55);
    beam([u * 0.94, 5, -3.7], [u * 0.8, high, 2.8], 0.28);
    beam([u * 0.94, 5, 3.7], [u * 0.8, high, -2.8], 0.28);
  }
  for (const v of [-2.6, 2.6]) {
    beam([-back, high + 0.4, v], [front, high + 0.4, v], 0.85);
    for (const h of [1.5, 2.1]) beam([-back, high + h, v * 1.25], [front, high + h, v * 1.25], 0.06, RAIL);
    for (let u = -back; u <= front; u += 3) beam([u, high + 0.8, v * 1.25], [u, high + 2.1, v * 1.25], 0.06, RAIL);
    // The tower over the legs, and the stays that carry both ends.
    beam([-4, high + 0.8, v], [2, high + 8.5, v * 0.3], 0.5);
    beam([7, high + 0.8, v], [2, high + 8.5, v * 0.3], 0.5);
    beam([2, high + 8.5, v * 0.3], [front - 3, high + 0.9, v], 0.16);
    beam([2, high + 8.5, v * 0.3], [-back + 2, high + 0.9, v], 0.16);
  }
  for (let u = -back; u <= front; u += 4) beam([u, high + 0.3, -2.6], [u, high + 0.3, 2.6], 0.4);
  beam([2, high + 8.6, -1.1], [2, high + 8.6, 1.1], 0.7);
  const box = (u, h, v, long, tall, wide, color, options = {}) => {
    const [px, py, pz] = at(u, h, v);
    add.box(px, py, pz, along === 'x' ? long : wide, tall, along === 'x' ? wide : long, color, { solid: false, bottom: true, ...options });
  };
  box(-back + 4, high + 0.85, 0, 5, 2.7, 3.6, 0xa7a79f, { top: 0x6d6f6c });
  for (const v of [-1.82, 1.82]) for (const u of [-1.2, 1.2]) box(-back + 4 + u, high + 1.9, v, 1.2, 0.9, 0.04, 0x2b3338);
  // The trolley with its spreader on four cables.
  const trolley = front - 9;
  box(trolley, high - 0.35, 0, 3, 0.7, 4.2, 0x3a4249);
  for (const u of [-1.2, 1.2]) for (const v of [-0.9, 0.9]) beam([trolley + u, high - 0.3, v], [trolley + u, 9, v], 0.05, 0x2c2e30);
  box(trolley, 8.55, 0, 6, 0.45, 2.3, 0xa4823a);
  // Stairs up one leg, back and forth.
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    const [from, to] = [(i * high) / steps, ((i + 1) * high) / steps];
    const [a, b] = i % 2 ? [9.6, 7] : [7, 9.6];
    for (const v of [4.4, 5.1]) beam([a, from, v], [b, to, v], 0.09, RAIL);
    for (const v of [4.4, 5.1]) beam([a, from + 1, v], [b, to + 1, v], 0.05, RAIL);
    box((b * 2 + (b > a ? 0.6 : -0.6)) / 2, to - 0.08, 4.75, 1.2, 0.08, 1.1, RAIL);
  }
}

/** A metal hall with a low gable, roller doors and small windows on the side `face` (1 towards +z, -1 towards -z). */
export function planShed(add, x, y, z, long, wide, face, hex) {
  const HIGH = 5.2;
  const wall = z + (face * wide) / 2;
  add.box(x, y, z, long, HIGH, wide, hex, { top: null, skin: 'shed' });
  add.box(x, y + HIGH, z, long + 0.7, 1.9, wide + 0.7, 0x74777a, { topZ: 0.5, skin: 'shed' });
  const doors = Math.max(1, Math.round(long / 9));
  for (let i = 0; i < doors; i++) {
    const s = x + ((i + 0.5) / doors - 0.5) * long;
    add.box(s, y, wall + face * 0.04, 3.9, 3.7, 0.08, 0x5e666a, { solid: false, skin: 'shed' });
    for (const side of [-2.05, 2.05]) add.box(s + side, y, wall + face * 0.1, 0.2, 3.8, 0.2, 0x4a4f50, { solid: false });
    add.box(s, y + 3.75, wall + face * 0.12, 4.4, 0.3, 0.3, 0x4a4f50, { solid: false, bottom: true });
    if (long / doors > 7) {
      add.box(s + long / doors / 2 - 0.9, y + 2.6, wall + face * 0.03, 1.5, 1, 0.08, 0x2b3338, { solid: false, bottom: true });
      add.box(s + long / doors / 2 - 0.9, y + 2.5, wall + face * 0.06, 1.7, 0.1, 0.16, 0x8b8c86, { solid: false, bottom: true });
    }
  }
}

/** Where the yards lie: in the corners between the roads east of the city, where the ground is still level. */
export function yardSpots({ outerRects }) {
  const road = outerRects[outerRects.length - 1];
  const x = road.x0 - 26;
  const [north, middle, south] = outerRects;
  return [
    { x, z: north.z1 + 21, side: -1, road: north.z1 },
    { x, z: middle.z0 - 21, side: 1, road: middle.z0 },
    { x, z: middle.z1 + 21, side: -1, road: middle.z1 },
    { x, z: south.z0 - 21, side: 1, road: south.z0 },
  ];
}

/** The ground behind the fences of those yards, as rectangles. */
export function yardAreas(network) {
  const beside = network.outerRects[network.outerRects.length - 1].x0;
  return yardSpots(network).map(({ x, side, road }) => {
    const [near, far] = [road - side * FROM_ROAD, road - side * VERGE.yard];
    return { x0: x - 55, x1: beside - FROM_ROAD, z0: Math.min(near, far), z1: Math.max(near, far) };
  });
}

/** Container yards with a crane, metal halls and wire fences along the harbour road. */
export function planHarbourRoad(seed, network, base, add) {
  const beside = network.outerRects[network.outerRects.length - 1].x0;
  yardSpots(network).forEach(({ x, z, side, road }, index) => {
    const rng = createRng(seed, 'yard', index);
    const busy = index === 1 || index === 2;
    // Containers in straight rows, away from the road that leads to the city.
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < (busy ? 3 : 2); row++) {
        const cx = x - 11 + column * 6.5;
        const cz = z - side * 1.5 + (row - 1) * 2.7;
        const y = base(cx, cz, 3);
        const stack = rng.int(1, 3);
        const hex = rng.pick(CONTAINER_COLORS);
        for (let k = 0; k < stack; k++) add.box(cx, y + k * 2.6, cz, 6.1, 2.55, 2.44, rng.chance(0.6) ? hex : rng.pick(CONTAINER_COLORS), { skin: 'container' });
      }
    }
    if (busy) planCrane(add, x - 1, base(x, z, 6), z - side * 1.5, 'x', { front: 17, back: 13 });
    const hallX = x - 40;
    planShed(add, hallX, base(hallX, z + side * 4, 9), z + side * 4, 26, 13, side, rng.pick(SHEET));
    // Fences: along the road to the city with a gate, and along the harbour road.
    const line = road - side * FROM_ROAD;
    for (let s = hallX - 14; s < beside - 6; s += PANEL) {
      const px = s + PANEL / 2;
      if (Math.abs(px - (hallX + 20)) < 4) continue;
      const y = base(px, line, 0.4) + 0.2;
      add.prop('fence', px, y, line, 0);
      add.prop('fenceWire', px, y, line, 0);
    }
    // Lamps on this side of the road; the yard across it has its own, set between them.
    for (let s = hallX - 8 + (side > 0 ? 14 : 0); s < beside - 8; s += 28) {
      const at = road - side * 1.1;
      add.prop('lamp', s, base(s, at, 0.3) + 0.25, at, side > 0 ? Math.PI : 0);
    }
    for (let s = 6; s < 40; s += PANEL) {
      const pz = road - side * (s + PANEL / 2);
      const y = base(beside - FROM_ROAD, pz, 0.4) + 0.2;
      add.prop('fence', beside - FROM_ROAD, y, pz, Math.PI / 2);
      add.prop('fenceWire', beside - FROM_ROAD, y, pz, Math.PI / 2);
    }
  });
}
