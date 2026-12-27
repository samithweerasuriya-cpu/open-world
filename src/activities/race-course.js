import { RACE } from '../config.js';
import { createRng } from '../core/rng.js';
import { findPath } from '../roads/lane-graph.js';
import { planSpawn } from '../world/plan-streets.js';

const middle = ({ points: [p, q] }) => ({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 });
const closest = (lanes, x, z) => {
  let best = null;
  for (const lane of lanes) {
    const m = middle(lane);
    const distance = Math.hypot(m.x - x, m.z - z);
    if (!best || distance < best.distance) best = { lane, distance };
  }
  return best.lane;
};

/**
 * One loop around the city per seed, driven along the lanes.
 * @returns {{ start: { x: number, z: number, dirX: number, dirZ: number }, length: number,
 *   checkpoints: { x: number, z: number, radius: number, at: number }[], points: { x: number, z: number }[] }}
 *   The last checkpoint is the finish, on the start line. `at` is an index into `points`.
 */
export function planCourse({ seed, network }) {
  const { graph, roads, cityRect } = network;
  const rng = createRng(seed, 'race');
  const spawn = planSpawn(network).player;
  const lanes = graph.edges.filter((e) => e.kind === 'lane' && e.length > 40 && middle(e).x < cityRect.x1);
  const startLane = closest(lanes.filter((e) => roads[e.roadId].kind === 'avenue' && e.laneIndex === 0), spawn.x, spawn.z);
  const line = middle(startLane);
  const centre = { x: (cityRect.x0 + cityRect.x1) / 2, z: (cityRect.z0 + cityRect.z1) / 2 };
  const turn = Math.atan2(line.z - centre.z, line.x - centre.x);
  const way = rng.pick([-1, 1]);
  const edges = [startLane];
  let node = startLane.to;
  const visit = (lane) => {
    for (const id of findPath(graph, node, lane.from) ?? []) edges.push(graph.edges[id]);
    edges.push(lane);
    node = lane.to;
  };
  for (let i = 1; i <= RACE.corners; i++) {
    const angle = turn + way * ((i / (RACE.corners + 1)) * Math.PI * 2 + rng.range(-0.15, 0.15));
    const reach = rng.range(0.6, 0.85);
    const lane = closest(lanes, centre.x + Math.cos(angle) * reach * (cityRect.x1 - centre.x), centre.z + Math.sin(angle) * reach * (cityRect.z1 - centre.z));
    if (!edges.includes(lane)) visit(lane);
  }
  visit(startLane);

  const points = [line];
  const checkpoints = [];
  let length = 0;
  let since = 0;
  let turned = false;
  const go = (point) => {
    const last = points[points.length - 1];
    const step = Math.hypot(point.x - last.x, point.z - last.z);
    points.push(point);
    length += step;
    since += step;
  };
  const mark = (edge, spot) => {
    const road = roads[edge.roadId]; // on the centre line, so either side of the road counts
    const onAxis = road.axis === 'x' ? { x: spot.x, z: road.pos } : { x: road.pos, z: spot.z };
    checkpoints.push({ ...onAxis, radius: road.half + 1.5, at: points.length - 1 });
    since = 0;
    turned = false;
  };
  go(startLane.points[1]);
  for (const edge of edges.slice(1, -1)) {
    if (edge.kind === 'turn' && edge.turn !== 'straight') turned = true;
    if (edge.kind === 'lane' && (since > RACE.maxGap || (turned && since > RACE.minGap))) {
      go(middle(edge));
      mark(edge, middle(edge));
    }
    edge.points.slice(1).forEach(go);
  }
  go(line);
  mark(startLane, line);
  const [p, q] = startLane.points;
  return {
    start: { x: line.x, z: line.z, dirX: (q.x - p.x) / startLane.length, dirZ: (q.z - p.z) / startLane.length },
    length, checkpoints, points,
  };
}
