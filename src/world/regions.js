import { CHUNK_SIZE } from '../config.js';
import { buildLaneGraph } from '../roads/lane-graph.js';
import { closestOn, directionFrom, lengthsOf, offsetLine } from '../roads/polyline.js';
import { offIsland, offValley, riseAt, BRIDGE, ISLAND_YARDS, VALLEY } from './island.js';
import { REGION_PLANS } from './region-plans.js';
import { smoothstep } from './terrain.js';

export const BOUNDS = { west: -1350, east: 1500, north: -1000, south: 1000 };
// Closed corners beyond the original city, until the northern and southern roads open.
export const CITY_EDGE = { x: 420, z: 500 };
const CHUNK = (v) => Math.floor(v / CHUNK_SIZE);
/** Where a region meets the outer road: the joints there are the same in every city. They are found before anything is attached. */
const GATES = { east: 1, island: 2 };
const joint = (plan, id) => (plan.gates ??= plan.network.junctions.filter((j) => j.x === 405).sort((a, b) => a.z - b.z).map((j) => j.id)) && plan.network.junctions[plan.gates[GATES[id]]];

/**
 * Invisible walls, as [x0, x1, z0, z1]: behind the ridge in the north, and in the south all round the way to the island. The sea is open.
 */
export const WALLS = [
  [BOUNDS.west, CITY_EDGE.x, BOUNDS.north, -CITY_EDGE.z],
  [-246, 352, CITY_EDGE.z, 574],
  [-246, CITY_EDGE.x, 674, BOUNDS.south],
];
/** Metres to the nearest edge of where one can go. */
export function roomLeft(x, z) {
  let room = Math.min(x - BOUNDS.west, BOUNDS.east - x, z - BOUNDS.north, BOUNDS.south - z);
  for (const [x0, x1, z0, z1] of WALLS) room = Math.min(room, Math.max(x0 - x, x - x1, z0 - z, z - z1));
  return room;
}

const openWorker = () => new Worker(import.meta.resolve ? import.meta.resolve('./region-worker.js') : new URL('./region-worker.js', import.meta.url), { type: 'module' });

