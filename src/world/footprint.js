/**
 * Ground plans of buildings: four corners that turn right, [-x-z, +x-z, +x+z, -x+z] for a plain box.
 * A tier with `quad` has its own corners; one without is a box of sx by sz.
 */

/** @returns {{ x: number, z: number }[]} */
export function cornersOf(b, t) {
  if (t.quad) return t.quad;
  const [x, z, hx, hz] = [b.x + t.ox, b.z + t.oz, t.sx / 2, t.sz / 2];
  return [{ x: x - hx, z: z - hz }, { x: x + hx, z: z - hz }, { x: x + hx, z: z + hz }, { x: x - hx, z: z + hz }];
}

/** A place inside four corners: u and v run from 0 to 1 along the first side and across from it. */
export function insideCorners([a, b, c, d], u, v) {
  const near = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  const far = { x: d.x + (c.x - d.x) * u, z: d.z + (c.z - d.z) * u };
  return { x: near.x + (far.x - near.x) * v, z: near.z + (far.z - near.z) * v };
}

export const partOf = (quad, u0, u1, v0, v1) => [insideCorners(quad, u0, v0), insideCorners(quad, u1, v0), insideCorners(quad, u1, v1), insideCorners(quad, u0, v1)];

/** Which corners a wall runs between, left to right from outside. 0 north, 1 south, 2 east, 3 west of a plain box. */
export const WALL_ENDS = [[1, 0], [3, 2], [2, 1], [0, 3]];
