import { RACE } from '../config.js';
import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';
import { findPath } from '../roads/lane-graph.js';
import { createRouteGraph } from '../roads/route-graph.js';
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
 * A loop along the lanes from a start lane, drawn a few times; the best is kept.
 * @param {{ start: any, places: (way: number) => { x: number, z: number }[], lanes: any[], range: number[] }} plan
 */
function drawLoop(rng, { graph }, { start, places, lanes, range, choices = 1 }) {
  // Streets that end or do not line up can force a long way round, so a few loops are drawn and the best is kept.
  let edges = null;
  let least = Infinity;
  for (let k = 0; k < RACE.drafts; k++) {
    const way = rng.pick([-1, 1]);
    const loop = [start];
    let node = start.to;
    const visit = (lane) => {
      for (const id of findPath(graph, node, lane.from) ?? []) loop.push(graph.edges[id]);
      loop.push(lane);
      node = lane.to;
    };
    places(way, (x, z) => {
      let lane = closest(lanes, x, z);
      if (choices > 1) {
        // Of the lanes about there the one that is on the way: the nearest may lead back.
        const far = (e) => exact.hypot(middle(e).x - x, middle(e).z - z);
        const some = lanes.filter((e) => far(e) < 90 && !loop.includes(e)).sort((a, b) => far(a) - far(b) || a.id - b.id).slice(0, choices);
        let least = Infinity;
        for (const e of some) {
          const way = findPath(graph, node, e.from);
          if (!way) continue;
          const cost = way.reduce((sum, id) => sum + graph.edges[id].length + (loop.includes(graph.edges[id]) ? 300 : 0) + (graph.edges[id].turn === 'around' ? 500 : 0), far(e));
          if (exact.clearlyLess(cost, least)) [lane, least] = [e, cost];
        }
      }
      if (!loop.includes(lane)) visit(lane);
    });
    visit(start);
    // Driving a street twice, in either direction, is what makes a loop dull.
    const used = loop.slice(1).filter((e) => e.kind === 'lane').map((e) => e.segment);
    const again = used.length - new Set(used).size;
    const around = loop.filter((e) => e.turn === 'around').length;
    const length = loop.slice(1).reduce((sum, e) => sum + e.length, 0);
    const score = Math.max(0, range[0] - length, length - range[1]) + again * 250 + around * 2000;
    if (edges === null || exact.clearlyLess(score, least)) [edges, least] = [loop, score];
  }
  return edges;
}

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
  const turn = exact.atan2(line.z - centre.z, line.x - centre.x);
  const edges = drawLoop(rng, network, {
    start: startLane, lanes, range: RACE.length,
    places(way, go) {
      for (let i = 1; i <= RACE.corners; i++) {
        const angle = turn + way * ((i / (RACE.corners + 1)) * Math.PI * 2 + rng.range(-0.15, 0.15));
        const reach = rng.range(0.6, 0.85);
        go(centre.x + exact.cos(angle) * reach * (cityRect.x1 - centre.x), centre.z + exact.sin(angle) * reach * (cityRect.z1 - centre.z));
      }
    },
  });
  return courseOf(network, startLane, edges);
}

/** Follow the ring clockwise. Sample the long straights too, so a field cannot bypass a corner.
 * @param {object} network extended lane graph */
