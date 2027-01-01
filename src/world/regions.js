import { CHUNK_SIZE } from '../config.js';
import { buildLaneGraph } from '../roads/lane-graph.js';
import { closestOn, directionFrom, lengthsOf, offsetLine } from '../roads/polyline.js';
import { east } from './east.js';

export const BOUNDS = { west: -500, east: 1500, north: -1000, south: 1000 };
// Closed corners beyond the original city, until the northern and southern roads open.
export const CITY_EDGE = { x: 420, z: 500 };
const CHUNK = (v) => Math.floor(v / CHUNK_SIZE);
const joint = (plan) => plan.network.junctions.filter((j) => j.x === 405).sort((a, b) => a.z - b.z)[1];

/** @param {object} plan city alone, with its original outer road */
export async function planEast(plan, open = () => new Worker(import.meta.resolve ? import.meta.resolve('./east.js') : new URL('./east.js', import.meta.url), { type: 'module' })) {
  const args = [plan.seed, joint(plan).z];
  let worker, timer;
  try {
    worker = open();
    return await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 3000);
      worker.onerror = (event) => { event.preventDefault(); reject(); };
      worker.onmessage = ({ data }) => resolve(data);
      worker.postMessage(args);
    });
  } catch {
    const work = east(...args);
    for (;;) {
      const until = performance.now() + 2;
      do {
        const part = work.next();
        if (part.done) return part.value;
      } while (performance.now() < until);
      await new Promise((resolve) => setTimeout(resolve));
    }
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}

// Only build the extra lanes and the turns joining them to the old road.
// The adjoining city segments act as templates for the ends of those turns.
function extendGraph(network, old, gate) {
  const adjacent = new Set(gate.arms.map((arm) => arm.segment));
  const sections = network.segments.filter((s) => s.id >= old.segments.length || adjacent.has(s.id));
  const extension = buildLaneGraph({ segments: sections, junctions: network.junctions.map((j) =>
    j.id < old.junctions.length && j.id !== gate.id ? { ...j, arms: [{}] } : j) });
  const nodes = old.graph.nodes.slice();
  const edges = old.graph.edges.slice();
  const ids = [];
  for (const e of extension.edges) {
    if (e.kind !== 'lane') continue;
    if (e.segment < old.segments.length) {
      const match = edges.find((a) => a.segment === e.segment && a.forward === e.forward && a.laneIndex === e.laneIndex);
      for (const end of ['to', 'from']) {
        ids[e[end]] = match[end];
        const n = nodes[match[end]];
        nodes[n.id] = { ...n, in: n.in.slice(), out: n.out.slice() };
      }
    } else for (const end of ['to', 'from']) {
      ids[e[end]] = nodes.length;
      nodes.push({ ...extension.nodes[e[end]], id: nodes.length, in: [], out: [] });
    }
  }
  for (const e of extension.edges) {
    const from = ids[e.from], to = ids[e.to];
    if (from < old.graph.nodes.length && to < old.graph.nodes.length) continue;
    nodes[from].out.push(edges.length);
    nodes[to].in.push(edges.length);
    edges.push({ ...e, id: edges.length, from, to });
  }
  return { nodes, edges };
}

