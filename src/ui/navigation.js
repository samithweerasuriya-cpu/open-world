import { MAP } from '../config.js';
import { findPath, nearestLanePoint } from '../roads/lane-graph.js';

const TURN_ROUND = 6; // seconds a U-turn is taken to cost

/**
 * The lane graph has no lane changes, so an inner lane could never turn right. This copy adds
 * them where a road begins; the shared graph stays as it is.
 */
export function createRouteGraph(graph) {
  const nodes = graph.nodes.map((n) => ({ ...n, out: [...n.out], in: [...n.in] }));
  const edges = [...graph.edges];
  const groups = new Map();
  for (const edge of graph.edges) {
    if (edge.kind !== 'lane') continue;
    const [p, q] = edge.points;
    const alongX = Math.abs(q.x - p.x) > Math.abs(q.z - p.z);
    const key = [edge.roadId, alongX ? p.x.toFixed(1) : p.z.toFixed(1), Math.sign(alongX ? q.x - p.x : q.z - p.z)].join();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  for (const lanes of groups.values()) {
    for (const a of lanes) {
      for (const b of lanes) {
        if (Math.abs(a.laneIndex - b.laneIndex) !== 1) continue;
        const points = [a.points[0], b.points[0]];
        const length = Math.hypot(points[1].x - points[0].x, points[1].z - points[0].z);
        const edge = { id: edges.length, from: a.from, to: b.from, kind: 'change', roadId: a.roadId, speed: 4, length, points };
        edges.push(edge);
        nodes[a.from].out.push(edge.id);
        nodes[b.from].in.push(edge.id);
      }
    }
  }
  return { nodes, edges };
}

/** The nearest lane, and the nearest one going the other way on the same road. */
function lanesBeside(graph, x, z) {
  const near = nearestLanePoint(graph, x, z);
  const back = { edges: graph.edges.filter((e) => e.kind === 'lane' && e.roadId === near.edge.roadId
    && (e.points[1].x - e.points[0].x) * near.dirX + (e.points[1].z - e.points[0].z) * near.dirZ < 0) };
  return [near, nearestLanePoint(back, x, z)];
}

/**
 * Quickest way along the lanes from one place to another, as points. Either side of the road
 * will do at both ends.
 * @param {{ x: number, z: number, dirX?: number, dirZ?: number }} from with the direction of travel, if moving
 * @returns {{ x: number, z: number }[]}
 */
export function planRoute(graph, from, to) {
  let best = null;
  const ends = lanesBeside(graph, to.x, to.z);
  for (const a of lanesBeside(graph, from.x, from.z)) {
    const turnRound = a.dirX * (from.dirX ?? 0) + a.dirZ * (from.dirZ ?? 0) < -0.5 ? TURN_ROUND : 0;
    for (const b of ends) {
      const direct = a.edge === b.edge && b.along >= a.along;
      const path = direct ? [] : findPath(graph, a.edge.to, b.edge.from);
      if (!path) continue;
      let seconds = turnRound + (direct ? b.along - a.along : a.edge.length - a.along + b.along) / a.edge.speed;
      for (const id of path) seconds += graph.edges[id].length / graph.edges[id].speed;
      if (!best || seconds < best.seconds) best = { seconds, a, b, path, direct };
    }
  }
  if (!best) return [];
  const { a, b, path, direct } = best;
  const start = { x: a.x, z: a.z };
  const end = { x: b.x, z: b.z };
  return direct ? [start, end] : [start, a.edge.points[1], ...path.flatMap((id) => graph.edges[id].points.slice(1)), end];
}

/** Where along a route a point is closest. */
function project(points, x, z) {
  let best = { distance: Infinity, index: 0, x: 0, z: 0 };
  for (let i = 0; i + 1 < points.length; i++) {
    const p = points[i];
    const q = points[i + 1];
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));
    const px = p.x + dx * t;
    const pz = p.z + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { distance, index: i, x: px, z: pz };
  }
  return best;
}

/** The player's waypoint and the way there. Both maps draw `route` from `progress` on. */
export function createNavigation(ctx) {
  const graph = createRouteGraph(ctx.plan.network.graph);
  const from = { x: 0, z: 0, dirX: 0, dirZ: 0 };
  let wait = 0;
  let closest = 0; // nearest the player has been to this route
  const navigation = {
    /** @type {{ x: number, z: number } | null} */
    waypoint: null,
    route: [],
    /** The player's place on the route: drop points up to `index`, then start at x, z. */
    progress: { index: 0, x: 0, z: 0, distance: 0 },
    plans: 0,
    set(x, z) {
      navigation.waypoint = { x, z };
      navigation.replan();
    },
    clear() {
      navigation.waypoint = null;
      navigation.route = [];
    },
    replan() {
      const { position, velocity } = ctx.focus;
      const speed = Math.hypot(velocity.x, velocity.z);
      from.x = position.x;
      from.z = position.z;
      from.dirX = speed > 2 ? velocity.x / speed : 0;
      from.dirZ = speed > 2 ? velocity.z / speed : 0;
      navigation.route = planRoute(graph, from, navigation.waypoint);
      navigation.plans += 1;
      navigation.track();
      closest = navigation.progress.distance;
    },
    track() {
      const { x, z } = ctx.focus.position;
      navigation.progress = project(navigation.route, x, z);
    },
    fixedUpdate(dt) {
      if (!navigation.waypoint || (wait -= dt) > 0) return;
      wait = 0.1;
      const { x, z } = ctx.focus.position;
      const { waypoint, route } = navigation;
      const last = route[route.length - 1];
      // A waypoint inside a block counts as reached from the road beside it.
      const near = (p) => p && Math.hypot(p.x - x, p.z - z) < MAP.arrive;
      const beside = last && Math.hypot(last.x - waypoint.x, last.z - waypoint.z) < 45;
      if (near(waypoint) || (beside && near(last))) {
        navigation.clear();
        ctx.hud.toast('You have arrived');
        return;
      }
      navigation.track();
      const { distance } = navigation.progress;
      closest = Math.min(closest, distance);
      if (distance > closest + MAP.offRoute) navigation.replan();
    },
  };
  return navigation;
}
