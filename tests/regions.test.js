import { planRing } from '../src/activities/race-course.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { attachEast, planEast } from '../src/world/regions.js';
import { createRoutes } from '../src/traffic/routes.js';
import { groundAt } from '../src/world/underfoot.js';
import { assert } from './run.js';

export default async function regions(test) {
  await test('feet and tyres meet asphalt across all four ring bends', async () => {
    const plan = createCityPlan(2);
    attachEast(plan, await planEast(plan, () => null));
    const bends = plan.network.segments.filter((s) => s.rural && s.points.length > 2);
    assert(bends.length === 4, 'four curves');
    for (const bend of bends) {
      for (let i = 1; i < bend.points.length; i++) {
        const a = bend.points[i - 1], b = bend.points[i];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        for (const offset of [-10, -4, 0, 4, 10]) {
          const x = (a.x + b.x) / 2 + offset * (b.z - a.z) / length;
          const z = (a.z + b.z) / 2 - offset * (b.x - a.x) / length;
          assert(groundAt(plan, x, z, 0) === (Math.abs(offset) < 5 ? 'asphalt' : 'soil'), 'surface at ' + x + ',' + z);
        }
      }
    }
  });

  await test('old objects leave the east exit and both shoulders clear in 100 cities', async () => {
    for (let seed = 1; seed <= 100; seed++) {
      const plan = createCityPlan(seed);
      const region = await planEast(plan, () => null);
      const fresh = new Set([...region.props, ...region.structures]);
      attachEast(plan, region);
      for (const chunk of plan.chunks.values()) {
        if (chunk.cx < 3 || chunk.cx > 4) continue;
        for (const p of [...chunk.props, ...chunk.structures]) {
          if (fresh.has(p) || p.x < 405 || p.x > 520 || p.y > 10) continue;
          assert(Math.abs(p.z - region.z) > 6 + (p.sz / 2 || p.scale), seed + ': ' + (p.type ?? p.shape) + ' at ' + p.x + ',' + p.z);
        }
      }
    }
  });
  await test('the east road joins the city in both directions without renumbering existing lanes', async () => {
    for (const seed of [1, 2, 3, 5, 7, 11, 42, 99, 500, 1234]) {
      const plan = createCityPlan(seed);
      const old = plan.network;
      const region = await planEast(plan, () => { throw Error('no worker'); });
      attachEast(plan, region);
      for (const sign of [-1, 1]) {
        assert(plan.terrain.height(300, sign * 499) > 15, 'ridge behind city');
        assert(plan.terrain.height(620, sign * 499) === -0.1, 'open ring road');
      }
      const { network } = plan;
      const routes = createRoutes(network);
      const course = planRing(network);
      assert(course.length > 4300 && course.checkpoints.length > 30, 'a full circuit');
      assert(course.points.every((p) => plan.terrain.isPaved(p.x, p.z)), 'road under the whole route');
      assert(plan.terrain.height(980, 385) < -3 && plan.terrain.waterDepth(980, -3, 385) > 2, 'deep lake');
      assert(region.walks.length >= 4 && region.props.some((p) => p.type === 'bench'), 'places to walk and sit');
      for (const p of region.props) if (p.type.startsWith('tree')) {
        assert(!plan.terrain.isPaved(p.x, p.z), 'tree on road at ' + p.x + ',' + p.z);
      }
      const last = routes.lanes.length - 1;
      assert(network.segments.length > old.segments.length && plan.chunks.has('10,6'), 'larger world');
      assert(old.graph.edges.every((e) => network.graph.edges[e.id] === e), 'original edges');
      assert(routes.find(0, last, () => true) && routes.find(last, 0, () => true), 'both ways ' + seed);
    }
  });
}
