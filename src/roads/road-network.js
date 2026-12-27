import { createRng } from '../core/rng.js';
import { buildLaneGraph, LANE_WIDTH } from './lane-graph.js';

const PARKING_STRIP = 2.4;
export const ROAD_KINDS = {
  avenue: { lanes: 2, half: 2 * LANE_WIDTH, speed: 22, parking: false },
  street: { lanes: 1, half: LANE_WIDTH + PARKING_STRIP, speed: 14, parking: true },
  outer: { lanes: 1, half: LANE_WIDTH + 0.5, speed: 25, parking: false },
};

const CITY = { west: -245, east: 285, north: -385, south: 385 };
const OUTER_ROAD_X = 405;

/** Evenly stretched, jittered positions between two limits. */
function gridLines(rng, from, to, minGap, maxGap) {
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
 * Seeded road grid. x runs west to east, z north to south.
 * @returns {{ roads: any[], junctions: any[], segments: any[], blocks: any[], cityRect: any,
 *   outerRects: any[], graph: ReturnType<typeof buildLaneGraph> }}
 */
export function createRoadNetwork(seed) {
  const rng = createRng(seed, 'roads');
  const xs = gridLines(rng, CITY.west, CITY.east, 74, 104);
  const zs = gridLines(rng, CITY.north, CITY.south, 78, 112);
  const mid = Math.floor(zs.length / 2);

  const roads = [];
  const addRoad = (axis, index, pos, kind) => {
    const road = { id: roads.length, axis, index, pos, kind, ...ROAD_KINDS[kind] };
    roads.push(road);
    return road;
  };
  const verticals = xs.map((x, i) => addRoad('z', i, x, i % 3 === 0 ? 'avenue' : 'street'));
  const horizontals = zs.map((z, i) => addRoad('x', i, z, i === mid || i === 0 || i === zs.length - 1 ? 'avenue' : 'street'));
  const outerRoad = addRoad('z', xs.length, OUTER_ROAD_X, 'outer');
  const outerRows = [0, mid, zs.length - 1];

  const junctions = [];
  const segments = [];
  const junctionAt = new Map();
  const addJunction = (v, h) => {
    const junction = { id: junctions.length, x: v.pos, z: h.pos, halfX: v.half, halfZ: h.half };
    junctions.push(junction);
    junctionAt.set(`${v.id}:${h.id}`, junction.id);
  };
  for (const h of horizontals) for (const v of verticals) addJunction(v, h);
  for (const row of outerRows) addJunction(outerRoad, horizontals[row]);

  const addSegment = (a, b, road) => {
    segments.push({
      id: segments.length, a, b, roadId: road.id, axis: road.axis, kind: road.kind,
      lanes: road.lanes, speed: road.speed, half: road.half, parking: road.parking,
    });
  };
  const at = (v, h) => junctionAt.get(`${v.id}:${h.id}`);
  for (const h of horizontals) {
    for (let i = 1; i < verticals.length; i++) addSegment(at(verticals[i - 1], h), at(verticals[i], h), h);
  }
  for (const v of verticals) {
    for (let i = 1; i < horizontals.length; i++) addSegment(at(v, horizontals[i - 1]), at(v, horizontals[i]), v);
  }
  const eastRoad = verticals[verticals.length - 1];
  for (const row of outerRows) {
    const link = { ...ROAD_KINDS.outer, id: horizontals[row].id, axis: 'x', kind: 'outer' };
    addSegment(at(eastRoad, horizontals[row]), at(outerRoad, horizontals[row]), link);
  }
  for (let i = 1; i < outerRows.length; i++) {
    addSegment(at(outerRoad, horizontals[outerRows[i - 1]]), at(outerRoad, horizontals[outerRows[i]]), outerRoad);
  }

  const blocks = [];
  for (let i = 1; i < verticals.length; i++) {
    for (let j = 1; j < horizontals.length; j++) {
      blocks.push({
        id: `${i}:${j}`,
        x0: xs[i - 1] + verticals[i - 1].half, x1: xs[i] - verticals[i].half,
        z0: zs[j - 1] + horizontals[j - 1].half, z1: zs[j] - horizontals[j].half,
      });
    }
  }

  const cityRect = {
    x0: xs[0] - verticals[0].half, x1: eastRoad.pos + eastRoad.half,
    z0: zs[0] - horizontals[0].half, z1: zs[zs.length - 1] + horizontals[zs.length - 1].half,
  };
  const half = ROAD_KINDS.outer.half;
  const outerRects = outerRows.map((row) => ({
    x0: cityRect.x1, x1: OUTER_ROAD_X + half, z0: zs[row] - half, z1: zs[row] + half,
  }));
  outerRects.push({ x0: OUTER_ROAD_X - half, x1: OUTER_ROAD_X + half, z0: zs[0] - half, z1: zs[zs.length - 1] + half });

  return { roads, junctions, segments, blocks, cityRect, outerRects, graph: buildLaneGraph({ junctions, segments }) };
}
