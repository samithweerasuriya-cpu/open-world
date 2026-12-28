import { buildLayer } from '../src/world/chunk-builder.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { GROUND } from '../src/world/surfaces.js';
import { groundAt, SURFACES } from '../src/world/underfoot.js';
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

  await test('what is underfoot is what is drawn there', () => {
    const DRAWN = {
      [GROUND.asphalt]: ['asphalt'], [GROUND.pavement]: ['pavement'], [GROUND.kerb]: ['pavement'], [GROUND.grass]: ['grass'],
      [GROUND.deckAcrossX]: ['planks'], [GROUND.deckAcrossZ]: ['planks'], [GROUND.terrain]: ['soil', 'sand'],
    };
    assert(Object.keys(DRAWN).length === Object.keys(GROUND).length, 'a new kind of ground needs a surface');
    for (const seed of [1, 7]) {
      const plan = createCityPlan(seed);
      const seen = new Set();
      let compared = 0;
      for (const chunk of flatten(plan)) {
        // Only the ground: buildings take long and are not walked on.
        const group = buildLayer('far', { ...chunk, buildings: [], structures: [], markings: [] }, plan, {});
        const triangles = [];
        for (const { geometry } of group.children) {
          const surface = geometry.getAttribute('surface');
          if (!surface) continue;
          const p = geometry.getAttribute('position');
          for (let i = 0; i < p.count; i += 3) {
            const area = (p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i));
            if (Math.abs(area) > 1e-4) triangles.push([0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]).concat(area, surface.getX(i)));
          }
          geometry.dispose();
        }
        /** Kind and height of the highest triangle over a point. */
        const drawnAt = (x, z) => {
          let top = null;
          for (const [a, b, c, area, kind] of triangles) {
            const v = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
            const w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
            if (v < 0 || w < 0 || v + w > 1) continue;
            const y = a[1] + v * (b[1] - a[1]) + w * (c[1] - a[1]);
            if (!top || y > top.y) top = { y, kind };
          }
          return top;
        };
        for (let i = 0; i < 150; i++) {
          // Spread evenly without repeating a grid, so narrow kerbs are met too.
          const x = (chunk.cx + ((i * 0.7548776662) % 1)) * 128;
          const z = (chunk.cz + ((i * 0.5698402910) % 1)) * 128;
          const top = drawnAt(x, z);
          if (!top) continue;
          const found = groundAt(plan, x, z, top.y);
          assert(DRAWN[top.kind].includes(found), `seed ${seed}: ${found} at ${x.toFixed(1)}, ${z.toFixed(1)}, but kind ${top.kind} is drawn`);
          if (top.kind === GROUND.terrain) assert((found === 'sand') === (x < plan.network.cityRect.x0 - 12), `seed ${seed}: ${found} at ${x.toFixed(1)}`);
          assert(groundAt(plan, x, z, top.y + (top.kind === GROUND.terrain ? 4 : 1.2)) === 'pavement', 'on top of something');
          seen.add(found);
          compared += 1;
        }
      }
      const expected = plan.network.blocks.some((b) => b.park) ? SURFACES : SURFACES.filter((s) => s !== 'grass');
      assert(expected.every((s) => seen.has(s)), `seed ${seed}: met only ${[...seen]}`);
      assert(compared > 12000, `seed ${seed}: only ${compared} points`);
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
