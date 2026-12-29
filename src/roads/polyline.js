/** Lines made of short straight pieces: the centre lines of roads. Points are { x, z }. */
import * as exact from '../core/exact-math.js';

/** Distance from the start of the line to each of its points. */
export function lengthsOf(points) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + exact.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return lengths;
}

/** Leave out points that lie closer than `tolerance` to the straight line between those kept. */
export function simplify(points, tolerance) {
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const walk = (from, to) => {
    const a = points[from];
    const b = points[to];
    const span = exact.hypot(b.x - a.x, b.z - a.z) || 1;
    let worst = tolerance;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const off = Math.abs((points[i].x - a.x) * (b.z - a.z) - (points[i].z - a.z) * (b.x - a.x)) / span;
      if (off > worst) [worst, at] = [off, i];
    }
    if (at < 0) return;
    keep[at] = true;
    walk(from, at);
    walk(at, to);
  };
  walk(0, points.length - 1);
  return points.filter((_, i) => keep[i]);
}

/**
 * A smooth curve through the knots, cut into one line for each pair of neighbours. Knots in a row give straight lines.
 * @returns {{ x: number, z: number }[][]}
 */
export function smoothThrough(knots, tolerance = 0.05) {
  const STEPS = 40;
  const mirrored = (a, b) => ({ x: 2 * a.x - b.x, z: 2 * a.z - b.z });
  const all = [mirrored(knots[0], knots[1]), ...knots, mirrored(knots[knots.length - 1], knots[knots.length - 2])];
  const pieces = [];
  for (let k = 1; k < all.length - 2; k++) {
    const [p0, p1, p2, p3] = [all[k - 1], all[k], all[k + 1], all[k + 2]];
    // Uneven gaps between knots: tangents scaled to the gap, or the curve overshoots after a short one.
    const gap = (a, b) => exact.hypot(b.x - a.x, b.z - a.z);
    const [d0, d1, d2] = [gap(p0, p1), gap(p1, p2), gap(p2, p3)];
    const tangent = (axis, a, b, c, before, after) => ((b[axis] - a[axis]) / before * after + (c[axis] - b[axis]) / after * before) / (before + after) * d1;
    const m1 = { x: tangent('x', p0, p1, p2, d0, d1), z: tangent('z', p0, p1, p2, d0, d1) };
    const m2 = { x: tangent('x', p1, p2, p3, d1, d2), z: tangent('z', p1, p2, p3, d1, d2) };
    const line = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const h1 = 2 * exact.cube(t) - 3 * exact.square(t) + 1;
      const h2 = exact.cube(t) - 2 * exact.square(t) + t;
      const h3 = -2 * exact.cube(t) + 3 * exact.square(t);
      const h4 = exact.cube(t) - exact.square(t);
      line.push({ x: h1 * p1.x + h2 * m1.x + h3 * p2.x + h4 * m2.x, z: h1 * p1.z + h2 * m1.z + h3 * p2.z + h4 * m2.z });
    }
    line[0] = { x: p1.x, z: p1.z };
    line[STEPS] = { x: p2.x, z: p2.z };
    pieces.push(simplify(line, tolerance));
  }
  return pieces;
}

/** The line moved sideways, to the right of its direction for a positive distance. */
export function offsetLine(points, distance) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[i];
    const c = points[Math.min(points.length - 1, i + 1)];
    let [ux, uz, vx, vz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
    const u = exact.hypot(ux, uz);
    const v = exact.hypot(vx, vz);
    if (u) [ux, uz] = [ux / u, uz / u];
    if (v) [vx, vz] = [vx / v, vz / v];
    const [sx, sz] = [ux + vx, uz + vz];
    const length = exact.hypot(sx, sz) || 1;
    const reach = distance / (u && v ? length / 2 : 1); // keeps the distance to both pieces at a bend
    out.push({ x: b.x - (sz / length) * reach, z: b.z + (sx / length) * reach });
  }
  return out;
}

/** Direction of the line at one end, pointing away from that end into the line. */
export function directionFrom(points, atStart) {
  const n = points.length;
  const [a, b] = atStart ? [points[0], points[1]] : [points[n - 1], points[n - 2]];
  const length = exact.hypot(b.x - a.x, b.z - a.z);
  return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}

