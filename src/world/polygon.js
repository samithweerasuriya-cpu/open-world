/** Flat shapes: lists of { x, z }, turning right (clockwise on a map with north up), without repeating the first point. */
import * as exact from '../core/exact-math.js';

export function areaOf(points) {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) sum += points[j].x * points[i].z - points[i].x * points[j].z;
  return sum / 2;
}

export function boundsOf(points) {
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const { x, z } of points) {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.z0 = Math.min(box.z0, z);
    box.z1 = Math.max(box.z1, z);
  }
  return box;
}

export function centreOf(points) {
  let [x, z, sum] = [0, 0, 0];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const w = points[j].x * points[i].z - points[i].x * points[j].z;
    x += (points[j].x + points[i].x) * w;
    z += (points[j].z + points[i].z) * w;
    sum += w;
  }
  return { x: x / (3 * sum), z: z / (3 * sum) };
}

export function insidePolygon(points, x, z) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from a point to the outline. */
export function distanceToEdge(points, x, z) {
  let least = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j];
    const [dx, dz] = [points[i].x - a.x, points[i].z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    least = Math.min(least, exact.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return least;
}

const side = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);

/** True when two sides of the outline cross each other. */
export function crossesItself(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = [points[i], points[(i + 1) % n]];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = [points[j], points[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/**
 * Every side moved inward, side i (from point i to the next) by its own distance. Negative moves it outward.
 * For distances well under the length of a side.
 * @param {{ x: number, z: number }[]} points
 * @param {number | number[]} distance
 */
export function insetPolygon(points, distance) {
  const n = points.length;
  const of = typeof distance === 'number' ? () => distance : (i) => distance[i];
  return points.map((p, i) => {
    const a = points[(i + n - 1) % n];
    const b = points[(i + 1) % n];
    const u = exact.hypot(p.x - a.x, p.z - a.z) || 1;
    const v = exact.hypot(b.x - p.x, b.z - p.z) || 1;
    const [ux, uz, vx, vz] = [(p.x - a.x) / u, (p.z - a.z) / u, (b.x - p.x) / v, (b.z - p.z) / v];
    const [d, e] = [of((i + n - 1) % n), of(i)];
    const cross = ux * vz - uz * vx;
    if (Math.abs(cross) < 0.05) {
      const m = (d + e) / 2;
      return { x: p.x - ((uz + vz) / 2) * m, z: p.z + ((ux + vx) / 2) * m };
    }
    // Where the two moved lines cross.
    const [px, pz, qx, qz] = [p.x - uz * d, p.z + ux * d, p.x - vz * e, p.z + vx * e];
    const s = ((qx - px) * vz - (qz - pz) * vx) / cross;
    return { x: px + ux * s, z: pz + uz * s };
  });
}

/** Points without neighbours on the same spot. */
export const withoutRepeats = (points, least = 0.02) => points.filter((p, i) => {
  const before = points[(i + points.length - 1) % points.length];
  return exact.hypot(p.x - before.x, p.z - before.z) > least;
});

/**
 * Cut any shape into convex ones that fill it exactly: triangles first, then joined while the result stays convex.
 * @returns {{ x: number, z: number }[][]}
 */
export function convexPieces(points) {
  const ring = points.map((_, i) => i);
  const pieces = [];
  let guard = points.length * points.length;
  while (ring.length > 3 && guard-- > 0) {
    let best = -1;
    let bestScore = -Infinity;
    for (let k = 0; k < ring.length; k++) {
      const [a, b, c] = [ring[(k + ring.length - 1) % ring.length], ring[k], ring[(k + 1) % ring.length]];
      const [pa, pb, pc] = [points[a], points[b], points[c]];
      const area = side(pa, pb, pc);
      if (area <= 1e-7) continue;
      if (ring.some((i) => i !== a && i !== b && i !== c && side(pa, pb, points[i]) >= 0 && side(pb, pc, points[i]) >= 0 && side(pc, pa, points[i]) >= 0)) continue;
      const long = Math.max(exact.hypot(pb.x - pa.x, pb.z - pa.z), exact.hypot(pc.x - pb.x, pc.z - pb.z), exact.hypot(pa.x - pc.x, pa.z - pc.z));
      const score = area / (long * long); // stout triangles first
      if (score > bestScore) [best, bestScore] = [k, score];
    }
    if (best < 0) {
      // Points in one line: drop the flattest corner, nothing is lost.
      const flat = ring.findIndex((b, k) => Math.abs(side(points[ring[(k + ring.length - 1) % ring.length]], points[b], points[ring[(k + 1) % ring.length]])) < 1e-6);
      if (flat < 0) break;
      ring.splice(flat, 1);
      continue;
    }
    pieces.push([ring[(best + ring.length - 1) % ring.length], ring[best], ring[(best + 1) % ring.length]]);
    ring.splice(best, 1);
  }
  if (ring.length === 3) pieces.push([...ring]);

  const convexAt = (list, k) => side(points[list[(k + list.length - 1) % list.length]], points[list[k]], points[list[(k + 1) % list.length]]) >= -1e-9;
  let joined = true;
  while (joined) {
    joined = false;
    for (let i = 0; i < pieces.length && !joined; i++) {
      for (let j = i + 1; j < pieces.length && !joined; j++) {
        const [p, q] = [pieces[i], pieces[j]];
        for (let k = 0; k < p.length; k++) {
          const [a, b] = [p[k], p[(k + 1) % p.length]];
          const m = q.indexOf(b);
          if (m < 0 || q[(m + 1) % q.length] !== a) continue;
          // p without its side a-b, then q from a round to b.
          const list = [];
          for (let s = 1; s <= p.length; s++) list.push(p[(k + s) % p.length]);
          for (let s = 2; s < q.length; s++) list.push(q[(m + s) % q.length]);
          if (!list.every((_, s) => convexAt(list, s))) break;
          pieces[i] = list;
          pieces.splice(j, 1);
          joined = true;
          break;
        }
      }
    }
  }
  return pieces.map((list) => list.map((i) => points[i]));
}

/** The part of a convex shape on the right hand side of a line through a point; null when nothing is left. */
export function clipConvex(points, px, pz, dirX, dirZ) {
  const out = [];
  const depth = (p) => (p.z - pz) * dirX - (p.x - px) * dirZ;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const [da, db] = [depth(a), depth(b)];
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  const clean = withoutRepeats(out, 1e-4);
  return clean.length > 2 && Math.abs(areaOf(clean)) > 1e-3 ? clean : null;
}

/** The part of a convex shape inside a rectangle; the shape itself when it lies wholly inside. */
export function clipToRect(points, { x0, x1, z0, z1 }) {
  if (points.every((p) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1)) return points;
  let out = points;
  for (const [px, pz, dx, dz] of [[x0, z0, 1, 0], [x1, z0, 0, 1], [x1, z1, -1, 0], [x0, z1, 0, -1]]) {
    out = out && clipConvex(out, px, pz, dx, dz);
  }
  return out;
}

/** The part of a line inside a rectangle, as [from, to] in 0..1; null when it misses. */
export function clipSpan(a, b, { x0, x1, z0, z1 }) {
  let [from, to] = [0, 1];
  for (const [start, delta, low, high] of [[a.x, b.x - a.x, x0, x1], [a.z, b.z - a.z, z0, z1]]) {
    if (Math.abs(delta) < 1e-9) {
      if (start < low || start >= high) return null;
      continue;
    }
    const [p, q] = [(low - start) / delta, (high - start) / delta];
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return to - from > 1e-6 ? [from, to] : null;
}

/** The rectangle of any turn that fits a shape most closely: its long direction and size. */
export function fittedBox(points) {
  let best = null;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const span = exact.hypot(points[i].x - points[j].x, points[i].z - points[j].z);
    if (span < 3) continue;
    const [dx, dz] = [(points[i].x - points[j].x) / span, (points[i].z - points[j].z) / span];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      const u = p.x * dx + p.z * dz;
      const v = p.z * dx - p.x * dz;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (best && area >= best.area) continue;
    best = u1 - u0 >= v1 - v0
      ? { area, dirX: dx, dirZ: dz, from: u0, length: u1 - u0, width: v1 - v0 }
      : { area, dirX: -dz, dirZ: dx, from: v0, length: v1 - v0, width: u1 - u0 };
  }
  return best;
}
