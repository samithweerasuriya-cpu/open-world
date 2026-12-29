import { DAY } from '../src/config.js';
import { createVisit } from '../src/core/visit.js';
import { createSave } from '../src/save/save.js';
import { createSettings } from '../src/save/settings.js';
import { pressEscape } from '../src/ui/escape.js';
import { assert } from './run.js';

const KEY = 'open-world:save';
const COPY = 'open-world:save-v1';
function storageOf(first = {}) {
  const kept = new Map(Object.entries(first));
  return { kept, getItem: (key) => kept.get(key) ?? null, removeItem: (key) => kept.delete(key), setItem: (key, value) => void kept.set(key, value) };
}
const open = (search, storage, bench = false) => {
  const save = createSave(storage);
  const settings = createSettings(save);
  return { save, settings, visit: createVisit({ params: new URLSearchParams(search), settings, save, bench }) };
};
const saved = (weather, world) => JSON.stringify({ version: 2, settings: { weather }, world });

export default async function (test) {
  await test('the address decides hour and weather for one visit, also over a weather picked in the settings', () => {
    const world = { time: 300, weather: 'fog' };
    const storage = storageOf({ [KEY]: saved('rain', world) });
    const asked = open('?time=22&weather=storm', storage);
    assert(asked.visit.time === 1320 && asked.visit.weather === 'storm' && asked.visit.chosen() === 'storm', 'the address lost');
    asked.visit.keep(1330, 'storm');
    assert(JSON.stringify(JSON.parse(storage.kept.get(KEY)).world) === JSON.stringify(world), `saved ${storage.kept.get(KEY)}`);
    asked.visit.picked();
    asked.settings.set('weather', 'clear');
    asked.visit.keep(1340, 'clear');
    const now = JSON.parse(storage.kept.get(KEY)).world;
    assert(asked.visit.chosen() === 'clear' && now.weather === 'clear' && now.time === 300, JSON.stringify(now));

    const plain = open('?weather=nonsense', storage);
    assert(plain.visit.time === 300 && plain.visit.weather === 'clear' && plain.visit.chosen() === 'clear', 'a damaged address counts');
    const changing = open('?weather=storm', storageOf({ [KEY]: saved('auto', world) }));
    assert(changing.visit.weather === 'storm' && changing.visit.chosen() === 'auto' && changing.visit.time === 300, 'it should change by itself');
  });

  await test('without an address the world is kept, and a benchmark neither reads nor writes it', () => {
    const storage = storageOf({ [KEY]: saved('auto', { time: 300, weather: 'fog' }) });
    const { visit } = open('', storage);
    assert(visit.time === 300 && visit.weather === 'fog');
    visit.keep(1439.8, 'rain');
    assert(JSON.stringify(JSON.parse(storage.kept.get(KEY)).world) === '{"time":0,"weather":"rain"}', storage.kept.get(KEY));
    const before = storage.kept.get(KEY);
    const bench = open('', storage, true).visit;
    assert(bench.time === DAY.standard && bench.weather === null);
    bench.keep(5, 'fog');
    assert(storage.kept.get(KEY) === before);
    assert(open('?time=22&weather=storm', storage, true).visit.weather === 'storm', 'a benchmark can be asked for a storm');
  });

  await test('a loaded save file is not overwritten while the page reloads', () => {
    const storage = storageOf({ [KEY]: saved('auto', { time: 300, weather: 'fog' }) });
    const { visit, save } = open('', storage);
    const text = createSave(storageOf({ [KEY]: saved('auto', { time: 720, weather: 'clear' }) })).toFile();
    assert(save.replace(save.checkFile(text).data));
    visit.keep(301, 'storm'); // what pagehide does
    const next = open('', storage).visit;
    assert(next.time === 720 && next.weather === 'clear', `${next.time} ${next.weather}`);
  });

  await test('a version 1 save keeps one untouched copy', () => {
    const old = '{"version":1,  "races":{"1":{"coupe":83.4}},"settings":{"quality":"low"}}';
    const storage = storageOf({ [KEY]: old });
    const save = createSave(storage);
    assert(storage.kept.get(COPY) === old && storage.kept.get(KEY) === old, 'changed by reading');
    save.set('settings', { quality: 'high' });
    assert(JSON.parse(storage.kept.get(KEY)).version === 2 && storage.kept.get(COPY) === old);
    storage.kept.set(KEY, '{"version":1}');
    createSave(storage);
    assert(storage.kept.get(COPY) === old, 'the first copy was replaced');
    const full = { ...storageOf({ [KEY]: old }), setItem() { throw new Error('full'); } };
    assert(createSave(full).set('a', 1) === false && full.getItem(KEY) === old);
    const fresh = storageOf();
    createSave(fresh).set('a', 1);
    assert(!fresh.kept.has(COPY), 'a copy of nothing');
  });

  await test('a save and ghosts from a newer version are never overwritten', () => {
    const newer = '{"version":3,"settings":{"quality":"high"}}';
    const runs = '{"version":2,"list":[]}';
    const storage = storageOf({ [KEY]: newer, 'open-world:ghosts': runs });
    const save = createSave(storage);
    assert(save.newer && !save.canStore() && !save.set('a', 1) && save.get('a') === 1, 'should last for this visit only');
    assert(!save.replace(save.checkFile(createSave(storageOf()).toFile()).data));
    save.ghosts.replace([]);
    assert(storage.kept.get(KEY) === newer && storage.kept.get('open-world:ghosts') === runs, 'overwritten');
    const other = storageOf();
    const early = createSave(other);
    assert(early.set('a', 1));
    other.kept.set(KEY, newer); // a second tab with a newer game
    assert(!early.set('a', 2) && other.kept.get(KEY) === newer, 'overwritten by the older tab');
  });

  await test('Esc pauses with and without a held mouse, and steps back from what is open', () => {
    const calls = [];
    const note = (name) => () => calls.push(name);
    const ctx = { cityMap: { open: false }, photo: { open: false }, loop: { paused: false }, menu: { back: note('back') }, closeMap: note('map'), closePhoto: note('photo'), pause: note('pause') };
    const press = (now, change = {}) => {
      calls.length = 0;
      pressEscape({ ...ctx, ...change }, { menuOpen: false, mouseHeld: false, ...now });
      return calls.join();
    };
    assert(press() === 'pause', 'gamepad or touch with a keyboard');
    assert(press({ mouseHeld: true }) === '', 'the browser lets go of the mouse, and that pauses');
    assert(press({ menuOpen: true }, { loop: { paused: true } }) === 'back');
    assert(press({}, { cityMap: { open: true }, loop: { paused: true } }) === 'map');
    assert(press({}, { photo: { open: true }, loop: { paused: true } }) === 'photo');
  });
}