/** Append the region after the city has chosen all its courses, jobs and finds. @param {object} region plain worker result */
export function attachEast(plan, region) {
  const old = plan.network;
  const gate = joint(plan);
  const junctions = old.junctions.slice();
  junctions[gate.id] = { ...gate, arms: gate.arms.slice() };
  const ids = [gate.id];
  for (const [x, z] of region.points.slice(1)) {
    ids.push(junctions.length);
    junctions.push({ id: junctions.length, x, z, circle: 0, roundabout: false, arms: [], corners: [] });
  }
  const roads = old.roads.slice(), segments = old.segments.slice(), outerRects = old.outerRects.slice();
  const curves = [], bends = [];
  for (const [i, j, index = 0, curve] of region.links) {
    const a = ids[i], b = ids[j];
    const points = curve ?? [a, b].map((n) => ({ x: junctions[n].x, z: junctions[n].z }));
    const [p, q] = points;
    const lengths = lengthsOf(points);
    const half = 5;
    const road = { id: roads.length, axis: p.x === q.x ? 'z' : 'x', index, rural: true, kind: 'outer', half, lanes: 1, speed: 25, parking: false };
    roads.push(road);
    const id = segments.length;
    segments.push({ ...road, id, roadId: road.id, a, b, points, lengths, length: lengths.at(-1), startClear: half, endClear: half });
    for (const atStart of [true, false]) {
      const dir = directionFrom(points, atStart);
      junctions[atStart ? a : b].arms.push({ segment: id, atStart, dirX: dir.x, dirZ: dir.z, clear: half });
    }
    if (curve) {
      const left = offsetLine(points, -half), right = offsetLine(points, half);
      bends.push(segments[id]);
      for (let k = 1; k < points.length; k++) {
        const quad = [left[k - 1], left[k], right[k], right[k - 1]];
        const xs = quad.map((p) => p.x), zs = quad.map((p) => p.z);
        curves.push({ points: quad, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
      }
      continue;
    }
    outerRects.push({ x0: Math.min(p.x, q.x) - half, x1: Math.max(p.x, q.x) + half, z0: Math.min(p.z, q.z) - half, z1: Math.max(p.z, q.z) + half });
  }
  const network = { ...old, junctions, roads, segments, outerRects, curves };
  network.graph = extendGraph(network, old, gate);
  plan.network = network;
  plan.region = region;
  const base = plan.terrain;
  const added = outerRects.slice(old.outerRects.length);
  const paved = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  function lake(x, z) {
    const a = (x - 980) / 154, b = (z - 385) / 126;
    return Math.max(0, Math.min(1, (1 - a * a - b * b) * 4));
  }
  const near = {};
  plan.terrain = {
    ...base,
    height(x, z) {
      if (x <= CITY_EDGE.x) return base.height(x, z);
      // Feather the ends of the old ridge into the fields, away from the exit.
      if (x < 472 && Math.abs(z) > 416) return -0.1 + (base.height(x, z) + 0.1) * (472 - x) / 52;
      return -0.1 - lake(x, z) * 4;
    },
    waterDepth: (x, y, z) => lake(x, z) > 0 ? Math.max(0, -0.75 - y) : base.waterDepth(x, y, z),
    isPaved(x, z) {
      if (x <= 409) return base.isPaved(x, z);
      for (const road of added) if (paved(road, x, z)) return true;
      if (Math.abs(z) > 670) for (const bend of bends) if (closestOn(bend, x, z, near).distance <= bend.half) return true;
      return false;
    },
  };
  for (let cx = CHUNK(BOUNDS.west); cx <= CHUNK(BOUNDS.east); cx++) for (let cz = CHUNK(BOUNDS.north); cz <= CHUNK(BOUNDS.south); cz++) {
    const key = cx + ',' + cz;
    if (!plan.chunks.has(key)) plan.chunks.set(key, { cx, cz, buildings: [], props: [], structures: [], markings: [], decals: [] });
    else if (cx >= 3 || Math.abs(cz) >= 3) {
      const chunk = plan.chunks.get(key);
      // Only the entrance overlaps the original map. Leave a metre beyond
      // each shoulder, including the spread of loose stones and scrub.
      chunk.props = chunk.props.filter((p) => {
        if (p.x >= gate.x && Math.abs(p.z - gate.z) <= 6 + 2 * p.scale) return false;
        if (p.x > CITY_EDGE.x) p.y += plan.terrain.height(p.x, p.z) - base.height(p.x, p.z);
        return true;
      });
      // Move the mast and both crossbars together. Keep the same power line.
      for (const p of chunk.structures) {
        if (p.x !== 425 || Math.abs(p.z - gate.z) > 7.1) continue;
        const z = gate.z + (p.z < gate.z ? -9 : 9);
        p.y += plan.terrain.height(p.x, z) - base.height(p.x, p.z);
        p.z = z;
      }
    }
  }
  for (const kind of ['structures', 'props', 'markings', 'decals']) for (const item of region[kind]) {
    if (item.type === 'tree' || item.type === 'treeRust') item.east = true;
    plan.chunks.get(CHUNK(item.x) + ',' + CHUNK(item.z))[kind].push(item);
  }
}
