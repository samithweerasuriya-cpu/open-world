import { RACE } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { findPath } from '../roads/lane-graph.js';
import { closestOn, pointAlong } from '../roads/polyline.js';
import { planSpawn } from '../world/plan-streets.js';

const middle = (lane) => {
  const { x, z } = pointAlong(lane, lane.length / 2);
  return { x, z };
};
const half = (lane, after) => lane.points.filter((_, i) => (after ? lane.lengths[i] > lane.length / 2 : lane.lengths[i] < lane.length / 2 && i > 0));
const closest = (lanes, x, z) => {
  let best = null;
  for (const lane of lanes) {
    const m = middle(lane);
    const distance = exact.hypot(m.x - x, m.z - z);
    if (!best || exact.clearlyLess(distance, best.distance)) best = { lane, distance };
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
  const { graph, roads, segments, cityRect } = network;
  const rng = createRng(seed, 'race');
  const spawn = planSpawn(network).player;
  const lanes = graph.edges.filter((e) => e.kind === 'lane' && e.length > 40 && middle(e).x < cityRect.x1);
  const startLane = closest(lanes.filter((e) => roads[e.roadId].kind === 'avenue' && e.laneIndex === 0), spawn.x, spawn.z);
  const line = middle(startLane);
  const centre = { x: (cityRect.x0 + cityRect.x1) / 2, z: (cityRect.z0 + cityRect.z1) / 2 };
  const turn = exact.atan2(line.z - centre.z, line.x - centre.x);
  // Streets that end or do not line up can force a long way round, so a few loops are drawn and the best is kept.
  let edges = null;
  let least = Infinity;
  for (let k = 0; k < RACE.drafts; k++) {
    const way = rng.pick([-1, 1]);
    const loop = [startLane];
    let node = startLane.to;
    const visit = (lane) => {
      for (const id of findPath(graph, node, lane.from) ?? []) loop.push(graph.edges[id]);
      loop.push(lane);
      node = lane.to;
    };
    for (let i = 1; i <= RACE.corners; i++) {
      const angle = turn + way * ((i / (RACE.corners + 1)) * Math.PI * 2 + rng.range(-0.15, 0.15));
      const reach = rng.range(0.6, 0.85);
      const lane = closest(lanes, centre.x + exact.cos(angle) * reach * (cityRect.x1 - centre.x), centre.z + exact.sin(angle) * reach * (cityRect.z1 - centre.z));
      if (!loop.includes(lane)) visit(lane);
    }
    visit(startLane);
    // Driving a street twice, in either direction, is what makes a loop dull.
    const used = loop.slice(1).filter((e) => e.kind === 'lane').map((e) => e.segment);
    const again = used.length - new Set(used).size;
    const around = loop.filter((e) => e.turn === 'around').length;
    const length = loop.slice(1).reduce((sum, e) => sum + e.length, 0);
    const score = Math.max(0, RACE.length[0] - length, length - RACE.length[1]) + again * 250 + around * 2000;
    if (edges === null || exact.clearlyLess(score, least)) [edges, least] = [loop, score];
  }

  const points = [line];
  const checkpoints = [];
  let length = 0;
  let since = 0;
  let turned = false;
  const go = (point) => {
    const last = points[points.length - 1];
    const step = exact.hypot(point.x - last.x, point.z - last.z);
    points.push(point);
    length += step;
    since += step;
  };
  const mark = (edge, spot) => {
    const segment = segments[edge.segment]; // on the centre line, so either side of the road counts
    const { x, z } = closestOn(segment, spot.x, spot.z);
    checkpoints.push({ x, z, radius: segment.half + 1.5, at: points.length - 1 });
    since = 0;
    turned = false;
  };
  half(startLane, true).forEach(go);
  for (const edge of edges.slice(1, -1)) {
    if (edge.kind === 'turn' && edge.turn !== 'straight') turned = true;
    if (edge.kind === 'lane' && (since > RACE.maxGap || (turned && since > RACE.minGap))) {
      half(edge, false).forEach(go);
      go(middle(edge));
      mark(edge, middle(edge));
      half(edge, true).forEach(go);
    } else edge.points.slice(1).forEach(go);
  }
  half(startLane, false).forEach(go);
  go(line);
  mark(startLane, line);
  const { dirX, dirZ } = pointAlong(startLane, startLane.length / 2);
  return {
    start: { x: line.x, z: line.z, dirX, dirZ },
    length, checkpoints, points,
  };
}
