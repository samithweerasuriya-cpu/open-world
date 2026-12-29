import * as exact from '../core/exact-math.js';
import { areaOf, boundsOf, crossesItself, insidePolygon } from '../world/polygon.js';
import { buildLaneGraph, LANE_WIDTH } from './lane-graph.js';
import { closestOn, cutLine, directionFrom, lengthsOf, meeting, offsetLine, pointAlong } from './polyline.js';
import { CITY_RECT, tryStreets } from './street-plan.js';

/** Raise when the streets of a seed change: race times and waypoints belong to one layout. */
export const LAYOUT_VERSION = 2;

const PARKING_STRIP = 2.4;
export const ROAD_KINDS = {
  avenue: { lanes: 2, half: 2 * LANE_WIDTH, speed: 22, parking: false },
  street: { lanes: 1, half: LANE_WIDTH + PARKING_STRIP, speed: 14, parking: true },
  outer: { lanes: 1, half: LANE_WIDTH + 0.5, speed: 25, parking: false },
};
export const PAVEMENT_WIDTH = 4;

const OUTER_ROAD_X = 405;
const CORNER_RADIUS = 3.5; // of the kerb where two streets meet
const ISLAND_RADIUS = 9;
const ARC_STEP = 0.35;
const TAPER = 14; // metres over which a wide road narrows
const STRAIGHT_ON = 0.3; // radians: less than this from a straight line is no corner
const ATTEMPTS = 80;

/**
 * Streets, junctions and blocks of a seed. x runs west to east, z north to south.
 *
 * roads:     { id, axis: 'x' | 'z' | 'd', index, kind, lanes, half, speed, parking }     one name each
 * junctions: { id, x, z, circle, roundabout, arms: [{ segment, atStart, dirX, dirZ, clear }], corners: [{ x, z, inX, inZ }] }
 *            `clear` is how far along an arm the crossing traffic is left behind; `corners` lie on the kerb, `in` points onto the pavement
 * segments:  { id, a, b, roadId, kind, lanes, half, speed, parking, points, lengths, length, startClear, endClear }
 *            `points` is the centre line from junction a to b; read it with polyline.js
 * blocks:    { id, kind: 'block' | 'verge' | 'promenade' | 'island', points, sides, inner, innerSides, area, x0, x1, z0, z1 }
 *            `points` is the kerb, turning right; side i runs from point i to the next: 'road', 'corner', 'cut' (joins the next
 *            block) or 'rim' (the edge of the city). `inner` is the building line, null when nothing is left inside
 * @returns {{ roads: any[], junctions: any[], segments: any[], blocks: any[], cityRect: any, outerRects: any[],
 *   attempt: number, graph: ReturnType<typeof buildLaneGraph> }}
 */
export function createRoadNetwork(seed) {
  let fault;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const plan = tryStreets(seed, attempt);
    const network = plan.fault ? plan : assemble(plan);
    fault = network.fault;
    if (!fault) return { ...network.result, attempt };
  }
  throw new Error(`no streets for seed ${seed}: ${fault}`);
}

