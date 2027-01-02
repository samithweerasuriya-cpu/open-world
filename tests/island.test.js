import { planRing } from '../src/activities/race-course.js';
import { planBerths } from '../src/boats/berths.js';
import { SEA_LEVEL } from '../src/config.js';
import { CARGO, FUEL_BERTH, ISLAND_FINDS, ISLAND_PLACES, planFerry, TRACTOR } from '../src/island/places.js';
import { closestOn } from '../src/roads/polyline.js';
import { createRoutes } from '../src/traffic/routes.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { BRIDGE, ISLAND_YARDS, offIsland, riseAt, VALLEY } from '../src/world/island.js';
import { attachEast, attachIsland, planEast, planRegion, WALLS } from '../src/world/regions.js';
import { waveHeight } from '../src/world/sea-waves.js';
import { groundAt } from '../src/world/underfoot.js';
import { assert } from './run.js';

const noWorker = () => null;
const whole = async (seed) => {
  const plan = createCityPlan(seed);
  const old = { network: plan.network, height: plan.terrain.height };
  attachEast(plan, await planEast(plan, noWorker));
  const region = await planRegion('island', plan, noWorker);
  attachIsland(plan, region);
  return { plan, region, old };
};

export default async function (test) {
  await test('the island is planned the same every time, and its data can cross from a worker', async () => {
    const plan = createCityPlan(7);
    const [a, b] = [await planRegion('island', plan, noWorker), await planRegion('island', plan, noWorker)];
    assert(JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(structuredClone(a)) === JSON.stringify(a), 'plain and the same');
  });

  await test('nothing of the city stands on the road to the island in 100 cities', async () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { plan, region } = await whole(seed);
      const fresh = new Set([...region.props, ...region.structures, ...plan.region.props, ...plan.region.structures]);
      const roads = plan.network.segments.filter((s) => s.region === 'island');
      for (const chunk of plan.chunks.values()) {
        if ((chunk.cz + 1) * 128 < region.z - 96) continue;
        for (const p of [...chunk.props, ...chunk.structures]) {
          if (fresh.has(p) || p.z < region.z + 8) continue;
          const near = Math.min(...roads.map((s) => closestOn(s, p.x, p.z, {}).distance));
          assert(near > 6 + (p.sz / 2 || p.scale), `${seed}: ${p.type ?? p.shape} at ${p.x}, ${p.z}`);
          assert(Math.abs(p.x) > 500 || p.y < plan.terrain.height(p.x, p.z) + 1.5 || !p.type, `${seed}: ${p.type} floats at ${p.x}, ${p.z}`);
        }
      }
    }
  });

  await test('one can drive to the island and back, and every old lane keeps its number', async () => {
    for (const seed of [1, 2, 3, 5, 7, 11, 42, 99, 500, 1234]) {
      const { plan, old } = await whole(seed);
      const { network, terrain } = plan;
      assert(old.network.graph.edges.every((e) => network.graph.edges[e.id] === e), 'original lanes');
      const routes = createRoutes(network);
      const there = routes.lanes.length - 1;
      assert(there > 0 && routes.find(0, there, () => true) && routes.find(there, 0, () => true), `both ways ${seed}`);
      for (let x = -240; x < 396; x += 12) assert(terrain.height(x, 620) === -0.1 || x > 330, `the valley is flat at ${x}: ${terrain.height(x, 620)}`);
      assert(terrain.height(0, 520) === old.height(0, 520) && terrain.height(200, -499) === old.height(200, -499), 'the hills that are seen from the city stay');
      const course = planRing(network, 'island', [5, -1]);
      assert(course.length > 1900 && course.checkpoints.length > 15 && course.points.every((p) => terrain.isPaved(p.x, p.z)), 'a full circuit on tarmac');
      assert(course.points.every((p) => offIsland(p.x, p.z) < -20), 'the circuit stays on the island');
    }
  });

  await test('the bridge has no step, clears a boat and is known as a road', async () => {
    const { plan } = await whole(1);
    assert(riseAt(BRIDGE.x0, BRIDGE.z) === 0 && riseAt(BRIDGE.x1, BRIDGE.z) === 0 && riseAt(-420, BRIDGE.z) === BRIDGE.high);
    for (let x = BRIDGE.x0; x < BRIDGE.x1; x += 1) assert(Math.abs(riseAt(x + 1, BRIDGE.z) - riseAt(x, BRIDGE.z)) < 0.09, 'too steep');
    assert(groundAt(plan, -420, BRIDGE.z, BRIDGE.high) === 'asphalt' && groundAt(plan, -700, 400, -0.1) === 'asphalt' && groundAt(plan, -605, 450, -0.2) !== 'asphalt');
    assert(BRIDGE.high - 1.5 - SEA_LEVEL > 2.6, 'room for somebody in a boat');
  });

  await test('everything to do on the island lies where it can be reached', async () => {
    const { plan } = await whole(2);
    const { height } = plan.terrain;
    const dry = (x, z) => height(x, z) > -0.3 && offIsland(x, z) < -8;
    const inYard = (x, z) => ISLAND_YARDS.some(([a, b, c, d]) => Math.abs(x - a) < c && Math.abs(z - b) < d);
    for (const { x, z } of [TRACTOR, CARGO.start, CARGO.bay, ...Object.values(ISLAND_PLACES)]) assert(dry(x, z), `${x}, ${z}`);
    for (const [x, , z] of ISLAND_FINDS) assert(dry(x, z), `find ${x}, ${z}`);
    for (const [x, z] of CARGO.boxes) assert(inYard(x, z) && Math.hypot(x - CARGO.bay.x, z - CARGO.bay.z) > 50, 'boxes start outside the bay');
    const boxes = plan.island.structures.filter((s) => s.shape === 'box' && s.solid && s.y < 2);
    for (const [x, z] of [...CARGO.boxes, [TRACTOR.x, TRACTOR.z], [CARGO.bay.x, CARGO.bay.z], ...ISLAND_FINDS.map(([a, , b]) => [a, b])]) {
      assert(!boxes.some((s) => Math.abs(s.x - x) < s.sx / 2 + 0.5 && Math.abs(s.z - z) < s.sz / 2 + 0.5), `something stands at ${x}, ${z}`);
    }
    const { start, stops } = planFerry(planBerths(plan));
    for (const { x, z } of [FUEL_BERTH, start, ...stops]) assert(height(x, z) < SEA_LEVEL - 0.25, `dry at ${x}, ${z}: ${height(x, z)}`);
    assert(Math.abs(waveHeight(-605, 400, 3, 0.9, -240)) < 0.05 && !WALLS.some(([x0, x1, z0, z1]) => VALLEY.line.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)), 'flat at the beach, and no wall across the road');
  });
}
