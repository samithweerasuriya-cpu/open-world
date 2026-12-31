import { planCourse } from '../src/activities/race-course.js';
import { createRecords, formatTime } from '../src/activities/race.js';
import { createAutoQuality } from '../src/core/auto-quality.js';
import { createFrameLimit } from '../src/core/frame-limit.js';
import { LOCATION_TYPES } from '../src/names.js';
import { nearestLanePoint } from '../src/roads/lane-graph.js';
import { pointAlong } from '../src/roads/polyline.js';
import { createSave } from '../src/save/save.js';
import { createSettings } from '../src/save/settings.js';
import { createNavigation, planRoute } from '../src/ui/navigation.js';
import { createRouteGraph } from '../src/roads/route-graph.js';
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

  await test('16 to 19 locations, all inside the map, each a known type', () => {
    for (const [seed, plan] of plans) {
      const places = planLocations(plan, planCourse(plan));
      assert(places.length >= 16 && places.length <= 19, `seed ${seed}: ${places.length} locations`);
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
    for (const j of network.junctions) {
      const names = j.arms.map((arm) => {
        const segment = network.segments[arm.segment];
        const { x, z } = pointAlong(segment, arm.atStart ? arm.clear + 2 : segment.length - arm.clear - 2);
        return streetAt(network, x, z);
      });
      for (const name of names) assert(name && streetAt(network, j.x, j.z, name) === name, `${name} is lost at junction ${j.id}`);
      if (j.arms.length > 2 && j.x < 300) assert(new Set(names).size > 1, `one name at junction ${j.id}`);
    }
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
    broken.set('settings', { quality: 'best', sensitivity: 'fast', invertY: 3, frameLimit: 45, limitSuggested: 'yes', graphics: { shadows: 'best', distance: 4, clouds: 'low' }, volume: 'loud', effects: null, ambience: [], music: '1', muted: 1 });
    assert(JSON.stringify(createSettings(broken).values) === JSON.stringify(createSettings(createSave(memory())).values));
    broken.set('settings', { volume: 40, effects: -3, ambience: 0 });
    const { volume, effects, ambience } = createSettings(broken).values;
    assert(volume === 1 && effects === 0 && ambience === 0, 'volumes stay between 0 and 1');
  });

  await test('every setting survives a save file, and older saves keep their choices', () => {
    const chosen = { quality: 'low', fov: 61, sensitivity: 1.5, invertY: true, frameLimit: 30, limitSuggested: true, touch: { controls: 'off', size: 1.2, opacity: 0.5, left: true, gas: true, vibrate: false }, graphics: { shadows: 'ultra', edges: 'off' }, volume: 0.25, effects: 0, ambience: 0.7, music: 0.35, muted: true, sprint: 'toggle', keys: { horn: 'KeyB' }, pad: { hook: 15 }, motion: 'less', textSize: 1.2, hudSize: 1.3, dayLength: 48, hours24: false, weather: 'fog', padVibrate: false, drivingStyle: 'classic', gears: 'manual', damageDrives: false, police: false, freeGarage: true, startMoney: true };
    const from = createSave(memory());
    const settings = createSettings(from);
    assert(Object.keys(settings.values).sort().join() === Object.keys(chosen).sort().join(), 'a new setting must be added to this test');
    for (const [key, value] of Object.entries(chosen)) {
      assert(settings.values[key] !== value, `${key}: the test must change it`);
      settings.set(key, value);
    }
    const storage = memory();
    const to = createSave(storage);
    assert(to.replace(to.checkFile(from.toFile()).data));
    const { values } = createSettings(createSave(storage));
    for (const [key, value] of Object.entries(chosen)) assert(JSON.stringify(values[key]) === JSON.stringify(value), `${key} was lost`);

    const old = '{"format":"open-world-save","version":1,"settings":{"quality":"high","sensitivity":2,"invertY":true}}';
    assert(to.replace(to.checkFile(old).data));
    const kept = createSettings(createSave(storage)).values;
    assert(kept.quality === 'high' && kept.sensitivity === 2 && kept.invertY === true);
    assert(kept.frameLimit === null && kept.limitSuggested === false, 'an old save has made no choice here');

    // v0.1.2, from a file and straight from the browser: everything stays, and sound starts moderate.
    const before = { settings: { quality: 'ultra', sensitivity: 0.8, invertY: true, frameLimit: 30, limitSuggested: true }, races: { 7: { coupe: 70.5 } } };
    const browser = memory();
    browser.setItem('open-world:save', JSON.stringify({ version: 1, ...before }));
    assert(to.replace(to.checkFile(JSON.stringify({ format: 'open-world-save', version: 1, ...before })).data));
    for (const save of [createSave(browser), createSave(storage)]) {
      const now = createSettings(save).values;
      for (const [key, value] of Object.entries(before.settings)) assert(now[key] === value, `v0.1.2: ${key} was lost`);
      assert(createRecords(save, 7, '1.1').best('coupe') === 70.5, 'v0.1.2: the best time was lost');
      assert(createRecords(save, 7).best('coupe') === null, 'a time from other streets must not be compared');
      assert(now.touch.controls === 'auto' && now.touch.size === 1 && now.touch.vibrate === true);
      assert(now.volume === 0.5 && now.effects === 1 && now.ambience === 1 && now.music === 0.5 && now.muted === false);
    }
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

  await test('a real save of v0.1.1 keeps its settings and times, in the browser and as a file', () => {
    // As the released v0.1.1 stored it.
    const REAL = '{"version":1,"settings":{"quality":"medium","sensitivity":1.5,"invertY":true},"races":{"1":{"coupe":61.5,"saloon":70.25},"7":{"offroader":80}}}';
    const browser = memory();
    browser.setItem('open-world:save', REAL);
    const imported = memory();
    const { data, times } = createSave(imported).checkFile(REAL.replace('{', '{"format":"open-world-save",'));
    assert(times === 3 && createSave(imported).replace(data));
    for (const storage of [browser, imported]) {
      const save = createSave(storage);
      const { values } = createSettings(save);
      assert(values.quality === 'medium' && values.sensitivity === 1.5 && values.invertY === true, 'settings');
      assert(createRecords(save, 1).best('coupe') === null, 'an old time is not the best on the new streets');
      assert(createRecords(save, 1).submit('coupe', 99) && createRecords(save, 1).best('coupe') === 99, 'a slower first time counts');
      const again = createSave(storage); // written once in the new form
      assert(JSON.parse(storage.getItem('open-world:save')).version === 2);
      const old = (seed, car) => createRecords(again, seed, '1.1').best(car);
      assert(old(1, 'coupe') === 61.5 && old(1, 'saloon') === 70.25 && old(7, 'offroader') === 80, 'old times must be kept');
      assert(createRecords(again, 1).best('coupe') === 99);
      const file = createSave(memory()).checkFile(again.toFile());
      assert(file.times === 4 && JSON.stringify(file.data.races) === JSON.stringify(again.get('races')), 'all of it goes into a file');
    }
  });

  await test('a save file that is not one, is damaged or is newer is refused', () => {
    const save = createSave(memory());
    const file = (extra) => JSON.stringify({ format: 'open-world-save', version: 1, ...extra });
    assert(save.checkFile(file({})).data, 'an empty save is fine');
    const bad = ['', '{nope', 'null', '[]', '3', '{}', '{"version":1}', file({ version: 3 }), file({ version: 0 }), file({ version: '1' }),
      file({ settings: 5 }), file({ settings: [] }), file({ races: [] }), file({ races: { 1: 'fast' } }), file({ races: { x: {} } }),
      file({ races: { 1: { coupe: -5 } } }), file({ races: { 1: { coupe: '70' } } }), file({ races: { 1: { coupe: null } } }),
      '{"format":"open-world-save","version":1,"races":{"__proto__":{"coupe":1}}}', ' '.repeat(1600000)];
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

  /**
   * Plays through a real frame limit. `work`: milliseconds a picture takes; it appears at the next
   * refresh after that, and refreshes in between are lost, as in a browser.
   */
  const watch = ({ limit, hz = 60, start = 'medium', enabled = true, advise }) => {
    const frames = createFrameLimit(limit);
    const state = { level: start, changes: 0 };
    const auto = createAutoQuality({
      level: () => state.level, lower(name) { state.level = name; state.changes += 1; }, target: () => frames.target, advise,
    });
    auto.enabled = enabled;
    const refresh = 1000 / hz;
    let now = 0;
    let before = 0;
    state.play = (seconds, work) => {
      for (const end = now + seconds * 1000; now < end;) {
        const draws = frames.due(now);
        if (draws) {
          auto.update((now - before) / 1000);
          before = now;
        }
        now += refresh * (draws ? Math.max(1, Math.ceil(work / refresh - 1e-6)) : 1);
      }
      return state;
    };
    return state;
  };

  await test('auto at 30 fps stays on its level when frames are even, and steps down when they are slow', () => {
    for (const hz of [50, 60, 75, 90, 120, 144, 165, 240]) {
      for (const limit of [30, 60]) {
        if (limit > hz) continue; // no level can reach that
        const { changes } = watch({ limit, hz }).play(60, 4);
        assert(changes === 0, `${limit} fps at ${hz} Hz is even, but it stepped down`);
      }
      for (const work of [45, 60, 100, 180]) {
        const { level } = watch({ limit: 30, hz }).play(20, work);
        assert(level === 'low', `${work} ms a frame at ${hz} Hz must step down at 30 fps`);
      }
      assert(watch({ limit: 60, hz }).play(20, 30).level === 'low', `30 ms a frame at ${hz} Hz must step down at 60 fps`);
    }
    const dip = watch({ limit: 30 });
    dip.play(20, 10);
    dip.play(2, 60);
    dip.play(20, 10);
    assert(dip.changes === 0, 'a short dip');
    assert(dip.play(20, 60).level === 'low', 'slow later on');
  });

  /** 60 frames a second, each a lateness, GPU time and building time given by its number. Returns the level after it. */
  const watchFrames = (seconds, frame, { target = 0, limitMs = 1000 / 60 } = {}) => {
    let level = 'medium';
    const auto = createAutoQuality({ level: () => level, lower: (name) => { level = name; }, target: () => target });
    auto.enabled = true;
    let at = 0;
    for (let i = 0, t = 0; t < seconds && level === 'medium'; i++) {
      const { ms = limitMs, gpu = null, build = 0 } = frame(i, t);
      auto.update(ms / 1000, gpu, build);
      t += ms / 1000;
      at = t;
    }
    return { level, at };
  };
  const LATE = 1000 / 30;

  await test('auto steps down on a steady or rising share of late frames, though the average is fine', () => {
    const steady = watchFrames(60, (i) => ({ ms: i % 8 ? undefined : LATE }));
    assert(steady.level === 'low' && steady.at < 12, `every 8th frame late: ${steady.level} after ${steady.at.toFixed(1)} s`);
    const rising = watchFrames(60, (i, t) => ({ ms: i % Math.max(3, Math.round(40 - t * 2)) ? undefined : LATE }));
    assert(rising.level === 'low' && rising.at < 25, `rising: ${rising.level} after ${rising.at.toFixed(1)} s`);
    assert(watchFrames(60, (i) => ({ ms: i % 30 ? undefined : LATE })).level === 'medium', '2 late frames a second');
    // From half of the frames down to a tenth within 4 s, then none.
    const passing = watchFrames(60, (i, t) => ({ ms: t > 8 && t < 12 && i % Math.round(2 + (t - 8) * 2) === 0 ? LATE : undefined }));
    assert(passing.level === 'medium', 'a slow moment that is passing');
  });

  await test('auto uses GPU time where there is any', () => {
    const few = (i) => (i % 25 ? undefined : LATE);
    assert(watchFrames(60, (i) => ({ ms: few(i), gpu: 15.5 })).level === 'low', 'a few late frames, chip busy');
    assert(watchFrames(60, (i) => ({ ms: few(i), gpu: 8 })).level === 'medium', 'a few late frames, chip idle');
    assert(watchFrames(60, (i) => ({ ms: few(i) })).level === 'medium', 'a few late frames, GPU time unknown');
    assert(watchFrames(60, () => ({ gpu: 15.5 })).level === 'medium', 'busy, but every frame in time');
    assert(watchFrames(60, () => ({ gpu: 17.3 })).level === 'medium', 'on battery the chip just keeps up');
    assert(watchFrames(60, (i) => ({ gpu: i % 5 ? 9 : 40 })).level === 'medium', 'single high readings');
    assert(watchFrames(60, (i) => ({ ms: few(i), gpu: i % 3 ? null : 16.5 })).level === 'low', 'not every frame has a reading');
  });

  await test('auto ignores single hitches', () => {
    for (const ms of [40, 100, 240, 400, 1500]) {
      for (const every of [55, 180, 600]) {
        if (every === 55 && ms > 100) continue; // a quarter of a second lost every second is slow, not a hitch
        assert(watchFrames(90, (i) => ({ ms: i % every ? undefined : ms, gpu: 12 })).level === 'medium', `${ms} ms every ${every} frames`);
      }
    }
    assert(watchFrames(60, (i, t) => ({ ms: t > 10 && t < 12 ? LATE : undefined, gpu: t > 10 && t < 12 ? 20 : 9 })).level === 'medium', '2 slow seconds');
  });

  await test('auto ignores frames late from building the city', () => {
    // A piece every 1.5 s: 5 frames of building, each late, and 3 more after them.
    const piece = (i) => i % 90 < 8;
    assert(watchFrames(90, (i) => ({ ms: piece(i) ? LATE : undefined, build: i % 90 < 5 ? 3 : 0.2, gpu: piece(i) ? 25 : 9 })).level === 'medium', 'pieces all the time');
    assert(watchFrames(90, (i, t) => ({ ms: t > 20 && t < 23 ? LATE : undefined, build: t > 20 && t < 23 ? 3 : 0 })).level === 'medium', 'one large piece');
    assert(watchFrames(90, (i) => ({ ms: i % 8 ? undefined : LATE, build: i % 90 < 5 ? 3 : 0 })).level === 'low', 'late frames besides the pieces still count');
    assert(watchFrames(90, () => ({ ms: 45, build: 3 })).level === 'low', 'slow all the time still counts');
  });

  await test('auto ignores a hidden window', () => {
    // Hidden for 3 s, or drawn once a second, then a few late frames on the way back.
    assert(watchFrames(200, (i) => ({ ms: i % 200 === 0 ? 3000 : i % 200 < 20 ? LATE : undefined })).level === 'medium', 'back again and again');
    assert(watchFrames(200, () => ({ ms: 1000, gpu: 30 })).level === 'medium', 'drawn once a second');
  });

  await test('auto judges GPU time and late frames against a limit of 30', () => {
    const at30 = { target: LATE, limitMs: LATE };
    assert(watchFrames(60, () => ({ gpu: 26 }), at30).level === 'medium', '26 ms of 33 is fine');
    assert(watchFrames(60, (i) => ({ ms: i % 20 ? undefined : 50, gpu: 32 }), at30).level === 'low', '32 ms with late frames is not');
    assert(watchFrames(60, (i) => ({ ms: i % 20 ? undefined : 50, gpu: 26 }), at30).level === 'medium', 'some late frames, but the chip has time left');
    assert(watchFrames(60, (i) => ({ ms: i % 6 ? undefined : 50 }), at30).level === 'low', 'every 6th late');
    assert(watchFrames(60, (i) => ({ ms: i % 20 ? undefined : LATE, gpu: 26 })).level === 'low', 'the same without the limit');
  });

  await test('ultra suggests 30 fps once, only when slow, and never changes the level', () => {
    const storage = memory();
    const visit = (limit, work) => {
      const settings = createSettings(createSave(storage));
      let given = 0;
      const advise = {
        wanted: () => limit !== 30 && !settings.values.limitSuggested,
        give() { given += 1; settings.set('limitSuggested', true); },
      };
      const { changes, level } = watch({ limit, start: 'ultra', enabled: false, advise }).play(60, work);
      assert(changes === 0 && level === 'ultra');
      return given;
    };
    assert(visit(60, 14) === 0, 'it holds 60');
    assert(visit(30, 60) === 0, 'already at 30');
    assert(visit(60, 25) === 1, 'slow for a minute: said once');
    assert(visit(60, 25) === 0 && visit('screen', 25) === 0, 'not again on a later visit');
  });
}
