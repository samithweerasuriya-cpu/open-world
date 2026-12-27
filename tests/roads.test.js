import { SEA_LEVEL } from '../src/config.js';
import { hashSeed } from '../src/core/rng.js';
import { findPath, nearestLanePoint } from '../src/roads/lane-graph.js';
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

export default async function (test) {
  await test('road grid and lane graph match the approved v0.1 layout', () => {
    // Fingerprints from before the city was reskinned. Update only for a deliberate change.
    const approved = { 1: 916128781, 2: 3113862890, 7: 792595634, 42: 599896049, 99: 1334451488 };
    for (const [seed, hash] of Object.entries(approved)) {
      assert(hashSeed(JSON.stringify(createRoadNetwork(Number(seed)).graph)) === hash, `seed ${seed} changed`);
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
    const segment = segments.find((s) => s.axis === 'x');
    const a = junctions[segment.a];
    const lane = nearestLanePoint(graph, a.x + 30, a.z + 1.75);
    assert(lane.dirX === 1, 'eastbound traffic must be on the south side');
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
