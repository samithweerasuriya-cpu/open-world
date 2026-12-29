import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { cutLine, directionFrom, lengthsOf, simplify, smoothThrough, tightestRadius } from './polyline.js';

/** Edges of the city. The boardwalk lies along the west side, open country along the others. */
export const CITY_RECT = { x0: -252, x1: 292, z0: -392, z1: 392 };
/** Downtown: a straight grid within `straight` metres, streets that bend past `bent`. */
const CORE = { x: -110, z: 20, straight: 95, bent: 230 };
const SHORE = { least: 14, bulge: 34 }; // metres from the west edge to the middle of the shore road
const VERGE = { least: 11, most: 24 }; // the same for the roads along the other edges
const GAPS = { shore: [112, 132], x: [78, 108], z: [80, 114] };
const WARP = { least: 13, most: 21, wave: [62, 96] };
const SHIFT = { least: 31, most: 42, room: 52 }; // rows that do not line up
const DEAD_END_RADIUS = 9.5;
const ROUNDABOUT_RADIUS = 21;
const LIMITS = { angle: 0.56, roundabout: 1.15, length: 30, radius: 45 };

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Evenly stretched, jittered positions between two limits. */
function gridLines(rng, from, to, [minGap, maxGap]) {
  const gaps = [];
  let total = 0;
  while (total < to - from) {
    const gap = rng.range(minGap, maxGap);
    gaps.push(gap);
    total += gap;
  }
  const scale = (to - from) / total;
  const lines = [from];
  for (const gap of gaps) lines.push(lines[lines.length - 1] + gap * scale);
  lines[lines.length - 1] = to;
  return lines;
}

/**
 * One attempt at where the streets run: junctions, and the line from each junction to the next. The plan starts as a
 * grid and is pulled out of shape. `fault` says why an attempt is no use; road-network.js then asks for the next one.
 * @returns {{ fault: string | null, roads: any[], nodes: { x: number, z: number, circle: number, roundabout: boolean }[],
 *   edges: { a: number, b: number, road: number, points: any[] }[], links: { node: number, road: number }[] }}
 */