function assemble(plan) {
  const roads = plan.roads.map((road) => ({ ...road, ...ROAD_KINDS[road.kind] }));
  const used = plan.nodes.filter((n) => plan.edges.some((e) => e.a === n.id || e.b === n.id));
  const idOf = new Map(used.map((n, i) => [n.id, i]));
  const junctions = used.map(({ x, z, circle, roundabout }, id) => ({ id, x, z, circle, roundabout, arms: [], corners: [] }));
  const segments = [];
  const addSegment = (a, b, road, kind, points) => {
    const lengths = lengthsOf(points);
    const { lanes, half, speed, parking } = ROAD_KINDS[kind];
    const segment = { id: segments.length, a, b, roadId: road, kind, lanes, half, speed, parking, points, lengths, length: lengths[lengths.length - 1], startClear: 0, endClear: 0 };
    segments.push(segment);
    for (const [id, atStart] of [[a, true], [b, false]]) {
      const dir = directionFrom(points, atStart);
      junctions[id].arms.push({ segment: segment.id, atStart, dirX: dir.x, dirZ: dir.z, clear: 0 });
    }
    return segment;
  };
  for (const { a, b, road, points } of plan.edges) addSegment(idOf.get(a), idOf.get(b), road, roads[road].kind, points);

  // What the blocks lie between: the streets, the edge of the city, and cuts that divide the strip outside the last street.
  const { x0, x1, z0, z1 } = CITY_RECT;
  const spots = junctions.map(({ x, z }) => ({ x, z }));
  const lines = segments.map((s) => ({ a: s.a, b: s.b, half: s.half, type: 'road', points: s.points, segment: s }));
  const rim = [];
  const addRim = (x, z) => {
    spots.push({ x, z });
    rim.push(spots.length - 1);
    return spots.length - 1;
  };
  const addLine = (a, b, half, type, segment = null) => lines.push({ a, b, half, type, segment, points: [spots[a], spots[b]] });
  for (const corner of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) addRim(...corner);

  const outerRoad = roads.length;
  roads.push({ id: outerRoad, axis: 'z', index: roads.filter((r) => r.axis === 'z').length, kind: 'outer', ...ROAD_KINDS.outer });
  const outer = plan.links.map(({ node, road }) => {
    const from = junctions[idOf.get(node)];
    const to = { id: junctions.length, x: OUTER_ROAD_X, z: from.z, circle: 0, roundabout: false, arms: [], corners: [] };
    junctions.push(to);
    const segment = addSegment(from.id, to.id, road, 'outer', [{ x: from.x, z: from.z }, { x: to.x, z: to.z }]);
    addLine(from.id, addRim(x1, from.z), segment.half, 'road', segment);
    return to;
  });
  for (let i = 1; i < outer.length; i++) {
    const [p, q] = [outer[i - 1], outer[i]];
    addSegment(p.id, q.id, outerRoad, 'outer', [{ x: p.x, z: p.z }, { x: q.x, z: q.z }]);
  }
  for (const j of junctions) if (j.x === OUTER_ROAD_X) for (const arm of j.arms) arm.clear = ROAD_KINDS.outer.half;

  // Cut the strip at every junction on the last street that has nothing on its outer side.
  const strips = [[x0, null, (j) => j.x < x0 + 60, 'z'], [null, z0, (j) => j.z < z0 + 34, 'x'], [null, z1, (j) => j.z > z1 - 34, 'x'], [x1, null, (j) => j.x > x1 - 34 && j.x < x1, 'z']];
  const cornersOfCity = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => used.reduce((best, n) => (exact.clearlyLess(exact.hypot(n.x - x, n.z - z), exact.hypot(best.x - x, best.z - z)) ? n : best)));
  for (const [x, z, near] of strips) {
    for (const j of junctions.slice(0, used.length)) {
      if (!near(j) || j.circle || cornersOfCity.includes(used[j.id])) continue;
      if (j.arms.some((arm) => segments[arm.segment].kind === 'outer')) continue;
      const [tx, tz] = [x ?? j.x, z ?? j.z];
      const away = exact.atan2(tz - j.z, tx - j.x);
      if (j.arms.some((arm) => Math.abs(turnFrom(away, exact.atan2(arm.dirZ, arm.dirX))) < 0.7)) continue;
      addLine(j.id, addRim(tx, tz), 0, 'cut');
    }
  }
  const around = ({ x, z }) => (z === z0 ? x - x0 : x === x1 ? 1000 + z - z0 : z === z1 ? 2000 + x1 - x : 3000 + z1 - z);
  rim.sort((a, b) => around(spots[a]) - around(spots[b]));
  rim.forEach((a, i) => addLine(a, rim[(i + 1) % rim.length], 0, 'rim'));

  const walked = walkFaces(spots, lines);
  const blocks = [];
  for (const face of walked) {
    const { points, sides, fault } = outline(face, junctions, 0, true);
    if (fault) return { fault };
    if (areaOf(points) < 0) continue; // the outside of the city
    if (crossesItself(points)) return { fault: 'a block is folded' };
    const rims = face.filter((h) => h.line.type === 'rim');
    const kind = !rims.length ? 'block' : rims.some((h) => h.points.every((p) => p.x === x0)) ? 'promenade' : 'verge';
    const inside = outline(face, junctions, PAVEMENT_WIDTH, false);
    const usable = !inside.fault && inside.points.length > 2 && areaOf(inside.points) > 60 && !crossesItself(inside.points)
      && inside.points.every((p) => insidePolygon(points, p.x, p.z) || kind !== 'block');
    if (kind === 'block' && !usable) return { fault: 'a block without room' };
    blocks.push({
      id: blocks.length, kind, points, sides, inner: usable ? inside.points : null, innerSides: usable ? inside.sides : null,
      area: areaOf(points), ...boundsOf(points),
    });
  }
  for (const j of junctions) {
    if (!j.roundabout) continue;
    const points = arc(j, ISLAND_RADIUS, 2 * Math.PI, 0).slice(0, -1).reverse();
    blocks.push({ id: blocks.length, kind: 'island', points, sides: points.map(() => ({ type: 'road', segment: null })), inner: null, innerSides: null, area: areaOf(points), ...boundsOf(points) });
  }
  for (const segment of segments) {
    segment.startClear = junctions[segment.a].arms.find((arm) => arm.segment === segment.id && arm.atStart).clear;
    segment.endClear = junctions[segment.b].arms.find((arm) => arm.segment === segment.id && !arm.atStart).clear;
    if (segment.length - segment.startClear - segment.endClear < 9) return { fault: 'a street with no room between its junctions' };
  }

  const half = ROAD_KINDS.outer.half;
  const outerRects = outer.map(({ z }) => ({ x0: x1, x1: OUTER_ROAD_X + half, z0: z - half, z1: z + half }));
  outerRects.push({ x0: OUTER_ROAD_X - half, x1: OUTER_ROAD_X + half, z0: outer[0].z - half, z1: outer[outer.length - 1].z + half });
  return { fault: null, result: { roads, junctions, segments, blocks, cityRect: { ...CITY_RECT }, outerRects, graph: buildLaneGraph({ junctions, segments }) } };
}

