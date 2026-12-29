import { SEA_LEVEL } from '../src/config.js';
import { hashSeed } from '../src/core/rng.js';
import { findPath, nearestLanePoint } from '../src/roads/lane-graph.js';
import { pointAlong } from '../src/roads/polyline.js';
import { createRoadNetwork } from '../src/roads/road-network.js';
import { createTerrain } from '../src/world/terrain.js';
import { assert } from './run.js';

const SEEDS = [1, 2, 7, 42, 99, 1234];

function reachable(graph, key) {
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const node = graph.nodes[stack.pop()];
    for (const id of node[key]) {
      const next = key === 'out' ? graph.edges[id].to : graph.edges[id].from;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen.size;
}

/** To the millimetre: browsers may differ in the last digits of a sine. */
export const graphHash = (graph) => hashSeed(JSON.stringify(graph, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) : v)));

export default async function (test) {
  await test('streets and lanes match the approved layout', () => {
    // Layout 2, bent streets. Update only for a deliberate change, and raise LAYOUT_VERSION with it.
    const approved = { 1: 1316727048, 2: 2010248574, 7: 1380068346, 42: 3204768968, 99: 2081054552 };
    for (const [seed, hash] of Object.entries(approved)) {
      assert(graphHash(createRoadNetwork(Number(seed)).graph) === hash, `seed ${seed} changed`);
    }
  });

  await test('same seed gives the same roads', () => {
    for (const seed of SEEDS) {
      assert(JSON.stringify(createRoadNetwork(seed)) === JSON.stringify(createRoadNetwork(seed)));
    }
    assert(JSON.stringify(createRoadNetwork(1)) !== JSON.stringify(createRoadNetwork(2)));
  });

  await test('every lane can reach every other lane', () => {
    for (const seed of SEEDS) {
      const { graph } = createRoadNetwork(seed);
      assert(reachable(graph, 'out') === graph.nodes.length, `seed ${seed} forward`);
      assert(reachable(graph, 'in') === graph.nodes.length, `seed ${seed} backward`);
    }
  });

  await test('traffic keeps right and edges join up', () => {
    const { graph, junctions, segments } = createRoadNetwork(1);
    for (const segment of segments) {
      const middle = pointAlong(segment, segment.length / 2, 1.75);
      const lane = nearestLanePoint(graph, middle.x, middle.z);
      assert(lane.distance < 0.3 && lane.dirX * middle.dirX + lane.dirZ * middle.dirZ > 0.98, `segment ${segment.id}: traffic on the right must head along it`);
    }
    assert(junctions.length > 40);
    for (const edge of graph.edges) {
      const from = graph.nodes[edge.from];
      const last = edge.points[edge.points.length - 1];
      assert(Math.hypot(from.x - edge.points[0].x, from.z - edge.points[0].z) < 1e-6);
      assert(Math.hypot(graph.nodes[edge.to].x - last.x, graph.nodes[edge.to].z - last.z) < 1e-6);
      assert(edge.length > 0);
    }
  });

  await test('path finding returns a connected route', () => {
    const { graph } = createRoadNetwork(3);
    const goal = graph.nodes.length - 1;
    const path = findPath(graph, 0, goal);
    assert(graph.edges[path[0]].from === 0 && graph.edges[path[path.length - 1]].to === goal);
    for (let i = 1; i < path.length; i++) assert(graph.edges[path[i]].from === graph.edges[path[i - 1]].to);
  });

  await test('terrain stays under roads, dips into the sea and rises at the edges', () => {
    for (const seed of SEEDS) {
      const network = createRoadNetwork(seed);
      const terrain = createTerrain(seed, network);
      for (const rect of [network.cityRect, ...network.outerRects]) {
        for (let x = rect.x0 - 8; x <= rect.x1 + 8; x += 7) {
          for (let z = rect.z0 - 8; z <= rect.z1 + 8; z += 7) {
            assert(terrain.height(x, z) <= -0.09, `ground above road at ${x},${z}`);
          }
        }
      }
      assert(terrain.height(-400, 0) < SEA_LEVEL - 3);
      for (const [x, z] of [[500, 0], [0, 500], [0, -500]]) assert(terrain.height(x, z) > 12, `low edge ${x},${z}`);
    }
  });
}