/** @param {object} plan city alone, with its original outer road */
export const planEast = (plan, open) => planRegion('east', plan, open);
/** @param {'east' | 'island'} id */
export async function planRegion(id, plan, open = openWorker) {
  const args = [plan.seed, joint(plan, id).z];
  let worker, timer;
  try {
    worker = open();
    return await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 3000);
      worker.onerror = (event) => { event.preventDefault(); reject(); };
      worker.onmessage = ({ data }) => resolve(data);
      worker.postMessage([id, ...args]);
    });
  } catch {
    const work = REGION_PLANS[id](...args);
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

/** Its roads, joined to those there are. */
function attachRoads(plan, region, gate) {
  const old = plan.network;
  const junctions = old.junctions.slice();
  junctions[gate.id] = { ...gate, arms: gate.arms.slice() };
  const ids = [gate.id];
  for (const [x, z] of region.points.slice(1)) {
    ids.push(junctions.length);
    junctions.push({ id: junctions.length, x, z, circle: 0, roundabout: false, arms: [], corners: [] });
  }
  const roads = old.roads.slice(), segments = old.segments.slice(), outerRects = old.outerRects.slice();
  const curves = [], bends = [];
  const bridges = old.bridges?.slice() ?? [];
  for (const [i, j, index = 0, curve, bridge] of region.links) {
    const a = ids[i], b = ids[j];
    const points = curve ?? [a, b].map((n) => ({ x: junctions[n].x, z: junctions[n].z }));
    const [p, q] = points;
    const lengths = lengthsOf(points);
    const half = 5;
    const road = { id: roads.length, ...(bridge ? { bridge } : {}), axis: p.x === q.x ? 'z' : 'x', index, rural: true, region: region.id ?? 'east', kind: 'outer', half, lanes: 1, speed: 25, parking: false };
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
    (bridge ? bridges : outerRects).push({ x0: Math.min(p.x, q.x) - half, x1: Math.max(p.x, q.x) + half, z0: Math.min(p.z, q.z) - half, z1: Math.max(p.z, q.z) + half });
  }
  const network = { ...old, junctions, roads, segments, outerRects, bridges, curves: [...(old.curves ?? []), ...curves] };
  network.graph = extendGraph(network, old, gate);
  plan.network = network;
  return { added: outerRects.slice(old.outerRects.length), bends };
}

/** Its things, in the chunks they stand in. */
function attachThings(plan, region) {
  for (const kind of ['structures', 'props', 'markings', 'decals']) for (const item of region[kind]) {
    if (item.type === 'tree' || item.type === 'treeRust') item.east = true;
    plan.chunks.get(CHUNK(item.x) + ',' + CHUNK(item.z))[kind].push(item);
  }
}

/** Append the region after the city has chosen all its courses, jobs and finds. @param {object} region plain worker result */
export function attachEast(plan, region) {
  const gate = joint(plan, 'east');
  const { added, bends } = attachRoads(plan, region, gate);
  plan.region = region;
  const base = plan.terrain;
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
  attachThings(plan, region);
}

/** The road through the hills in the south, the bridge and the harbour island. After the east, whose chunks it uses. */
export function attachIsland(plan, region) {
  const gate = joint(plan, 'island');
  const { added, bends } = attachRoads(plan, region, gate);
  plan.island = region;
  const base = plan.terrain;
  const near = {};
  const inValley = (x, z) => z > gate.z - 4 && x > -330 && x < 500;
  /** Hills run out beside the road, and nothing else about them changes. */
  const valley = (x, z) => {
    const low = base.height(x, z);
    if (!inValley(x, z)) return low;
    const t = smoothstep(VALLEY.flat, VALLEY.slope, offValley(x, z));
    // On the beach the way is a low dam to the first pier.
    return t === 1 ? low : -0.1 + (low + 0.1) * (x > BRIDGE.x1 - 6 || low > -0.1 ? t : Math.max(t, smoothstep(0, 24, BRIDGE.x1 - 6 - x)));
  };
  const SEA_BED = -9.2;
  plan.terrain = {
    ...base,
    height(x, z) {
      if (x > -560) return valley(x, z);
      const off = offIsland(x, z);
      if (off > 40) return base.height(x, z);
      const shore = off + (z > 300 ? 12 * (base.patch(x, z) - 0.5) : 0);
      return -0.1 + (SEA_BED + 0.1) * smoothstep(-14, 34, shore);
    },
    /** Height of a road that leaves the ground, or null. */
    road(x, z) {
      return x < BRIDGE.x1 && x > BRIDGE.x0 && Math.abs(z - BRIDGE.z) <= BRIDGE.half ? riseAt(x, z) : null;
    },
    isPaved(x, z) {
      if (x < BRIDGE.x1 - 60 ? z < 200 : z <= gate.z) return base.isPaved(x, z);
      if (plan.terrain.road(x, z) !== null) return true;
      if (x < BRIDGE.x0) for (const [mx, mz, hx, hz] of ISLAND_YARDS) if (Math.abs(x - mx) <= hx && Math.abs(z - mz) <= hz) return true;
      for (const r of added) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
      for (const bend of bends) if (closestOn(bend, x, z, near).distance <= bend.half) return true;
      return base.isPaved(x, z);
    },
  };
  // What the city had planned on the hills there gives way, or comes down with them.
  for (let cx = CHUNK(-330); cx <= CHUNK(500); cx++) for (let cz = CHUNK(gate.z); cz <= CHUNK(700); cz++) {
    const chunk = plan.chunks.get(cx + ',' + cz);
    if (!chunk) continue;
    chunk.props = chunk.props.filter((p) => {
      if (!inValley(p.x, p.z)) return true;
      const off = offValley(p.x, p.z);
      if (off < 8 + 2 * p.scale) return false;
      if (off < VALLEY.slope) p.y += plan.terrain.height(p.x, p.z) - base.height(p.x, p.z);
      return true;
    });
  }
  attachThings(plan, region);
}