export function planRing({ graph, segments }, region = 'east', [first, last] = [1, -1]) {
  const lanes = segments.filter((s) => s.region === region).slice(first, last).map((s) => graph.edges.find((e) => e.segment === s.id && e.forward));
  const start = lanes[0];
  const points = [pointAlong(start, start.length / 2)];
  const checkpoints = [];
  let length = 0;
  function append(p, gate = false) {
    const last = points.at(-1);
    length += exact.hypot(p.x - last.x, p.z - last.z);
    points.push({ x: p.x, z: p.z });
    if (gate) checkpoints.push({ x: p.x, z: p.z, at: points.length - 1, radius: 7 });
  }
  for (let i = 0; i <= lanes.length; i++) {
    const lane = lanes[i % lanes.length];
    const from = i ? 0 : lane.length / 2;
    const end = i === lanes.length ? lane.length / 2 : lane.length;
    const bend = lane.points.length > 2;
    const n = Math.ceil((end - from) / (bend ? 9 : 120));
    for (let j = 1; j < n; j++) append(pointAlong(lane, from + j * (end - from) / n), !bend || j === Math.floor(n / 2));
    if (i === lanes.length) break;
    if (!bend) append(pointAlong(lane, end - 25), true);
    const next = lanes[(i + 1) % lanes.length];
    const turn = graph.nodes[lane.to].out.map((id) => graph.edges[id]).find((e) => e.to === next.from);
    for (const p of turn.points) append(p);
  }
  append(points[0], true);
  return { start: points[0], points, length, checkpoints };
}

/** The line and the checkpoints of a loop of lanes that ends where it began. */
function courseOf({ segments }, startLane, edges) {
  const line = middle(startLane);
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

/**
 * Every course of a city: the loop, a short one between a few streets of the city, and a long one that comes past the harbour.
 * @param {{ x: number, z: number }[]} [taken] the starts of other activities: no new course starts beside them
 * @returns {Record<'loop' | 'short' | 'harbour', ReturnType<typeof planCourse>>} loop is the first course, as it always was
 */
export function planCourses(plan, loop = planCourse(plan), taken = []) {
  const { network } = plan;
  const { graph, cityRect } = network;
  const lanes = graph.edges.filter((e) => e.kind === 'lane' && e.length > 40 && middle(e).x < cityRect.x1);
  const routes = createRouteGraph(graph); // with changes of lane: without them an inner lane never turns right
  const starts = [loop.start];
  /** The nearest lane whose middle is clear of the other starts. */
  const startNear = (x, z) => {
    const free = lanes.filter((e) => e.laneIndex === 0 && starts.every((s) => exact.hypot(s.x - middle(e).x, s.z - middle(e).z) > RACE.startsApart)
      && taken.every((s) => exact.hypot(s.x - middle(e).x, s.z - middle(e).z) > RACE.clearOf));
    const lane = closest(free, x, z);
    starts.push(middle(lane));
    return lane;
  };
  const [wide, deep] = [cityRect.x1 - cityRect.x0, cityRect.z1 - cityRect.z0];
  const make = (name, range, from, places) => {
    const rng = createRng(plan.seed, `race-${name}`);
    const start = startNear(...from(rng));
    return courseOf(network, start, drawLoop(rng, { graph: routes }, { start, lanes, range, choices: 6, places: (way, go) => places(rng, way, go, middle(start)) }));
  };
  const short = make('short', RACE.short, (rng) => [cityRect.x0 + wide * rng.range(0.4, 0.7), cityRect.z0 + deep * (loop.start.z < cityRect.z0 + deep / 2 ? 0.72 : 0.28)], (rng, way, go, s) => {
    const inward = exact.atan2(cityRect.z0 + deep / 2 - s.z, cityRect.x0 + wide / 2 - s.x);
    for (const angle of [inward - way * 0.8, inward + way * 0.5]) {
      const far = rng.range(130, 210);
      go(s.x + exact.cos(angle) * far, s.z + exact.sin(angle) * far);
    }
  });
  const harbour = make('harbour', RACE.harbour, (rng) => [cityRect.x0 + 20, cityRect.z0 + deep * rng.range(0.4, 0.6)], (rng, way, go) => {
    // Along the water to one end, inland, back through the middle and past the other half of the docks.
    const [first, last] = way > 0 ? [0.08, 0.85] : [0.92, 0.15];
    go(cityRect.x0 + 12, cityRect.z0 + deep * first);
    go(cityRect.x0 + wide * rng.range(0.45, 0.65), cityRect.z0 + deep * (first + 0.5) / 2);
    go(cityRect.x0 + wide * rng.range(0.35, 0.6), cityRect.z0 + deep * last);
  });
  return { loop, short, harbour };
}