export function tryStreets(seed, attempt) {
  const rng = createRng(seed, 'streets', attempt);
  const { x0, x1, z0, z1 } = CITY_RECT;
  const second = x0 + SHORE.least + rng.range(...GAPS.shore);
  const xs = [x0 + SHORE.least, ...gridLines(rng, second, x1 - VERGE.least, GAPS.x)];
  const zs = gridLines(rng, z0 + VERGE.least, z1 - VERGE.least, GAPS.z);
  const [lastCol, lastRow] = [xs.length - 1, zs.length - 1];
  const mid = Math.floor(zs.length / 2);

  const slant = rng.chance(0.5) ? 1 : -1; // the long avenue comes from the north-east (1) or the south-east (-1)
  const steps = mid - 1 > 2 ? 3 : 2;
  const way = Array.from({ length: steps + 1 }, (_, k) => [lastCol - k, mid - slant * (steps - k)]);

  // Pull the grid out of shape, less towards downtown.
  const wave = () => {
    const [size, length, start, lean] = [rng.range(WARP.least, WARP.most), rng.range(...WARP.wave), rng.range(0, 6.28), rng.range(-0.006, 0.006)];
    return (along, across) => size * exact.sin(along / length + start + across * lean);
  };
  const [waveX, waveZ, shore, north, south, east] = Array.from({ length: 6 }, wave);
  const inward = (f, at, most) => ((f(at, 0) / WARP.most + 1) / 2) * most;
  const nodes = [];
  const addNode = (x, z, circle = 0) => {
    nodes.push({ id: nodes.length, x, z, circle, roundabout: false });
    return nodes.length - 1;
  };
  const place = (i, j) => {
    const [x, z] = [xs[i], zs[j]];
    const loose = smoothstep(CORE.straight, CORE.bent, exact.hypot(x - CORE.x, z - CORE.z));
    const verge = VERGE.most - VERGE.least;
    let dx = waveX(z, x) * loose;
    let dz = waveZ(x, z) * loose;
    if (i === 0) dx = inward(shore, z, SHORE.bulge);
    if (i === lastCol) dx = -inward(east, z, verge);
    if (j === 0) dz = inward(north, x, verge);
    if (j === lastRow) dz = -inward(south, x, verge);
    return [x + dx, z + dz];
  };

  // Streets that do not line up: part of a row is moved along, and both parts end at the same crossing road.
  const shifts = new Map();
  for (let k = 0; k < 16 && shifts.size < 2; k++) {
    const j = rng.int(1, lastRow - 1);
    const c = rng.int(2, lastCol - 1);
    const eastPart = xs[c] > CORE.x + 60 && (Math.abs(zs[j] - CORE.z) < 170 || rng.chance(0.6));
    const by = rng.range(SHIFT.least, SHIFT.most) * (rng.chance(0.5) ? 1 : -1);
    if (way.some(([, row]) => row === j) || shifts.has(j) || shifts.has(j - 1) || shifts.has(j + 1)) continue;
    if (Math.abs(zs[j + Math.sign(by)] - zs[j]) - Math.abs(by) < SHIFT.room) continue;
    if (!eastPart && Math.abs(zs[j] - CORE.z) < 170) continue; // the moved part would lie downtown
    shifts.set(j, { c, by, eastPart });
  }
  const grid = xs.map((_, i) => zs.map((__, j) => {
    const [x, z] = place(i, j);
    const shift = shifts.get(j);
    const moved = shift && (shift.eastPart ? i > shift.c : i < shift.c);
    return addNode(x, z + (moved ? shift.by : 0));
  }));
  const twin = new Map(); // row -> the second junction where a moved part meets the crossing road
  for (const [j, { c, by }] of shifts) {
    const node = nodes[grid[c][j]];
    twin.set(j, addNode(node.x, node.z + by));
  }

  const roads = [];
  const edges = [];
  const addRoad = (axis, index, kind) => roads.push({ id: roads.length, axis, index, kind }) - 1;
  const lay = (chain, road) => {
    smoothThrough(chain.map((id) => nodes[id])).forEach((points, k) => {
      if (tightestRadius(points) < LIMITS.radius) fault = 'a bend is too tight';
      edges.push({ a: chain[k], b: chain[k + 1], road, points });
    });
  };
  let fault = null;
  const columns = xs.map((_, i) => {
    const chain = [];
    for (let j = 0; j <= lastRow; j++) {
      const both = shifts.get(j)?.c === i ? [grid[i][j], twin.get(j)] : [grid[i][j]];
      chain.push(...both.sort((a, b) => nodes[a].z - nodes[b].z));
    }
    const road = addRoad('z', i, i % 3 === 0 || i === lastCol ? 'avenue' : 'street');
    lay(chain, road);
    return road;
  });
  const rows = zs.map((_, j) => {
    const road = addRoad('x', j, j === mid || j === 0 || j === lastRow ? 'avenue' : 'street');
    const row = xs.map((__, i) => grid[i][j]);
    const shift = shifts.get(j);
    if (!shift) lay(row, road);
    else {
      const { c, eastPart } = shift;
      lay([...row.slice(0, c), eastPart ? row[c] : twin.get(j)], road);
      lay([eastPart ? twin.get(j) : row[c], ...row.slice(c + 1)], road);
    }
    return road;
  });
  if (fault) return { fault };

  // One long avenue cuts across the blocks, from the east side to the edge of downtown.
  if (way.some(([i, j]) => i < 1 || j < 1 || j > lastRow - 1)) return { fault: 'no room for the long avenue' };
  if (xs[lastCol - steps] < CORE.x + 70) return { fault: 'the long avenue runs into downtown' };
  const longRoad = addRoad('d', 0, 'avenue');
  lay(way.map(([i, j]) => grid[i][j]).reverse(), longRoad);
  if (fault) return { fault };

  const taken = new Set(); // cells of the grid that already belong to a larger block
  const drop = (a, b) => {
    const at = edges.findIndex((e) => e.road !== longRoad && ((e.a === a && e.b === b) || (e.a === b && e.b === a)));
    return at < 0 ? null : edges.splice(at, 1)[0];
  };
  way.forEach(([i, j], k) => {
    for (let q = -1; q <= 0; q++) for (let r = -1; r <= 0; r++) taken.add(`${i + q},${j + r}`);
    if (k === 0 || k === steps) return;
    drop(grid[i][j], grid[i + 1][j]);
    drop(grid[i][j], grid[i - 1][j]);
  });

  // Take out some streets, or leave only their first half as a dead end. Never next to each other.
  const inCore = (n) => exact.hypot(n.x - CORE.x, n.z - CORE.z) < 120;
  let removed = 0;
  let deadEnds = 0;
  for (let k = 0; k < 160 && removed + deadEnds < 9; k++) {
    const alongX = rng.chance(0.5);
    const i = rng.int(alongX ? 0 : 1, lastCol - 1);
    const j = rng.int(alongX ? 1 : 0, lastRow - 1);
    const keep = rng.range(0.44, 0.52);
    const flip = rng.chance(0.5);
    const cells = alongX ? [`${i},${j - 1}`, `${i},${j}`] : [`${i - 1},${j}`, `${i},${j}`];
    if (roads[alongX ? rows[j] : columns[i]].kind === 'avenue' || cells.some((c) => taken.has(c))) continue;
    if (alongX ? shifts.has(j) : shifts.has(j) || shifts.has(j + 1)) continue;
    const [a, b] = [grid[i][j], alongX ? grid[i + 1][j] : grid[i][j + 1]];
    if (inCore(nodes[a]) || inCore(nodes[b])) continue;
    const arms = (id) => edges.filter((e) => e.a === id || e.b === id).length;
    if (arms(a) < 4 && arms(b) < 4) continue;
    // With one arm fewer a junction must still be one: at least three roads, or a street that runs through.
    const stub = deadEnds < 3;
    if (!stub && (arms(a) < 4 || arms(b) < 4)) continue;
    const edge = drop(a, b);
    if (!edge) continue;
    if (stub) {
      const path = { points: edge.points, lengths: lengthsOf(edge.points) };
      const length = path.lengths[path.lengths.length - 1];
      const startAtA = arms(a) < 3 || (arms(b) >= 3 && flip); // the side that keeps its street
      if (length < 84) {
        edges.push(edge);
        continue;
      }
      const points = startAtA ? cutLine(path, 0, length * keep) : cutLine(path, length * (1 - keep), length);
      const end = startAtA ? points[points.length - 1] : points[0];
      const node = addNode(end.x, end.z, DEAD_END_RADIUS);
      edges.push(startAtA ? { ...edge, b: node, points } : { ...edge, a: node, points });
      deadEnds += 1;
    } else removed += 1;
    for (const c of cells) taken.add(c);
  }
  if (deadEnds < 1 || removed < 2) return { fault: 'too few changes to the grid' };

  joinThrough(nodes, edges);
  const armsAt = nodes.map(() => []);
  for (const e of edges) {
    armsAt[e.a].push({ edge: e, dir: directionFrom(e.points, true) });
    armsAt[e.b].push({ edge: e, dir: directionFrom(e.points, false) });
  }
  const angles = armsAt.map((arms) => {
    const turns = arms.map(({ dir }) => exact.atan2(dir.z, dir.x)).sort((a, b) => a - b);
    return turns.length < 2 ? 7 : Math.min(...turns.map((t, k) => (k ? t - turns[k - 1] : t - turns[turns.length - 1] + 2 * Math.PI)));
  });
  for (const node of nodes) {
    const arms = armsAt[node.id];
    if (arms.length === 1 && !node.circle) return { fault: 'a street ends at nothing' };
    if (arms.length > 1 && angles[node.id] < LIMITS.angle) return { fault: 'two streets meet too sharply' };
  }
  if (edges.some((e) => lengthsOf(e.points).pop() < LIMITS.length)) return { fault: 'two junctions are too close' };

  // One roundabout, where at least three roads meet well apart and none of them is short.
  const suitable = nodes.filter((n) => armsAt[n.id].length >= 3 && !inCore(n) && angles[n.id] > LIMITS.roundabout
    && n.x > xs[0] + 60 && n.x < xs[lastCol] - 40 && n.z > zs[0] + 40 && n.z < zs[lastRow] - 40
    && armsAt[n.id].every(({ edge }) => lengthsOf(edge.points).pop() > 62 && !nodes[edge.a === n.id ? edge.b : edge.a].circle));
  if (!suitable.length) return { fault: 'no place for a roundabout' };
  const ring = rng.pick(suitable);
  ring.circle = ROUNDABOUT_RADIUS;
  ring.roundabout = true;

  const links = [0, mid, lastRow].map((j) => ({ node: grid[lastCol][j], road: rows[j] }));
  return { fault: null, roads, nodes, edges, links };
}

/** A junction that kept only two ends of the same street is no junction: join them. */
function joinThrough(nodes, edges) {
  for (const node of nodes) {
    const mine = edges.filter((e) => e.a === node.id || e.b === node.id);
    if (mine.length !== 2 || mine[0].road !== mine[1].road) continue;
    const [first, last] = mine[0].b === node.id ? mine : [mine[1], mine[0]];
    if (first.b !== node.id || last.a !== node.id) continue;
    edges.splice(edges.indexOf(last), 1);
    Object.assign(first, { b: last.b, points: simplify([...first.points, ...last.points.slice(1)], 0.05) });
  }
}
