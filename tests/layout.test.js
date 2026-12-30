import { nearestRoad } from '../src/roads/nearest-road.js';
import { pointAlong, tightestRadius } from '../src/roads/polyline.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { areaOf, centreOf, distanceToEdge, insidePolygon } from '../src/world/polygon.js';
import { cornersOf } from '../src/world/footprint.js';
import { footprint, PROP_BEHAVIOUR } from '../src/world/prop-behaviour.js';
import { assert } from './run.js';

const SEEDS = [1, 2, 3, 5, 7, 11, 42, 99, 500, 1234];

/** The shape of the city on ten seeds. The fingerprints elsewhere may only be renewed when all of this holds. */
export default async function (test) {
  const plans = new Map(SEEDS.map((seed) => [seed, createCityPlan(seed)]));
  const each = (check) => () => {
    for (const [seed, plan] of plans) check(plan, plan.network, `seed ${seed}`);
  };

  await test('every city has bent streets, a roundabout, dead ends, T-junctions and a long avenue', each((plan, { junctions, segments, roads }, seed) => {
    const count = (list, fits) => list.filter(fits).length;
    assert(count(junctions, (j) => j.roundabout && j.arms.length >= 3) === 1, `${seed}: roundabout`);
    assert(count(junctions, (j) => j.arms.length === 1 && j.circle) >= 1, `${seed}: dead ends`);
    assert(count(junctions, (j) => j.arms.length === 3) >= 15, `${seed}: T-junctions`);
    const bent = count(segments, (s) => s.points.length > 2);
    assert(bent > segments.length * 0.5 && bent < segments.length, `${seed}: ${bent} of ${segments.length} bend`);
    const long = roads.find((r) => r.axis === 'd');
    assert(segments.filter((s) => s.roadId === long.id).reduce((sum, s) => sum + s.length, 0) > 230, `${seed}: long avenue`);
    for (const s of segments) assert(tightestRadius(s.points) > 25, `${seed}: segment ${s.id} bends too sharply`);
  }));

  await test('streets are clear of blocks, and the ground has no gaps', each((plan, network, seed) => {
    const { blocks, segments, graph, cityRect } = network;
    for (const block of blocks) {
      for (const [name, pieces, area] of [['solid', block.solid, block.area], ['drawn', [...block.paving, ...block.kerb], block.area]]) {
        const sum = pieces.reduce((all, piece) => all + areaOf(piece.points), 0);
        assert(Math.abs(sum - area) < 0.02 + area * 1e-5, `${seed}: block ${block.id} ${name} ground covers ${sum.toFixed(2)} of ${area.toFixed(2)}`);
        for (const piece of pieces) assert(areaOf(piece.points) > -1e-6, `${seed}: a piece lies upside down`);
      }
      if (block.kind === 'island') continue;
      block.points.forEach((p, i) => {
        if (block.sides[i].type !== 'road') return;
        const road = nearestRoad(network, p.x, p.z);
        assert(road.beyond > -0.06, `${seed}: block ${block.id} lies ${(-road.beyond).toFixed(2)} m on the road at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
      });
    }
    // Streets and blocks together fill the city: every spot off the road by half a metre is on a block.
    for (let i = 0; i < 4000; i++) {
      const x = cityRect.x0 + ((i * 0.7548776662) % 1) * (cityRect.x1 - cityRect.x0);
      const z = cityRect.z0 + ((i * 0.5698402910) % 1) * (cityRect.z1 - cityRect.z0);
      const on = blocks.filter((b) => insidePolygon(b.points, x, z)).length;
      const { beyond, segment, along } = nearestRoad(network, x, z);
      assert(on < 2 || blocks.some((b) => distanceToEdge(b.points, x, z) < 0.02), `${seed}: two blocks overlap at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      const nearEnd = along < Math.max(24, segment.startClear + 6) || segment.length - along < Math.max(24, segment.endClear + 6);
      if (beyond > 0.5 && !nearEnd) assert(on === 1, `${seed}: nothing but asphalt at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    for (const { points, kind } of graph.edges) {
      for (const p of points) {
        assert(!blocks.some((b) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1 && insidePolygon(b.points, p.x, p.z)), `${seed}: a ${kind} runs over the pavement at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
      }
    }
    assert(segments.every((s) => s.length - s.startClear - s.endClear >= 9));
  }));

  await test('lanes follow the bends without kinks, no faster than the bend allows', each((plan, { graph }, seed) => {
    for (const edge of graph.edges) {
      const radius = tightestRadius(edge.points);
      assert(edge.speed > 0 && (edge.speed <= 7.01 || edge.speed ** 2 / radius < 4.05), `${seed}: edge ${edge.id} too fast`);
      if (edge.kind !== 'lane') continue;
      for (let s = 2; s < edge.length - 2; s += 3) {
        const [a, b] = [pointAlong(edge, s - 2), pointAlong(edge, s + 2)];
        assert(a.dirX * b.dirX + a.dirZ * b.dirZ > 0.985, `${seed}: kink in lane ${edge.id}`);
      }
    }
  }));

  await test('buildings stand on their own block, behind the pavement', each((plan, { blocks, cityRect }, seed) => {
    let count = 0;
    for (const { buildings } of plan.chunks.values()) {
      for (const b of buildings) {
        if (b.x > cityRect.x1) continue; // works in the outskirts
        if (b.zone === 'quay') {
          const [deck] = plan.decks;
          assert(b.x - b.tiers[0].sx / 2 > deck.x0 + 5 && b.x + b.tiers[0].sx / 2 < deck.x1, `${seed}: a shop on the quay leaves no way past it`);
          continue;
        }
        count += 1;
        const block = blocks.find((k) => insidePolygon(k.points, b.x, b.z));
        assert(block?.kind === 'block' && !(block.place && insidePolygon(block.place.points, b.x, b.z)), `${seed}: a building outside the blocks`);
        const corners = cornersOf(b, b.tiers[0]);
        corners.forEach((p, i) => {
          const q = corners[(i + 1) % 4];
          for (const t of [0, 0.2, 0.4, 0.6, 0.8]) {
            const [x, z] = [p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t];
            assert(insidePolygon(block.points, x, z) && distanceToEdge(block.points, x, z) > 3.4, `${seed}: pavement blocked at ${x.toFixed(0)}, ${z.toFixed(0)}`);
          }
        });
        for (const t of b.tiers.slice(1)) for (const p of cornersOf(b, t)) assert(insidePolygon(corners, p.x, p.z) || distanceToEdge(corners, p.x, p.z) < 0.01, `${seed}: a tower hangs over its foot`);
        assert(b.fronts.length || b.lanes.length || b.face === null, `${seed}: a face to nowhere`);
      }
    }
    assert(count > 300, `${seed}: only ${count} buildings`);
  }));

  await test('structures and trees stay off the roads', each((plan, { cityRect, outerRects, blocks }, seed) => {
    const hits = (r, x, z, hx, hz) => x + hx > r.x0 && x - hx < r.x1 && z + hz > r.z0 && z - hz < r.z1;
    for (const chunk of plan.chunks.values()) {
      for (const s of chunk.structures) {
        if (!s.solid) continue;
        const hx = s.sx / (s.shape === 'box' ? 2 : 1);
        const hz = s.shape === 'box' ? s.sz / 2 : s.sx;
        const inBlock = blocks.some((b) => insidePolygon(b.points, s.x, s.z) && distanceToEdge(b.points, s.x, s.z) > Math.hypot(hx, hz) / (s.shape === 'box' ? 1 : Math.SQRT2));
        assert(!outerRects.some((r) => hits(r, s.x, s.z, hx, hz)) && (inBlock || !hits(cityRect, s.x, s.z, hx, hz)), `${seed}: structure on a road at ${s.x},${s.z}`);
      }
      for (const p of chunk.props) {
        if (p.type === 'vent' || !hits(cityRect, p.x, p.z, 0, 0)) continue;
        assert(blocks.some((b) => insidePolygon(b.points, p.x, p.z)), `${seed}: ${p.type} on the road at ${p.x},${p.z}`);
      }
    }
  }));

  await test('no block is a copy of its neighbour', each((plan, { blocks }, seed) => {
    const list = blocks.filter((b) => b.kind === 'block').map((b) => ({ ...centreOf(b.points), area: b.area, w: b.x1 - b.x0, d: b.z1 - b.z0 }));
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (Math.hypot(a.x - b.x, a.z - b.z) > 140) return;
      assert(Math.abs(a.area - b.area) > 15 || Math.abs(a.w - b.w) > 1 || Math.abs(a.d - b.d) > 1, `${seed}: two blocks alike at ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);
    }));
  }));

  await test('every city has a park, a square and a car park, and alleys that lead through', each((plan, { blocks }, seed) => {
    const uses = blocks.flatMap((b) => (b.place ? [b.place.use] : [])).sort().join();
    assert(uses === 'carPark,park,square', `${seed}: ${uses}`);
    const props = [...plan.chunks.values()].flatMap((c) => c.props);
    const count = (type) => props.filter((p) => p.type === type).length;
    assert(count('stall') >= 5 && count('cafeTable') >= 10 && count('bench') >= 4, `${seed}: ${count('stall')} stalls, ${count('cafeTable')} tables, ${count('bench')} benches`);
    assert(plan.parking.some((p) => p.y), `${seed}: an empty car park`);
    const alleys = blocks.filter((b) => b.alley);
    assert(alleys.length >= 5, `${seed}: ${alleys.length} alleys`);
    const buildings = [...plan.chunks.values()].flatMap((c) => c.buildings);
    for (const { alley: { x, z, dirX, dirZ }, inner } of alleys) {
      const at = (along, across) => [x + dirX * along - dirZ * across, z + dirZ * along + dirX * across];
      for (let s = -60; s <= 60; s += 1) {
        for (const across of [-1.2, 0, 1.2]) {
          const spot = at(s, across);
          if (!insidePolygon(inner, ...spot)) continue;
          assert(!buildings.some((b) => insidePolygon(cornersOf(b, b.tiers[0]), ...spot)), `${seed}: a house in the alley at ${spot}`);
          const thing = props.find((p) => PROP_BEHAVIOUR[p.type].shapes && footprint(p).some((c) => Math.hypot(c.x - spot[0], c.z - spot[1]) < c.r));
          assert(!thing, `${seed}: ${thing?.type} blocks the alley at ${spot}`);
        }
      }
    }
  }));
}
