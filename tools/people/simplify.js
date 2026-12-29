/**
 * Fewer triangles by collapsing edges, cheapest first (quadric error). Vertices keep their own texture place and
 * weights, because an edge always collapses onto one of its two ends. A seam only shrinks along itself.
 * @param {{ position: Float32Array, uv: Float32Array, index: ArrayLike<number> }} mesh vertices split along seams
 * @param {number} wanted triangles
 * @param {(vertex: number) => number} [worth] above 1 keeps detail, at the face for example
 * @returns {Uint32Array} a new index
 */
export function simplify({ position, index }, wanted, worth = () => 1) {
  const count = position.length / 3;
  // Vertices in the same place are one point with several wedges.
  const point = new Uint32Array(count);
  const places = new Map();
  const wedges = [];
  for (let i = 0; i < count; i++) {
    const key = `${position[i * 3].toFixed(4)},${position[i * 3 + 1].toFixed(4)},${position[i * 3 + 2].toFixed(4)}`;
    if (!places.has(key)) {
      places.set(key, wedges.length);
      wedges.push([]);
    }
    point[i] = places.get(key);
    wedges[point[i]].push(i);
  }
  const at = wedges.map(([i]) => [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]]);
  const weight = wedges.map(([i]) => worth(i));
  const quadrics = at.map(() => new Float64Array(10));
  const faces = [];
  const around = at.map(() => new Set());
  const normalOf = (a, b, c) => {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const add = (q, [a, b, c], d, w) => {
    [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d].forEach((v, i) => (q[i] += v * w));
  };
  for (let t = 0; t < index.length; t += 3) {
    const face = [index[t], index[t + 1], index[t + 2]];
    const p = face.map((v) => point[v]);
    if (p[0] === p[1] || p[1] === p[2] || p[2] === p[0]) continue;
    const n = normalOf(at[p[0]], at[p[1]], at[p[2]]);
    const area = Math.hypot(...n);
    if (area < 1e-12) continue;
    const unit = n.map((v) => v / area);
    const d = -(unit[0] * at[p[0]][0] + unit[1] * at[p[0]][1] + unit[2] * at[p[0]][2]);
    for (const v of p) add(quadrics[v], unit, d, area);
    faces.push(face);
    for (const v of p) around[v].add(faces.length - 1);
  }
  // Open edges and seams hold their line.
  const edges = new Map();
  faces.forEach((face, f) => {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [point[face[k]], point[face[(k + 1) % 3]]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push(f);
    }
  });
  const border = new Set();
  for (const [key, list] of edges) {
    if (list.length % 2 === 0) continue; // four: cloth drawn from both sides
    const [a, b] = key.split(',').map(Number);
    border.add(a).add(b);
    const face = faces[list[0]].map((v) => point[v]);
    const n = normalOf(...face.map((v) => at[v]));
    const e = at[b].map((v, i) => v - at[a][i]);
    const side = normalOf([0, 0, 0], e, n);
    const l = Math.hypot(...side) || 1;
    const unit = side.map((v) => v / l);
    const d = -(unit[0] * at[a][0] + unit[1] * at[a][1] + unit[2] * at[a][2]);
    for (const v of [a, b]) add(quadrics[v], unit, d, 4 * (e[0] ** 2 + e[1] ** 2 + e[2] ** 2));
  }
  const error = (q, [x, y, z]) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  let loose = false; // when nothing careful is left: seams may smear, which nobody sees from far
  const parts = (p) => new Set([...around[p]].flatMap((f) => faces[f].filter((v) => point[v] === p)));
  /** Where each wedge of `from` goes at `to`, or null if the seam would tear. */
  const pairing = (from, to) => {
    const pairs = new Map();
    for (const f of around[from]) {
      const a = faces[f].find((v) => point[v] === from);
      const b = faces[f].find((v) => point[v] === to);
      if (b === undefined) continue;
      if (!loose && pairs.has(a) && pairs.get(a) !== b) return null;
      if (!pairs.has(a)) pairs.set(a, b);
    }
    for (const wedge of parts(from)) {
      if (pairs.has(wedge)) continue;
      if (!loose) return null;
      pairs.set(wedge, wedges[to][0]);
    }
    return pairs;
  };
  const cost = (from, to) => {
    if (!loose && border.has(from) && !border.has(to)) return Infinity;
    const q = quadrics[from];
    const length = Math.hypot(at[from][0] - at[to][0], at[from][1] - at[to][1], at[from][2] - at[to][2]);
    return (Math.max(0, error(q, at[to])) + 1e-7 * length) * weight[from];
  };
  let alive = faces.length;
  const gone = new Uint8Array(faces.length);
  const flips = (from, to) => {
    for (const f of around[from]) {
      const p = faces[f].map((v) => point[v]);
      if (p.includes(to)) continue;
      const before = normalOf(...p.map((v) => at[v]));
      const after = normalOf(...p.map((v) => at[v === from ? to : v]));
      const dot = before[0] * after[0] + before[1] * after[1] + before[2] * after[2];
      if (dot < 0.2 * Math.hypot(...before) * Math.hypot(...after)) return true;
    }
    return false;
  };
  while (alive > wanted) {
    const list = [];
    for (let p = 0; p < at.length; p++) {
      const near = new Set([...around[p]].flatMap((f) => faces[f].map((v) => point[v])));
      let best = Infinity;
      let to = -1;
      for (const n of near) {
        if (n === p) continue;
        const c = cost(p, n);
        if (c < best) [best, to] = [c, n];
      }
      if (to >= 0) list.push([best, p, to]);
    }
    list.sort((a, b) => a[0] - b[0]);
    const touched = new Set();
    const before = alive;
    for (const [c, from, to] of list.slice(0, Math.max(8, Math.ceil(list.length * 0.12)))) {
      if (alive <= wanted || c === Infinity) break;
      if (touched.has(from) || touched.has(to)) continue;
      const pairs = pairing(from, to);
      if (!pairs || flips(from, to)) continue;
      for (const f of [...around[from]]) {
        const p = faces[f].map((v) => point[v]);
        for (const v of p) touched.add(v);
        if (p.includes(to)) {
          gone[f] = 1;
          alive--;
          for (const v of p) around[v].delete(f);
          continue;
        }
        faces[f] = faces[f].map((v) => pairs.get(v) ?? v);
        around[to].add(f);
      }
      around[from].clear();
      for (let k = 0; k < 10; k++) quadrics[to][k] += quadrics[from][k];
    }
    if (alive < before) continue;
    if (loose) break;
    loose = true;
  }
  return Uint32Array.from(faces.filter((_, f) => !gone[f]).flat());
}
