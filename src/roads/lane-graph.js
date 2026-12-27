/**
 * Directed lane graph for the whole map. Pure data, no Three.js.
 *
 * nodes: { id, x, z, out: edgeId[], in: edgeId[] }
 * edges: { id, from, to, kind: 'lane' | 'turn', roadId, laneIndex, turn, speed, length, points }
 *
 * Traffic drives on the right. Lane 0 is nearest the centre line. `points` is a polyline
 * of { x, z } from the start node to the end node.
 */
export const LANE_WIDTH = 3.5;

const rightOf = (d) => ({ x: -d.z, z: d.x });

/**
 * @param {{ junctions: any[], segments: any[] }} network
 *   junctions: { id, x, z, halfX, halfZ }; segments: { id, a, b, roadId, lanes, speed }
 */
export function buildLaneGraph({ junctions, segments }) {
  const nodes = [];
  const edges = [];
  const arriving = junctions.map(() => []);
  const leaving = junctions.map(() => []);

  const addNode = (x, z) => {
    const node = { id: nodes.length, x, z, out: [], in: [] };
    nodes.push(node);
    return node;
  };
  const addEdge = (from, to, points, data) => {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    }
    const edge = { id: edges.length, from: from.id, to: to.id, points, length, ...data };
    edges.push(edge);
    from.out.push(edge.id);
    to.in.push(edge.id);
    return edge;
  };

  for (const segment of segments) {
    for (const [start, end] of [[segment.a, segment.b], [segment.b, segment.a]]) {
      const a = junctions[start];
      const b = junctions[end];
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const dir = { x: (b.x - a.x) / span, z: (b.z - a.z) / span };
      const right = rightOf(dir);
      const trim = (j) => (dir.x !== 0 ? j.halfX : j.halfZ) + 3;
      for (let lane = 0; lane < segment.lanes; lane++) {
        const offset = (lane + 0.5) * LANE_WIDTH;
        const at = (j, along) => ({
          x: j.x + dir.x * along + right.x * offset,
          z: j.z + dir.z * along + right.z * offset,
        });
        const p = at(a, trim(a));
        const q = at(b, -trim(b));
        const from = addNode(p.x, p.z);
        const to = addNode(q.x, q.z);
        addEdge(from, to, [p, q], {
          kind: 'lane', roadId: segment.roadId, laneIndex: lane, turn: null, speed: segment.speed,
        });
        leaving[start].push({ node: from, dir, lane, lanes: segment.lanes, roadId: segment.roadId, speed: segment.speed });
        arriving[end].push({ node: to, dir, lane, lanes: segment.lanes });
      }
    }
  }

  const turnBetween = (from, to) => {
    const dot = from.dir.x * to.dir.x + from.dir.z * to.dir.z;
    if (dot < -0.5) return null; // no U-turns
    if (dot > 0.5) return 'straight';
    return from.dir.x * to.dir.z - from.dir.z * to.dir.x > 0 ? 'right' : 'left';
  };
  const followsLaneRules = (from, to, turn) => {
    if (turn === 'straight') return to.lane === Math.min(from.lane, to.lanes - 1);
    if (turn === 'right') return from.lane === from.lanes - 1 && to.lane === to.lanes - 1;
    return from.lane === 0 && to.lane === 0;
  };
  const connect = (from, to, turn) => {
    addEdge(from.node, to.node, turnPoints(from, to, turn), {
      kind: 'turn', roadId: to.roadId, laneIndex: to.lane, turn,
      speed: turn === 'straight' ? to.speed : 7,
    });
  };

  junctions.forEach((junction, index) => {
    const pairs = [];
    for (const from of arriving[index]) {
      for (const to of leaving[index]) {
        const turn = turnBetween(from, to);
        if (turn) pairs.push({ from, to, turn, gap: Math.abs(from.lane - to.lane) });
      }
    }
    for (const { from, to, turn } of pairs) if (followsLaneRules(from, to, turn)) connect(from, to, turn);
    // T-junctions and corners can leave a lane without an entry or exit: use the closest lane.
    pairs.sort((a, b) => a.gap - b.gap);
    for (const from of arriving[index]) {
      if (from.node.out.length) continue;
      const pair = pairs.find((p) => p.from === from);
      connect(pair.from, pair.to, pair.turn);
    }
    for (const to of leaving[index]) {
      if (to.node.in.length) continue;
      const pair = pairs.find((p) => p.to === to);
      connect(pair.from, pair.to, pair.turn);
    }
  });

  return { nodes, edges };
}

function turnPoints(from, to, turn) {
  const a = { x: from.node.x, z: from.node.z };
  const b = { x: to.node.x, z: to.node.z };
  if (turn === 'straight') return [a, b];
  // Roads are axis-aligned, so the control point is where the two lanes cross.
  const c = from.dir.x !== 0 ? { x: b.x, z: a.z } : { x: a.x, z: b.z };
  const points = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const u = 1 - t;
    points.push({
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      z: u * u * a.z + 2 * u * t * c.z + t * t * b.z,
    });
  }
  return points;
}

/**
 * Closest point on any lane, with the lane's direction.
 * @returns {{ x: number, z: number, dirX: number, dirZ: number, edge: any, along: number, distance: number }}
 */
export function nearestLanePoint(graph, x, z) {
  let best = null;
  for (const edge of graph.edges) {
    if (edge.kind !== 'lane') continue;
    const [p, q] = edge.points;
    const dirX = (q.x - p.x) / edge.length;
    const dirZ = (q.z - p.z) / edge.length;
    const along = Math.max(0, Math.min(edge.length, (x - p.x) * dirX + (z - p.z) * dirZ));
    const px = p.x + dirX * along;
    const pz = p.z + dirZ * along;
    const distance = Math.hypot(x - px, z - pz);
    if (!best || distance < best.distance) best = { x: px, z: pz, dirX, dirZ, edge, along, distance };
  }
  return best;
}

/**
 * Shortest path by travel time (Dijkstra).
 * @returns {number[] | null} edge ids from node `start` to node `goal`
 */
export function findPath(graph, start, goal) {
  const cost = new Float64Array(graph.nodes.length).fill(Infinity);
  const via = new Int32Array(graph.nodes.length).fill(-1);
  const done = new Uint8Array(graph.nodes.length);
  const open = new Set([start]);
  cost[start] = 0;
  while (open.size) {
    let node = -1;
    for (const id of open) if (node < 0 || cost[id] < cost[node]) node = id;
    if (node === goal) break;
    open.delete(node);
    done[node] = 1;
    for (const edgeId of graph.nodes[node].out) {
      const edge = graph.edges[edgeId];
      const next = cost[node] + edge.length / edge.speed;
      if (!done[edge.to] && next < cost[edge.to]) {
        cost[edge.to] = next;
        via[edge.to] = edgeId;
        open.add(edge.to);
      }
    }
  }
  if (cost[goal] === Infinity) return null;
  const path = [];
  for (let node = goal; node !== start; node = graph.edges[via[node]].from) path.push(via[node]);
  return path.reverse();
}
