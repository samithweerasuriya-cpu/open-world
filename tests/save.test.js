import { createRecords, formatPair, formatTime, RACE_RULES, roundTime } from '../src/activities/race.js';
import { createRunRecords, RUN_RULES } from '../src/activities/side-runs.js';
import { createPath } from '../src/activities/ghost-path.js';
import { createSave } from '../src/save/save.js';
import { createSettings, FIELD_OF_VIEW } from '../src/save/settings.js';
import { standBack } from '../src/camera/camera-rig.js';
import { CAMERA } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createWaterJets } from '../src/world/water-jets.js';
import { assert } from './run.js';

const [KEY, GHOSTS] = ['open-world:save', 'open-world:ghosts'];
/** One storage as several tabs see it; `room` in characters. */
function storageOf(start = {}, room = Infinity) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    removeItem: (key) => kept.delete(key),
    setItem(key, value) {
      const others = [...kept].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0);
      if (others + String(value).length > room) throw new Error('full');
      kept.set(key, String(value));
    },
  };
}
const stored = (storage) => JSON.parse(storage.getItem(KEY));
const same = (a, b, what) => assert(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
function ghost(seed, time) {
  const path = createPath();
  const [position, rotation] = [{ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }];
  for (let i = 0; i < Math.floor(time * 10 + 1e-6) + 2; i++) path.add(position, rotation);
  return { rules: RACE_RULES, seed, car: 'coupe', time, path: path.toText() };
}

/** As stored by the released versions, made with clicks on the live page. */
const REAL_013 = '{"version":1,"settings":{"quality":"medium","sensitivity":1.5,"invertY":true,"frameLimit":null,"limitSuggested":false,"volume":0.5,"effects":1,"ambience":1,"muted":false},"races":{"1":{"coupe":61.5,"saloon":70.25},"7":{"offroader":80}}}';
const REAL_015 = '{"version":2,"settings":{"quality":"medium","sensitivity":1.5,"invertY":false,"frameLimit":null,"limitSuggested":false,"graphics":{},"touch":{"controls":"auto","size":1,"opacity":0.7,"left":false,"gas":false,"vibrate":true},"dayLength":24,"hours24":true,"weather":"auto","volume":0.5,"effects":1,"ambience":1,"muted":false},"races":{"1.1":{"3":{"coupe":88}},"2.1":{"1":{"coupe":61.5,"saloon":70.25},"7":{"offroader":80}}}}';

export default async function (test) {
  await test('the yard lamps leave v0.5.0 Farm Round times valid', () => {
    const runs = { '2.2.3': { 1: { produce: 204.5 } } };
    const save = createSave(storageOf({ [KEY]: JSON.stringify({ version: 2, runs }) }));
    assert(createRunRecords(save, 1).best('produce') === 204.5);
  });

  await test('two tabs keep the better result, whoever is last', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const storage = storageOf();
      const tabs = [createSave(storage), createSave(storage)];
      const times = [70.5, 65.25];
      for (const i of order) createRecords(tabs[i], 1).submit('coupe', times[i]);
      for (const i of order) createRunRecords(tabs[i], 1).submit('smash', [12, 30][i]);
      createRecords(tabs[0], 1).submit('saloon', 90);
      createRecords(tabs[1], 2).submit('coupe', 50);
      same(stored(storage).races[RACE_RULES], { 1: { coupe: 65.25, saloon: 90 }, 2: { coupe: 50 } }, `order ${order}`);
      assert(stored(storage).runs[RUN_RULES][1].smash === 30, 'more things broken is better');
      tabs[0].sync();
      assert(createRecords(tabs[0], 1).best('coupe') === 65.25, 'the other tab does not see it');
      assert(!createRecords(createSave(storage), 1).submit('coupe', 65.25), 'an equal time is no new best');
    }
  });

  await test('two tabs each keep the settings they changed', () => {
    for (const start of [{}, { [KEY]: REAL_015 }]) {
      const storage = storageOf(start);
      const [one, two] = [createSettings(createSave(storage)), createSettings(createSave(storage))];
      one.set('volume', 0.2);
      two.set('sensitivity', 2.25);
      one.set('graphics', { shadows: 'low' });
      two.set('graphics', { textures: 'low' });
      two.set('volume', 0.9);
      one.set('invertY', !one.values.invertY);
      const { values } = createSettings(createSave(storage));
      same([values.volume, values.sensitivity, values.invertY], [0.9, 2.25, one.values.invertY], 'the last change of each');
      assert(values.graphics.shadows === 'low' && values.graphics.textures === 'low', JSON.stringify(values.graphics));
      two.set('graphics', {});
      same(createSettings(createSave(storage)).values.graphics, { shadows: 'low' }, 'only the own one is taken back');
    }
  });

  await test('a ghost belongs to the best time that is kept', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const storage = storageOf();
      const tabs = [createSave(storage), createSave(storage)];
      const runs = [ghost(1, 21.5), ghost(1, 20.75)];
      for (const i of order) if (createRecords(tabs[i], 1).submit('coupe', runs[i].time)) assert(tabs[i].ghosts.put(runs[i]));
      tabs[order[0]].ghosts.put(ghost(2, 22));
      const later = createSave(storage);
      const best = createRecords(later, 1).best('coupe');
      assert(best === 20.75 && later.ghosts.get(RACE_RULES, 1, 'coupe').time === best && later.ghosts.get(RACE_RULES, 2, 'coupe'), `order ${order}: ${best}`);
      later.ghosts.put(runs[0]);
      assert(createSave(storage).ghosts.get(RACE_RULES, 1, 'coupe').time === best, 'a slower ghost took the place');
    }
  });

  await test('a save file loaded in one tab is not undone by another one', () => {
    const storage = storageOf({ [KEY]: REAL_015 });
    const [open, loading] = [createSave(storage), createSave(storage)];
    const settings = createSettings(open);
    let told = 0;
    open.onStale = () => (told += 1);
    const from = createSave(storageOf());
    createRecords(from, 9).submit('coupe', 77);
    from.ghosts.put(ghost(9, 22));
    same(loading.replace(loading.checkFile(from.toFile()).data), { missing: 0 }, 'loaded');
    const after = [storage.getItem(KEY), storage.getItem(GHOSTS)];
    assert(!settings.set('volume', 0.1) && told === 1, `told ${told}`);
    assert(createRecords(open, 1).submit('coupe', 40) && !open.ghosts.put(ghost(1, 20)) && !open.canStore() && open.stale);
    loading.set('world', { time: 5 }); // what leaving the page does
    open.sync();
    same([storage.getItem(KEY), storage.getItem(GHOSTS)], after, 'overwritten');
    assert(told === 1, 'said more than once');
    const again = createSave(storage);
    assert(again.set('a', 1) && !again.stale && !again.toFile().includes('"loaded"'), 'the restarted tab must work');
  });

  await test('missing ghosts are counted when a file is loaded', () => {
    const from = createSave(storageOf());
    for (let seed = 1; seed <= 3; seed++) from.ghosts.put(ghost(seed, 20 + seed));
    const { data } = from.checkFile(from.toFile());
    const one = JSON.stringify(ghost(1, 21)).length;
    same(createSave(storageOf({}, one * 2.6)).replace(data), { missing: 1 }, 'room for two');
    const none = storageOf({}, 400);
    same(createSave(none).replace(data), { missing: 3 }, 'room for none');
    assert(!none.kept.has(GHOSTS) && none.kept.has(KEY));
  });

  await test('full or blocked storage is told, and loses nothing that was stored', () => {
    const blocked = createRecords(createSave({ getItem() { throw new Error(); }, setItem() { throw new Error(); } }), 1);
    assert(blocked.submit('coupe', 60) && !blocked.stored && blocked.best('coupe') === 60, 'blocked');
    const storage = storageOf({ [KEY]: REAL_015 }, REAL_015.length + 5);
    const save = createSave(storage);
    const records = createRecords(save, 123);
    assert(records.submit('coupe', 60) && !records.stored && storage.getItem(KEY) === REAL_015, 'full');
    const tight = storageOf();
    let shut = true;
    const put = tight.setItem;
    tight.setItem = (key, value) => {
      if (shut) throw new Error('full');
      put(key, value);
    };
    const roomy = createSave(tight);
    const later = createRecords(roomy, 5);
    assert(later.submit('coupe', 60) && !later.stored);
    shut = false;
    assert(roomy.set('world', { time: 3 }) && later.submit('coupe', 59) && later.stored && later.best('coupe') === 59, 'stored once there is room');
    // A ghost that does not fit leaves the others where they are.
    const long = ghost(2, 60);
    const small = storageOf({}, JSON.stringify(ghost(1, 20)).length + 200);
    const store = createSave(small).ghosts;
    assert(store.put(ghost(1, 20)) && !store.put(long) && createSave(small).ghosts.get(RACE_RULES, 1, 'coupe'), 'the stored ghost was lost');
  });

  await test('a check that drives by itself leaves results and ghosts alone', () => {
    const storage = storageOf({ [KEY]: REAL_015 });
    const save = createSave(storage);
    save.ghosts.put(ghost(1, 20));
    const before = [storage.getItem(KEY), storage.getItem(GHOSTS), save.toFile()];
    const release = save.hold();
    save.set('races', {});
    assert(createRecords(save, 1).submit('coupe', 10) && save.ghosts.put(ghost(1, 12)));
    release();
    same([storage.getItem(KEY), storage.getItem(GHOSTS), save.toFile()], before, 'changed');
  });

  await test('times are compared and shown in thousandths', () => {
    const records = createRecords(createSave(storageOf()), 1);
    assert(records.submit('coupe', 83.41249) && records.best('coupe') === 83.412);
    assert(!records.submit('coupe', 83.4121) && records.submit('coupe', 83.4114) && records.best('coupe') === 83.411, 'thousandths count');
    assert(roundTime(60.0004) === 60 && roundTime(59.9996) === 60);
    same(formatPair(83.411, 83.412), ['1:23.411', '1:23.412'], 'close');
    same(formatPair(83.412, 83.412), ['1:23.412', '1:23.412'], 'equal');
    same(formatPair(83.4, 83.5), [formatTime(83.4), formatTime(83.5)], 'apart');
    same(formatPair(5.001, 5.02), ['0:05.001', '0:05.020'], 'zeros');
  });

  await test('real saves of v0.1.3 and v0.1.5 keep everything', () => {
    for (const [text, rules] of [[REAL_013, '1.1'], [REAL_015, '2.1']]) {
      const was = JSON.parse(text);
      const storage = storageOf({ [KEY]: text });
      const save = createSave(storage);
      const { values } = createSettings(save);
      for (const [key, value] of Object.entries(was.settings)) assert(JSON.stringify(values[key]) === JSON.stringify(value), `${rules}: ${key}`);
      save.set('world', { time: 600, weather: 'clear' });
      const now = stored(storage);
      same(now.settings, was.settings, `${rules}: settings`);
      const races = rules === '1.1' ? was.races : was.races[rules];
      assert(Object.keys(races).length > 0);
      same(now.races[rules], races, `${rules}: best times`);
      if (rules === '1.1') assert(storage.getItem('open-world:save-v1') === text, 'the untouched copy');
    }
  });

  await test('the field of view stays in its range and travels with the save', () => {
    const save = createSave(storageOf());
    const settings = createSettings(save);
    assert(settings.values.fov === CAMERA.fov, 'default');
    settings.set('fov', 68);
    assert(createSettings(save).values.fov === 68, 'kept');
    for (const [wrong, right] of [[5, FIELD_OF_VIEW.min], [500, FIELD_OF_VIEW.max], ['wide', CAMERA.fov], [null, CAMERA.fov]]) {
      save.set('settings', { fov: wrong });
      assert(createSettings(save).values.fov === right, `${wrong}`);
    }
    // A narrower view stands further back, so that the player stays as tall on the screen.
    const tall = (fov) => 1 / (standBack(fov) * Math.tan((fov * Math.PI) / 360));
    for (const fov of [40, 50, 68, 75]) assert(Math.abs(tall(fov) / tall(CAMERA.sized) - 1) < 1e-9, `${fov}`);
    assert(standBack(CAMERA.sized) === 1);
  });

  await test('putting props back shuts only the hydrants among them', () => {
    const events = createEventBus();
    const { jets } = createWaterJets({ events, world: { particles: {} } });
    for (const x of [10, 20]) events.emit('prop_hit', { type: 'hydrant', position: { x, y: 0, z: 0 } });
    events.emit('props_restored', { hydrants: [] });
    assert(jets.filter((j) => j.left > 0).length === 2, 'shut by something else');
    events.emit('props_restored', { hydrants: [{ x: 10, z: 0 }] });
    same(jets.filter((j) => j.left > 0).map((j) => j.x), [20], 'the wrong one');
  });
}