/**
 * Point at a distance along a line, moved sideways to the right.
 * @param {{ points: any[], lengths: number[] }} path
 * @param {number} along
 * @param {number} [across]
 * @param {object} [out] reused by code that runs often
 * @returns {{ x: number, z: number, dirX: number, dirZ: number }}
 */
export function pointAlong({ points, lengths }, along, across = 0, out = {}) {
  let i = 1;
  while (i < points.length - 1 && lengths[i] < along) i += 1;
  const a = points[i - 1];
  const b = points[i];
  const span = lengths[i] - lengths[i - 1];
  out.dirX = (b.x - a.x) / span;
  out.dirZ = (b.z - a.z) / span;
  const t = along - lengths[i - 1];
  out.x = a.x + out.dirX * t - out.dirZ * across;
  out.z = a.z + out.dirZ * t + out.dirX * across;
  return out;
}

/**
 * Closest point on a line. `across` is the distance to the right of it, negative to the left.
 * @returns {{ x: number, z: number, dirX: number, dirZ: number, along: number, across: number, distance: number }}
 */
export function closestOn({ points, lengths }, x, z, out = {}) {
  out.distance = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const span = lengths[i] - lengths[i - 1];
    const dirX = (points[i].x - a.x) / span;
    const dirZ = (points[i].z - a.z) / span;
    const t = Math.max(0, Math.min(span, (x - a.x) * dirX + (z - a.z) * dirZ));
    const px = a.x + dirX * t;
    const pz = a.z + dirZ * t;
    const distance = exact.hypot(x - px, z - pz);
    if (distance >= out.distance) continue;
    out.distance = distance;
    out.x = px;
    out.z = pz;
    out.dirX = dirX;
    out.dirZ = dirZ;
    out.along = lengths[i - 1] + t;
    out.across = (z - pz) * dirX - (x - px) * dirZ;
  }
  return out;
}

/** The part of a line between two distances. */
export function cutLine(path, from, to) {
  const { points, lengths } = path;
  const at = (s) => { const p = pointAlong(path, s); return { x: p.x, z: p.z }; };
  const out = [at(from)];
  for (let i = 1; i < points.length - 1; i++) if (lengths[i] > from + 0.05 && lengths[i] < to - 0.05) out.push({ x: points[i].x, z: points[i].z });
  out.push(at(to));
  return out;
}

/** Smallest radius of the bends in a line, in metres; Infinity when it is straight. */
export function tightestRadius(points) {
  let least = Infinity;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const u = exact.hypot(b.x - a.x, b.z - a.z);
    const v = exact.hypot(c.x - b.x, c.z - b.z);
    const cross = ((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) / (u * v);
    const angle = exact.asin(Math.min(1, Math.abs(cross)));
    if (angle > 1e-3) least = Math.min(least, (u + v) / 2 / angle);
  }
  return least;
}

const REACH = 12; // metres a line may be carried on past its end to meet another

/** Where line p, near its end, meets line q, near its start: distances along both, just past an end where that is needed. */
export function meeting(p, q) {
  for (let i = p.points.length - 1; i > 0; i--) {
    const [a, b] = [p.points[i - 1], p.points[i]];
    for (let j = 1; j < q.points.length; j++) {
      const [c, d] = [q.points[j - 1], q.points[j]];
      const [ux, uz, vx, vz] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z];
      const cross = ux * vz - uz * vx;
      if (Math.abs(cross) < 1e-9) continue;
      const s = ((c.x - a.x) * vz - (c.z - a.z) * vx) / cross;
      const t = ((c.x - a.x) * uz - (c.z - a.z) * ux) / cross;
      const beyond = i === p.points.length - 1 ? REACH / exact.hypot(ux, uz) : 1e-9;
      const before = j === 1 ? REACH / exact.hypot(vx, vz) : 1e-9;
      if (s < -1e-9 || s > 1 + beyond || t < -before || t > 1 + 1e-9) continue;
      return [p.lengths[i - 1] + s * (p.lengths[i] - p.lengths[i - 1]), q.lengths[j - 1] + t * (q.lengths[j] - q.lengths[j - 1])];
    }
  }
  return null;
}
