import * as exact from '../core/exact-math.js';
import { linesNear } from './near-grid.js';
import { closestOn, cutLine, directionFrom, lengthsOf, meeting, offsetLine, pointAlong, simplify, tightestRadius } from './polyline.js';

/**
 * Directed lane graph for the whole map. Pure data, no Three.js.
 *
 * nodes: { id, x, z, out: edgeId[], in: edgeId[] }
 * edges: { id, from, to, kind: 'lane' | 'turn', roadId, segment, forward, laneIndex, turn, speed, length, points, lengths }
 *
 * Traffic drives on the right. Lane 0 is nearest the centre line. `points` is a polyline
 * of { x, z } from the start node to the end node; `lengths` holds the distance to each point.
 * `speed` is what the sharpest bend of the edge allows, at most the speed of the road.
 */
export const LANE_WIDTH = 3.5;
const TURN_SPEED = 7;
const SIDE_GRIP = 4; // m/s2 sideways that traffic accepts in a bend
const LANE_START = 3; // metres between the crossing traffic and the end of a lane
const RING_LANE = 14.5; // radius of the line round a roundabout
const DEAD_END_LANE = 5;
const TURN_RADIUS = 12;
const STRAIGHT_ON = 0.6; // radians
const HAIRPIN = 1.85; // a right turn sharper than this is only made when there is no other way

const withLengths = (points) => ({ points, lengths: lengthsOf(points) });
const bendSpeed = (points, most) => Math.min(most, Math.max(TURN_SPEED, Math.sqrt(SIDE_GRIP * tightestRadius(points))));

/**
 * @param {{ junctions: any[], segments: any[] }} network as made by road-network.js
 */
export function buildLaneGraph({ junctions, segments }) {
  const nodes = [];
  const edges = [];
  const arriving = junctions.map(() => []);
  const leaving = junctions.map(() => []);

  const addNode = ({ x, z }) => {
    const node = { id: nodes.length, x, z, out: [], in: [] };
    nodes.push(node);
    return node;
  };
  const addEdge = (from, to, points, data) => {
    const lengths = lengthsOf(points);
    const edge = { id: edges.length, from: from.id, to: to.id, points, lengths, length: lengths[lengths.length - 1], ...data };
    edges.push(edge);
    from.out.push(edge.id);
    to.in.push(edge.id);
    return edge;
  };

  for (const segment of segments) {
    const { id, lanes, speed, roadId, startClear, endClear, length } = segment;
    const middle = cutLine(segment, startClear + LANE_START, length - endClear - LANE_START);
    for (const forward of [true, false]) {
      const line = forward ? middle : [...middle].reverse();
      const [start, end] = forward ? [segment.a, segment.b] : [segment.b, segment.a];
      // The rest of the road, up to the middle of the junctions: turns follow it until they bend off.
      const [before, after] = [cutLine(segment, 0, startClear + LANE_START), cutLine(segment, length - endClear - LANE_START, length)];
      const [head, tail] = forward ? [before, after] : [after.reverse(), before.reverse()];
      for (let lane = 0; lane < lanes; lane++) {
        const points = offsetLine(line, (lane + 0.5) * LANE_WIDTH);
        const from = addNode(points[0]);
        const to = addNode(points[points.length - 1]);
        addEdge(from, to, points, { kind: 'lane', roadId, segment: id, forward, laneIndex: lane, turn: null, speed: bendSpeed(points, speed) });
        const back = directionFrom(points, false);
        leaving[start].push({ node: from, dir: directionFrom(points, true), lane, lanes, roadId, segment: id, speed, way: withLengths(offsetLine(head, (lane + 0.5) * LANE_WIDTH)) });
        arriving[end].push({ node: to, dir: { x: -back.x, z: -back.z }, lane, lanes, roadId, segment: id, way: withLengths(offsetLine(tail, (lane + 0.5) * LANE_WIDTH)) });
      }
    }
  }

  const angleBetween = (from, to) => exact.atan2(from.dir.x * to.dir.z - from.dir.z * to.dir.x, from.dir.x * to.dir.x + from.dir.z * to.dir.z);
  const followsLaneRules = (from, to, turn) => {
    if (turn === 'straight') return to.lane === Math.min(from.lane, to.lanes - 1);
    if (turn === 'right') return from.lane === from.lanes - 1 && to.lane === to.lanes - 1;
    return from.lane === 0 && to.lane === 0;
  };

  junctions.forEach((junction, index) => {
    const connect = ({ from, to, turn }) => {
      const points = turnPoints(from, to, turn, junction);
      addEdge(from.node, to.node, points, {
        kind: 'turn', roadId: to.roadId, segment: null, laneIndex: to.lane, turn,
        speed: turn === 'straight' && !junction.circle ? bendSpeed(points, to.speed) : TURN_SPEED,
      });
    };
    const pairs = [];
    for (const from of arriving[index]) {
      const exits = leaving[index].filter((to) => to.segment !== from.segment || junction.arms.length === 1);
      const least = Math.min(...exits.map((to) => Math.abs(angleBetween(from, to))));
      for (const to of exits) {
        const angle = angleBetween(from, to);
        const turn = junction.arms.length === 1 ? 'around' : Math.abs(angle) === least || Math.abs(angle) < least + 0.02 ? (least < STRAIGHT_ON ? 'straight' : angle > 0 ? 'right' : 'left') : angle > 0 ? 'right' : 'left';
        const hairpin = turn === 'right' && angle > HAIRPIN;
        pairs.push({ from, to, turn, hairpin, gap: Math.abs(from.lane - to.lane) + (hairpin ? 10 : 0) });
      }
    }
    for (const pair of pairs) if (!pair.hairpin && followsLaneRules(pair.from, pair.to, pair.turn)) connect(pair);
    // T-junctions and corners can leave a lane without an entry or exit: use the closest lane.
    pairs.sort((a, b) => a.gap - b.gap);
    for (const from of arriving[index]) if (!from.node.out.length) connect(pairs.find((p) => p.from === from));
    for (const to of leaving[index]) if (!to.node.in.length) connect(pairs.find((p) => p.to === to));
  });

  return { nodes, edges };
}