/** Angle from one heading to another, between -pi and pi. */
const turnFrom = (a, b) => exact.atan2(exact.sin(b - a), exact.cos(b - a));

/** Every closed walk along the lines that keeps the land on its right hand. */
function walkFaces(spots, lines) {
  const leaving = spots.map(() => []);
  const halves = [];
  for (const line of lines) {
    const there = { line, from: line.a, to: line.b, forward: true, points: line.points };
    const back = { line, from: line.b, to: line.a, forward: false, points: [...line.points].reverse() };
    there.twin = back;
    back.twin = there;
    for (const h of [there, back]) {
      const dir = directionFrom(h.points, true);
      h.angle = exact.atan2(dir.z, dir.x);
      halves.push(h);
      leaving[h.from].push(h);
    }
  }
  for (const list of leaving) list.sort((a, b) => a.angle - b.angle);
  for (const h of halves) {
    // Turn as far right as possible: from the way back, the next road against the clock.
    const list = leaving[h.to];
    h.next = list[(list.indexOf(h.twin) + list.length - 1) % list.length];
  }
  const faces = [];
  const seen = new Set();
  for (const start of halves) {
    if (seen.has(start)) continue;
    const face = [];
    for (let h = start; !seen.has(h); h = h.next) {
      seen.add(h);
      face.push(h);
    }
    faces.push(face);
  }
  return faces;
}

/** Points on a circle round a junction from one angle down to another. */
function arc({ x, z }, radius, from, to) {
  const steps = Math.max(2, Math.ceil((from - to) / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return { x: x + exact.cos(angle) * radius, z: z + exact.sin(angle) * radius };
  });
}

/** Where a line first comes within `radius` of a point, as a distance along it. */
function entersCircle(path, { x, z }, radius) {
  const { points, lengths } = path;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const span = lengths[i] - lengths[i - 1];
    const [dx, dz] = [(b.x - a.x) / span, (b.z - a.z) / span];
    const t = (x - a.x) * dx + (z - a.z) * dz;
    const off = Math.abs((x - a.x) * dz - (z - a.z) * dx);
    if (off > radius) continue;
    const s = t - Math.sqrt(radius * radius - off * off);
    if (s >= -1e-6 && s <= span + 1e-6) return lengths[i - 1] + Math.max(0, s);
  }
  return null;
}

