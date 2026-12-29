import { buildLayer } from '../src/world/chunk-builder.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { blockAt } from '../src/world/block-shapes.js';
import { distanceToEdge, insidePolygon } from '../src/world/polygon.js';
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

  await test('collisions are unchanged', () => {
    // New numbers here also mean a new CONTENT_VERSION in world/city-plan.js, or old results of the small activities are compared.
    const all = { 1: 4040354333, 2: 3683571217, 7: 2337372744, 42: 1265936576, 99: 3238207776 };
    const withoutProps = { 1: 3737536547, 2: 1303429459, 7: 1165514973, 42: 3103421209, 99: 3417292451 };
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
        for (let i = 1; i < 150; i++) {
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
      assert(SURFACES.every((s) => seen.has(s)), `seed ${seed}: met only ${[...seen]}`);
      assert(compared > 12000, `seed ${seed}: only ${compared} points`);
    }
  });

  await test('parked cars are on tarmac, clear of lanes, one starter of each type', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      assert(plan.spawn.cars.length === 3 && plan.parking.length > 40);
      for (const spot of [...plan.parking, ...plan.spawn.cars]) {
        assert(plan.terrain.isPaved(spot.x, spot.z));
        if (spot.y) {
          const block = blockAt(plan.network, spot.x, spot.z);
          assert(block?.place?.use === 'carPark' && insidePolygon(block.place.points, spot.x, spot.z), 'only a car park has cars off the street');
          continue;
        }
        assert(!blockAt(plan.network, spot.x, spot.z) && plan.network.blocks.every((b) => distanceToEdge(b.points, spot.x, spot.z) > 1), 'parked on the pavement');
      }
    }
  });
}
