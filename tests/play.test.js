import { planCourse } from '../src/activities/race-course.js';
import { createRecords, formatTime } from '../src/activities/race.js';
import { createAutoQuality } from '../src/core/auto-quality.js';
import { LOCATION_TYPES } from '../src/names.js';
import { nearestLanePoint } from '../src/roads/lane-graph.js';
import { createSave } from '../src/save/save.js';
import { createSettings } from '../src/save/settings.js';
import { createNavigation, createRouteGraph, planRoute } from '../src/ui/navigation.js';
import { streetAt } from '../src/ui/street-sign.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { planLocations } from '../src/world/locations.js';
import { assert } from './run.js';

const SEEDS = [1, 2, 7, 42, 99, 1234];
const plans = new Map(SEEDS.map((seed) => [seed, createCityPlan(seed)]));
const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
};

export default async function (test) {
  await test('the race is one drivable loop with sensible checkpoints', () => {
    for (const [seed, plan] of plans) {
      const course = planCourse(plan);
      const { checkpoints, points, length, start } = course;
      assert(JSON.stringify(course) === JSON.stringify(planCourse(plan)), `seed ${seed}: not repeatable`);
      assert(length > 900 && length < 3500, `seed ${seed}: ${length.toFixed(0)} m`);
      assert(checkpoints.length >= 7 && checkpoints.length <= 24, `seed ${seed}: ${checkpoints.length} checkpoints`);
      const finish = checkpoints[checkpoints.length - 1];
      assert(Math.hypot(finish.x - start.x, finish.z - start.z) < finish.radius, `seed ${seed}: finish is off the start line`);
      let at = 0;
      for (const c of checkpoints) {
        assert(plan.terrain.isPaved(c.x, c.z), `seed ${seed}: checkpoint off the road`);
        assert(c.at > at, `seed ${seed}: checkpoints out of order`);
        assert(Math.hypot(points[c.at].x - c.x, points[c.at].z - c.z) < c.radius, `seed ${seed}: route misses a checkpoint`);
        at = c.at;
      }
    }
  });

  await test('12 to 15 locations, all inside the map, each a known type', () => {
    for (const [seed, plan] of plans) {
      const places = planLocations(plan, planCourse(plan));
      assert(places.length >= 12 && places.length <= 15, `seed ${seed}: ${places.length} locations`);
      assert(new Set(places.map((p) => p.id)).size === places.length, `seed ${seed}: repeated id`);
      for (const p of places) {
        assert(p.name && LOCATION_TYPES[p.type], `seed ${seed}: ${p.id} has no name or type`);
        assert(Math.abs(p.x) < 500 && Math.abs(p.z) < 500, `seed ${seed}: ${p.id} is off the map`);
      }
      assert(JSON.stringify(places) === JSON.stringify(planLocations(plan, planCourse(plan))));
    }
  });

  await test('routes join up and are only planned again off the route', () => {
    const { network } = plans.get(1);
    const before = JSON.stringify(network.graph);
    const graph = createRouteGraph(network.graph);
    assert(JSON.stringify(network.graph) === before, 'the shared lane graph must not change');
    const route = planRoute(graph, { x: -70, z: 60 }, { x: 200, z: -250 });
    // Never far off the shortest way along the grid.
    for (const [from, to] of [[[-70, 60], [200, -250]], [[-64, 60], [-245, -50]], [[270, 300], [-245, -370]], [[405, 0], [-100, 10]]]) {
      const points = planRoute(graph, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });
      let length = 0;
      for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      const grid = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]);
      assert(length < grid * 1.35 + 120, `${from} to ${to}: ${length.toFixed(0)} m for ${grid} m`);
    }
    for (let i = 1; i < route.length; i++) {
      const gap = Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
      assert(gap < 160, `gap of ${gap.toFixed(0)} m`);
    }
    const focus = { position: { x: -70, z: 60 }, velocity: { x: 0, z: 0 } };
    const navigation = createNavigation({ plan: plans.get(1), focus, hud: { toast() {} } });
    navigation.set(200, -250);
    for (const p of navigation.route.slice(1, -1)) {
      Object.assign(focus.position, p);
      navigation.fixedUpdate(1);
    }
    assert(navigation.plans === 1, `planned ${navigation.plans} times while on the route`);
    navigation.set(200, -250);
    const { plans: planned } = navigation;
    Object.assign(focus.position, { x: focus.position.x - 90, z: focus.position.z + 90 });
    navigation.fixedUpdate(1);
    navigation.fixedUpdate(1);
    assert(navigation.plans === planned + 1, 'leaving the route plans it once');
    Object.assign(focus.position, { x: 200, z: -250 });
    navigation.fixedUpdate(1);
    assert(navigation.waypoint === null, 'arriving clears the waypoint');
  });

  await test('street names follow the road and stay put at junctions', () => {
    const { network } = plans.get(1);
    const a = network.segments.find((s) => s.axis === 'x');
    const j = network.junctions[a.a];
    const along = streetAt(network, j.x + 40, j.z);
    assert(along && streetAt(network, j.x, j.z, along) === along);
    const cross = streetAt(network, j.x, j.z + 40);
    assert(cross && cross !== along && streetAt(network, j.x, j.z, cross) === cross);
    assert(streetAt(network, -400, 0) === null, 'no street at sea');
    for (const edge of network.graph.edges) {
      if (edge.kind !== 'lane') continue;
      const p = edge.points[0];
      assert(streetAt(network, p.x, p.z), `unnamed road at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
    }
    assert(nearestLanePoint(network.graph, 0, 0));
  });

  await test('best times are kept per car and per city', () => {
    const storage = memory();
    const one = createRecords(createSave(storage), 1);
    assert(one.best('coupe') === null);
    assert(one.submit('coupe', 80) && !one.submit('coupe', 90) && one.submit('coupe', 70.5));
    assert(one.submit('saloon', 99));
    const later = createRecords(createSave(storage), 1);
    assert(later.best('coupe') === 70.5 && later.best('saloon') === 99);
    assert(createRecords(createSave(storage), 2).best('coupe') === null);
    assert(formatTime(83.45) === '1:23.4' && formatTime(5) === '0:05.0');
  });

  await test('settings survive a reload and ignore damaged values', () => {
    const storage = memory();
    const first = createSettings(createSave(storage));
    assert(first.values.quality === 'auto' && first.values.sensitivity === 1);
    first.set('quality', 'low');
    first.set('sensitivity', 1.5);
    first.set('invertY', true);
    const { values } = createSettings(createSave(storage));
    assert(values.quality === 'low' && values.sensitivity === 1.5 && values.invertY === true);
    const broken = createSave(memory());
    broken.set('settings', { quality: 'ultra', sensitivity: 'fast', invertY: 3 });
    assert(JSON.stringify(createSettings(broken).values) === '{"quality":"auto","sensitivity":1,"invertY":false}');
  });

  await test('a save file brings settings and best times back', () => {
    const from = createSave(memory());
    createSettings(from).set('invertY', true);
    createRecords(from, 7).submit('coupe', 70.5);
    const storage = memory();
    const to = createSave(storage);
    createRecords(to, 1).submit('saloon', 99);
    const { data, times } = to.checkFile(from.toFile());
    assert(times === 1 && createRecords(to, 1).best('saloon') === 99, 'checking must change nothing');
    assert(to.replace(data));
    const later = createSave(storage);
    assert(createSettings(later).values.invertY === true && createRecords(later, 7).best('coupe') === 70.5);
    assert(createRecords(later, 1).best('saloon') === null, 'the old save must be gone');
    const blocked = createSave({ getItem: () => null, setItem() { throw new Error(); } });
    assert(blocked.replace(data) === false && createRecords(blocked, 7).best('coupe') === null);
  });

  await test('a save file that is not one, is damaged or is newer is refused', () => {
    const save = createSave(memory());
    const file = (extra) => JSON.stringify({ format: 'open-world-save', version: 1, ...extra });
    assert(save.checkFile(file({})).data, 'an empty save is fine');
    const bad = ['', '{nope', 'null', '[]', '3', '{}', '{"version":1}', file({ version: 2 }), file({ version: 0 }), file({ version: '1' }),
      file({ settings: 5 }), file({ settings: [] }), file({ races: [] }), file({ races: { 1: 'fast' } }), file({ races: { x: {} } }),
      file({ races: { 1: { coupe: -5 } } }), file({ races: { 1: { coupe: '70' } } }), file({ races: { 1: { coupe: null } } }),
      '{"format":"open-world-save","version":1,"races":{"__proto__":{"coupe":1}}}', ' '.repeat(300000)];
    for (const text of bad) assert(save.checkFile(text).error, `accepted: ${text.slice(0, 80)}`);
    assert(!('extra' in save.checkFile(file({ extra: 1 })).data), 'unknown parts are left out');
  });

  await test('auto quality steps down after several slow seconds, and only on auto', () => {
    let level = 'medium';
    let changes = 0;
    const auto = createAutoQuality({ level: () => level, lower: (name) => { level = name; changes += 1; } });
    const run = (seconds, ms) => {
      for (let t = 0; t < seconds; t += ms / 1000) auto.update(ms / 1000);
    };
    run(20, 33);
    assert(changes === 0, 'a manual choice must stand');
    auto.enabled = true;
    run(20, 16.7);
    run(2, 33);
    run(5, 16.7);
    auto.update(3);
    assert(changes === 0, 'short dips and hidden windows are ignored');
    run(6, 33);
    assert(level === 'low' && changes === 1);
    run(30, 33);
    assert(changes === 1, 'nothing below low');
  });
}