/** The edge of the land inside a walk, `extra` metres back from every kerb. */
function outline(face, junctions, extra, rounded) {
  const paths = face.map((h) => {
    const points = offsetLine(h.points, h.line.half + (h.line.type === 'road' ? extra : 0));
    const lengths = lengthsOf(points);
    return { points, lengths, from: 0, to: lengths[lengths.length - 1], joint: [] };
  });
  const lastOf = (path) => path.lengths[path.lengths.length - 1];
  for (let k = 0; k < face.length; k++) {
    const [h, g] = [face[k], face[(k + 1) % face.length]];
    const [p, q] = [paths[k], paths[(k + 1) % face.length]];
    const junction = junctions[h.to];
    const roadCorner = h.line.type === 'road' && g.line.type === 'road';
    let inside = h.twin.angle - g.angle; // the angle of the land between the two
    while (inside <= 1e-9) inside += 2 * Math.PI;
    if (roadCorner && junction?.circle) {
      const radius = junction.circle + extra;
      const back = { points: [...q.points].reverse() };
      back.lengths = lengthsOf(back.points);
      const a = entersCircle(p, junction, radius);
      const b = entersCircle(back, junction, radius);
      if (a === null || b === null) return { fault: 'a circle does not reach its street' };
      p.to = a;
      q.from = lastOf(q) - b;
      const [s, e] = [pointAlong(p, a), pointAlong(q, q.from)];
      const start = exact.atan2(s.z - junction.z, s.x - junction.x);
      let end = exact.atan2(e.z - junction.z, e.x - junction.x);
      while (end >= start) end -= 2 * Math.PI;
      p.joint = arc(junction, radius, start, end).slice(1, -1);
    } else if (inside < Math.PI - STRAIGHT_ON) {
      const met = meeting(p, q);
      if (!met) return { fault: 'two kerbs do not meet' };
      const corner = pointAlong(p, met[0]);
      [p.to, q.from] = met;
      if (rounded && roadCorner) {
        const back = CORNER_RADIUS / exact.tan(inside / 2);
        p.to -= back;
        q.from += back;
        if (p.to < 0 || q.from > lastOf(q)) return { fault: 'no room for a corner' };
        const [s, e] = [pointAlong(p, p.to), pointAlong(q, q.from)];
        p.joint = [0.2, 0.4, 0.6, 0.8].map((t) => ({
          x: exact.square(1 - t) * s.x + 2 * t * (1 - t) * corner.x + t * t * e.x,
          z: exact.square(1 - t) * s.z + 2 * t * (1 - t) * corner.z + t * t * e.z,
        }));
        const middle = { x: (s.x + 2 * corner.x + e.x) / 4, z: (s.z + 2 * corner.z + e.z) / 4 };
        const [ix, iz] = [(s.x + e.x) / 2 - corner.x, (s.z + e.z) / 2 - corner.z];
        const size = exact.hypot(ix, iz);
        junction.corners.push({ x: middle.x, z: middle.z, inX: ix / size, inZ: iz / size, from: h.line.segment.id, to: g.line.segment.id });
      }
    } else if (inside > Math.PI + STRAIGHT_ON) {
      const [a, b] = [p.points[p.points.length - 1], q.points[0]];
      const [u, v] = [directionFrom(p.points, false), directionFrom(q.points, true)];
      const cross = u.x * v.z - u.z * v.x;
      if (Math.abs(cross) < 0.2) return { fault: 'a road turns back on itself' };
      const s = ((b.x - a.x) * v.z - (b.z - a.z) * v.x) / cross;
      p.joint = [{ x: a.x + u.x * s, z: a.z + u.z * s }];
    } else {
      // Straight on, or nearly: the two kerbs would overlap a little on the inside of the bend.
      const met = meeting(p, q);
      if (roadCorner && h.line.half !== g.line.half) {
        // A narrower road runs on: the kerb closes in after the junction, not in the middle of it.
        if (h.line.half < g.line.half) p.to -= Math.min(TAPER, lastOf(p) / 2);
        else q.from += Math.min(TAPER, lastOf(q) / 2);
      } else if (met && Math.abs(met[0] - lastOf(p)) < 3 && Math.abs(met[1]) < 3) [p.to, q.from] = met;
    }
    if (rounded && junction && roadCorner) {
      // How far each arm is from the crossing traffic, seen from this side.
      for (const [line, s, path] of [[h, p.to, p], [g.twin, null, q]]) {
        if (!line.line.segment || inside >= Math.PI - STRAIGHT_ON && !junction.circle) continue;
        const spot = pointAlong(path, s ?? path.from);
        const centre = { points: line.points, lengths: lengthsOf(line.points) };
        const clear = centre.lengths[centre.lengths.length - 1] - closestOn(centre, spot.x, spot.z).along;
        const arm = junction.arms.find((m) => m.segment === line.line.segment.id && m.atStart !== line.forward);
        arm.clear = Math.max(arm.clear, clear);
      }
    }
  }
  const points = [];
  const sides = [];
  for (let k = 0; k < face.length; k++) {
    const path = paths[k];
    if (path.to - path.from < 0.05) return { fault: 'a kerb is cut away' };
    const line = cutLine(path, path.from, path.to);
    const { type, segment } = face[k].line;
    line.forEach((p, i) => {
      points.push(p);
      sides.push(i < line.length - 1 ? { type, segment: segment ? segment.id : null } : { type: 'corner', segment: null });
    });
    for (const p of path.joint) {
      points.push(p);
      sides.push({ type: 'corner', segment: null });
    }
  }
  // Two lines that run on into each other share a point.
  const keep = points.map((p, i) => {
    const next = points[(i + 1) % points.length];
    return exact.hypot(p.x - next.x, p.z - next.z) > 0.02;
  });
  return { points: points.filter((_, i) => keep[i]), sides: sides.filter((_, i) => keep[i]), fault: null };
}
