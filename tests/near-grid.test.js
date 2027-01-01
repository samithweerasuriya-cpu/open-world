import * as exact from '../src/core/exact-math.js';
import { createRng } from '../src/core/rng.js';
import { nearestLanePoint } from '../src/roads/lane-graph.js';
import { linesNear } from '../src/roads/near-grid.js';
import { nearestRoad } from '../src/roads/nearest-road.js';
import { closestOn, lengthsOf } from '../src/roads/polyline.js';
import { createRoadNetwork } from '../src/roads/road-network.js';
import { createPavements } from '../src/walkers/pavements.js';
import { blockAt } from '../src/world/block-shapes.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { insidePolygon } from '../src/world/polygon.js';
import { assert } from './run.js';

const SEEDS = [1, 2, 3, 5, 7, 11, 42, 99, 500, 1234];

// The same questions, answered by looking at everything.
const roadOfAll = (network, x, z) => {
  let best = { beyond: Infinity };
  for (const segment of network.segments) {
    const found = closestOn(segment, x, z);
    if (found.distance - segment.half < best.beyond) best = { ...found, beyond: found.distance - segment.half, segment };
  }
  return best;
};
const laneOfAll = (graph, x, z) => {
  let best = null;
  for (const edge of graph.edges) {
    if (edge.kind !== 'lane') continue;
    const found = closestOn(edge, x, z);
    if (!best || exact.clearlyLess(found.distance, best.distance)) best = { ...found, edge };
  }
  return best;
};
const same = (a, b) => ['x', 'z', 'dirX', 'dirZ', 'along', 'across', 'distance'].every((key) => a[key] === b[key]);

/** Places in and round the city, on the streets themselves, and on corners of the squares. */
function* places(network, rng, count) {
  for (let i = 0; i < count; i++) yield [rng.range(-620, 620), rng.range(-620, 620)];
  for (const { points } of network.segments) for (const { x, z } of points) yield [x, z];
  for (let x = -512; x <= 512; x += 64) for (let z = -512; z <= 512; z += 64) yield [x, z];
  yield* [[0, 5000], [-9000, 12], [4096, -4096]];
}

export default async function nearGridTests(test) {
  await test('the grid finds the same street and the same lane as a search through all of them', () => {
    for (const seed of SEEDS) {
      const network = createRoadNetwork(seed);
      for (const [x, z] of places(network, createRng('near-grid', seed), 700)) {
        const [road, all] = [nearestRoad(network, x, z), roadOfAll(network, x, z)];
        assert(road.segment === all.segment && road.beyond === all.beyond && same(road, all), `street, city ${seed}, ${x},${z}`);
        const [lane, any] = [nearestLanePoint(network.graph, x, z), laneOfAll(network.graph, x, z)];
        assert(lane.edge === any.edge && same(lane, any), `lane, city ${seed}, ${x},${z}`);
      }
    }
  });

  await test('the same pavement and the same block as well', () => {
    for (const seed of [1, 7, 42]) {
      const plan = createCityPlan(seed);
      const { walks, nearest } = createPavements(plan);
      for (const [x, z] of places(plan.network, createRng('near-grid', seed), 1500)) {
        for (const most of [2.4, 16]) {
          let best = null;
          for (const walk of walks) {
            const found = closestOn(walk, x, z);
            if (found.distance < most && (!best || found.distance < best.distance)) best = { ...found, walk };
          }
          const near = nearest(x, z, most);
          assert(near?.walk === best?.walk && near?.s === best?.along && near?.distance === best?.distance, `pavement, city ${seed}, ${x},${z}`);
        }
        const block = plan.network.blocks.find((one) => x >= one.x0 && x <= one.x1 && z >= one.z0 && z <= one.z1 && insidePolygon(one.points, x, z)) ?? null;
        assert(blockAt(plan.network, x, z) === block, `block, city ${seed}, ${x},${z}`);
      }
    }
  });

  await test('what a search looks at does not grow with the map', () => {
    const grid = (n) => {
      const lines = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) {
        for (const points of [[{ x: i * 80, z: j * 80 }, { x: i * 80, z: j * 80 + 80 }], [{ x: j * 80, z: i * 80 }, { x: j * 80 + 80, z: i * 80 }]]) lines.push({ points, lengths: lengthsOf(points) });
      }
      return lines;
    };
    const [small, large] = [grid(8), grid(40)].map((lines) => [linesNear(lines, 270, 300).length, lines.length]);
    assert(large[1] > small[1] * 20 && large[0] === small[0] && large[0] < 20, `${small} and ${large}`);
  });
}
