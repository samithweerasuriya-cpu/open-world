import { createCityPlan } from '../src/world/city-plan.js';
import { colliderHash } from './layout-hash.js';
import { assert } from './run.js';

const SEEDS = [1, 2, 7, 42];
const flatten = (plan) => [...plan.chunks.values()];

export default async function (test) {
  await test('same seed gives the same city', () => {
    const text = (seed) => {
      const plan = createCityPlan(seed);
      return JSON.stringify([flatten(plan), plan.parking, plan.spawn]);
    };
    assert(text(5) === text(5));
    assert(text(5) !== text(6));
  });

  await test('buildings stay on their pavement', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      let count = 0;
      for (const chunk of flatten(plan)) {
        for (const b of chunk.buildings) {
          count += 1;
          const { sx, sz } = b.tiers[0];
          if (b.x > plan.network.cityRect.x1) continue; // works in the outskirts
          const block = plan.network.blocks.find((k) => b.x > k.x0 && b.x < k.x1 && b.z > k.z0 && b.z < k.z1);
          assert(block, `seed ${seed}: building on a road`);
          assert(b.x - sx / 2 >= block.x0 + 3 && b.x + sx / 2 <= block.x1 - 3 && b.z - sz / 2 >= block.z0 + 3 && b.z + sz / 2 <= block.z1 - 3, `seed ${seed}: pavement blocked`);
        }
      }
      assert(count > 150, `seed ${seed}: only ${count} buildings`);
    }
  });

  await test('structures and trees stay off the roads', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      const { cityRect, outerRects, blocks } = plan.network;
      const hits = (r, x, z, hx, hz) => x + hx > r.x0 && x - hx < r.x1 && z + hz > r.z0 && z - hz < r.z1;
      for (const chunk of flatten(plan)) {
        for (const s of chunk.structures) {
          if (!s.solid) continue;
          const hx = s.sx / (s.shape === 'box' ? 2 : 1);
          const hz = s.shape === 'box' ? s.sz / 2 : s.sx;
          assert(![cityRect, ...outerRects].some((r) => hits(r, s.x, s.z, hx, hz)), `seed ${seed}: structure on a road at ${s.x},${s.z}`);
        }
        for (const p of chunk.props) {
          if (p.type === 'vent' || !hits(cityRect, p.x, p.z, 0, 0)) continue;
          assert(blocks.some((b) => hits(b, p.x, p.z, 0, 0)), `seed ${seed}: ${p.type} on the road at ${p.x},${p.z}`);
        }
      }
    }
  });

  await test('collisions are unchanged', () => {
    const all = { 1: 3371907961, 2: 4273112840, 7: 2503027775, 42: 821674346, 99: 3157698256 };
    const withoutProps = { 1: 1655012357, 2: 2285306254, 7: 3659539180, 42: 854738544, 99: 1098611149 };
    for (const seed of Object.keys(all)) {
      const plan = createCityPlan(Number(seed));
      assert(colliderHash(plan, false) === withoutProps[seed], `seed ${seed}: ground, buildings or structures moved`);
      assert(colliderHash(plan) === all[seed], `seed ${seed}: props moved`);
    }
  });

  await test('parked cars are on tarmac, clear of lanes, one starter of each type', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      assert(plan.spawn.cars.length === 3 && plan.parking.length > 40);
      for (const spot of [...plan.parking, ...plan.spawn.cars]) {
        assert(plan.terrain.isPaved(spot.x, spot.z));
        assert(!plan.network.blocks.some((b) => spot.x > b.x0 - 1 && spot.x < b.x1 + 1 && spot.z > b.z0 - 1 && spot.z < b.z1 + 1), 'parked on the pavement');
      }
    }
  });
}