const distanceTo = (way, p) => closestOn(way, p.x, p.z).along;

/** The way across a junction, from the end of one lane to the start of another. */
function turnPoints(from, to, turn, junction) {
  const [start, end] = [{ x: from.node.x, z: from.node.z }, { x: to.node.x, z: to.node.z }];
  let [a, b] = [start, end];
  if (junction.circle) {
    // Round the middle, against the clock.
    const radius = junction.roundabout ? RING_LANE : DEAD_END_LANE;
    const angleOf = (p) => exact.atan2(p.z - junction.z, p.x - junction.x);
    const lead = junction.roundabout ? 0.35 : 0.5;
    const first = angleOf(a) - lead;
    let last = angleOf(b) + lead;
    while (last > first - 0.05) last -= 2 * Math.PI;
    if (first - last > 2 * Math.PI - 0.8) last = first - 0.1; // the next exit
    const steps = Math.max(1, Math.ceil((first - last) / 0.3));
    const points = [a];
    for (let i = 0; i <= steps; i++) {
      const angle = first + ((last - first) * i) / steps;
      points.push({ x: junction.x + exact.cos(angle) * radius, z: junction.z + exact.sin(angle) * radius });
    }
    points.push(b);
    return points;
  }
  if (turn === 'straight' && from.roadId === to.roadId && from.lane === to.lane) {
    // The same street goes on: along its lane.
    return simplify([start, ...from.way.points.slice(1, -1), ...to.way.points.slice(1, -1), end], 0.02);
  }
  const met = meeting(from.way, to.way);
  const cross = from.dir.x * to.dir.z - from.dir.z * to.dir.x;
  let c1;
  let c2;
  if (met && (turn !== 'straight' || Math.abs(cross) > 0.2)) {
    // Straight on until the bend: a wide sweep from lane to lane would cut the corner.
    const lead = Math.max(6, TURN_RADIUS * exact.tan(Math.abs(exact.atan2(cross, from.dir.x * to.dir.x + from.dir.z * to.dir.z)) / 2));
    const c = pointAlong(from.way, met[0]);
    if (met[0] > lead + 1) a = pointAlong(from.way, met[0] - lead);
    const reach = to.way.lengths[to.way.lengths.length - 1];
    if (reach - met[1] > lead + 1) b = pointAlong(to.way, met[1] + lead);
    const pull = turn === 'right' ? 0.84 : 0.67; // a right turn keeps well off the corner
    c1 = { x: a.x + (c.x - a.x) * pull, z: a.z + (c.z - a.z) * pull };
    c2 = { x: b.x + (c.x - b.x) * pull, z: b.z + (c.z - b.z) * pull };
  } else {
    // Lanes that hardly cross get a soft S.
    const reach = exact.hypot(b.x - a.x, b.z - a.z) / 3;
    c1 = { x: a.x + from.dir.x * reach, z: a.z + from.dir.z * reach };
    c2 = { x: b.x - to.dir.x * reach, z: b.z - to.dir.z * reach };
  }
  const STEPS = 6;
  const points = [];
  for (let i = 0; i <= STEPS; i++) {
    const q = i / STEPS;
    const u = 1 - q;
    const [k0, k1, k2, k3] = [u * u * u, 3 * u * u * q, 3 * u * q * q, q * q * q];
    points.push({ x: k0 * a.x + k1 * c1.x + k2 * c2.x + k3 * b.x, z: k0 * a.z + k1 * c1.z + k2 * c2.z + k3 * b.z });
  }
  if (a !== start) points.unshift(start, ...from.way.points.filter((_, i) => i > 0 && from.way.lengths[i] < distanceTo(from.way, a) - 0.5));
  if (b !== end) points.push(...to.way.points.filter((_, i) => i < to.way.points.length - 1 && to.way.lengths[i] > distanceTo(to.way, b) + 0.5), end);
  return points;
}

const lanes = new WeakMap(); // edges -> only the lanes among them
const lanesOf = ({ edges }) => {
  if (!lanes.has(edges)) lanes.set(edges, edges.filter((edge) => edge.kind === 'lane'));
  return lanes.get(edges);
};

/**
 * Closest point on any lane, with the lane's direction.
 * @returns {{ x: number, z: number, dirX: number, dirZ: number, edge: any, along: number, distance: number }}
 */
export function nearestLanePoint(graph, x, z) {
  let best = null;
  let spare = {};
  for (const edge of linesNear(lanesOf(graph), x, z)) {
    const found = closestOn(edge, x, z, spare);
    if (best && !exact.clearlyLess(found.distance, best.distance)) continue;
    spare = best ?? {};
    best = found;
    best.edge = edge;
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
    for (const id of open) if (node < 0 || exact.clearlyLess(cost[id], cost[node])) node = id;
    if (node === goal) break;
    open.delete(node);
    done[node] = 1;
    for (const edgeId of graph.nodes[node].out) {
      const edge = graph.edges[edgeId];
      const next = cost[node] + edge.length / edge.speed;
      if (!done[edge.to] && (cost[edge.to] === Infinity || exact.clearlyLess(next, cost[edge.to]))) {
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
