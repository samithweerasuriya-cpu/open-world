import { GOALS, OWNING } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createRng } from '../src/core/rng.js';
import { canOwn, createLedger, moneyIn, readCar, readOwning, readWear, repairPrice } from '../src/owning/ledger.js';
import { createEarning, worth } from '../src/owning/earning.js';
import { createGoals, GOAL_LIST } from '../src/owning/goals.js';
import { createSave } from '../src/save/save.js';
import { readSaveFile, SAVE_VERSION } from '../src/save/save-file.js';
import { PAINT_NAMES } from '../src/names.js';
import { BODIES, PAINTS, PALETTE } from '../src/vehicles/car-models.js';
import { assert } from './run.js';

const KEY = 'open-world:save';
const HOUR = 3600e3;
const same = (a, b, what) => assert(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
/** One browser: a storage, and tabs that share it and a clock. */
function browser(start = null) {
  const kept = new Map(start ? [[KEY, start]] : []);
  const at = { now: 1.8e12, full: false, id: 0, between: null, locks: null };
  const storage = {
    getItem(key) {
      const value = kept.get(key) ?? null; // read first: whatever happens in between is not in it
      at.between?.();
      return value;
    },
    removeItem: (key) => kept.delete(key),
    setItem(key, value) {
      if (at.full) throw new Error('full');
      kept.set(key, String(value));
    },
  };
  return {
    at, storage,
    tab() {
      const save = createSave(storage);
      const ledger = createLedger(save, { now: () => at.now, random: () => (at.id += 1) / 1e6, locks: at.locks, settle: () => new Promise((done) => setTimeout(done)) });
      return { save, ledger };
    },
    /** While `first` runs, `second` acts between its reading and its writing: at the n-th time it reads. */
    async overlap(first, second, n) {
      let result;
      at.between = () => {
        if ((n -= 1) > 0) return;
        at.between = null;
        result = second();
      };
      const one = first();
      const got = [await one, await result];
      at.between = null;
      return got;
    },
    stored: () => JSON.parse(storage.getItem(KEY)),
  };
}
/** Like navigator.locks: one after the other, in every tab. */
function oneByOne() {
  let last = Promise.resolve();
  return { request: (name, act) => (last = last.catch(() => {}).then(act)) };
}
const SALOON = { type: 'saloon', color: BODIES.saloon.colors[0], wear: null };

export default async function (test) {
  await test('money: tabs that earn and spend at the same time lose nothing, double nothing and never go below zero', async () => {
    for (let round = 0; round < 40; round++) {
      const rng = createRng(round, 'tabs');
      const b = browser();
      const tabs = Array.from({ length: 2 + (round % 2) }, () => b.tab());
      let sum = 0;
      for (let i = 0; i < 60; i++) {
        const { ledger, save } = tabs[rng.int(0, tabs.length - 1)];
        const much = rng.int(1, 400);
        b.at.now += rng.int(0, 5000);
        if (rng.chance(0.5)) {
          ledger.earn(much);
          sum += much;
        } else {
          const could = await ledger.spend(much);
          same(could, sum >= much, `round ${round}, step ${i}: enough`);
          if (could) sum -= much;
        }
        if (rng.chance(0.2)) save.set('told', { chase: i });
        same(ledger.money, sum, `round ${round}, step ${i}: this tab`);
      }
      for (const { save, ledger } of tabs) {
        save.sync();
        same(ledger.money, sum, `round ${round}: every tab`);
      }
      same(b.tab().ledger.money, sum, `round ${round}: the next visit`);
    }
  });
  await test('money: what another tab wrote over comes back, once', () => {
    const b = browser();
    const [one, two] = [b.tab(), b.tab()];
    one.ledger.earn(100);
    const before = b.storage.getItem(KEY);
    two.ledger.earn(50);
    b.storage.setItem(KEY, before); // as if both had written in the same moment
    one.ledger.earn(5);
    two.ledger.earn(1);
    one.save.sync();
    same([one.ledger.money, two.ledger.money, b.tab().ledger.money], [156, 156, 156], 'money');
  });
  await test('money: many visits are added up, and a tab that slept for days goes on without doubling', async () => {
    const b = browser();
    const sleeper = b.tab();
    sleeper.ledger.earn(1000);
    let sum = 1000;
    for (let i = 0; i < 300; i++) {
      b.at.now += 7 * HOUR;
      b.tab().ledger.earn(10);
      sum += 10;
    }
    const { visits, folded, base } = b.stored().owning;
    assert(Object.keys(visits).length <= Math.ceil(OWNING.save.fold / 7) + 1 && Object.keys(folded).length <= OWNING.save.folded, `${Object.keys(visits).length} visits, ${Object.keys(folded).length} folded`);
    assert(base.in > 2000, 'added up');
    sleeper.ledger.earn(3);
    same([sleeper.ledger.money, b.tab().ledger.money], [sum + 3, sum + 3], 'forgotten long ago');
    const second = b.tab();
    second.ledger.earn(20);
    b.at.now += 50 * HOUR;
    b.tab().ledger.earn(1);
    assert(await second.ledger.spend(5), 'enough');
    b.at.now += 50 * HOUR;
    b.tab().ledger.earn(1);
    second.ledger.earn(2);
    same([second.ledger.money, b.tab().ledger.money], [sum + 3 + 20 + 1 - 5 + 1 + 2, sum + 3 + 20 + 1 - 5 + 1 + 2], 'still on the list');
    assert(b.storage.getItem(KEY).length < 6000, `${b.storage.getItem(KEY).length} characters`);
  });
  await test('cars: bought in one step with the money, four places, the newest word counts, sold is sold', async () => {
    const b = browser();
    const [one, two] = [b.tab(), b.tab()];
    same(await one.ledger.buy(SALOON, 10), null, 'without money');
    one.ledger.earn(100);
    const car = await two.ledger.buy(SALOON, 30);
    assert(car, 'money of the other tab');
    b.at.now += 10;
    one.ledger.change(car, { color: BODIES.saloon.colors[1] });
    b.at.now += 10;
    two.ledger.change(car, { wear: { dents: [1, 0, 0, 0], burst: 2 } });
    one.save.sync();
    same(one.ledger.cars[0][1], { type: 'saloon', color: BODIES.saloon.colors[1], wear: { dents: [1, 0, 0, 0], lamps: [1, 1, 1, 1], power: 1, pull: 0, burst: 2 }, at: one.ledger.cars[0][1].at, paid: one.ledger.cars[0][1].paid }, 'the car');
    two.ledger.remove(car);
    one.ledger.earn(1);
    same([one.ledger.cars.length, two.ledger.cars.length, one.ledger.money], [0, 0, 71], 'given away');
    assert(!one.ledger.change(car, { color: BODIES.saloon.colors[2] }), 'it is gone');
    for (let i = 0; i < OWNING.places; i++) assert(await [one, two][i % 2].ledger.buy(SALOON, 1), `place ${i}`);
    same(await one.ledger.buy(SALOON, 1), null, 'one too many');
    same([one.ledger.money, one.ledger.cars.length], [71 - OWNING.places, OWNING.places], 'nothing paid for it');
    same(await one.ledger.buy({ ...SALOON, type: 'patrol' }, 1), null, 'a police car');
    assert(canOwn('towtruck') && !canOwn('patrol') && !canOwn('toString'));
  });
  await test('buying: two tabs at the same instant, with money for one car, get one', async () => {
    for (const locks of [null, oneByOne()]) for (let n = 1; n <= 6; n++) {
      const b = browser();
      b.at.locks = locks;
      const [one, two] = [b.tab(), b.tab()];
      one.ledger.earn(900);
      two.save.sync();
      const got = await b.overlap(() => one.ledger.buy(SALOON, 900), () => two.ledger.buy(SALOON, 900), n);
      const what = `${locks ? 'with' : 'without'} locks, at read ${n}`;
      same(got.filter(Boolean).length, 1, `${what}: papers`);
      for (const { save, ledger } of [one, two, b.tab()]) {
        save.sync();
        same([ledger.money, ledger.cars.length], [0, 1], `${what}: money and cars`);
      }
      two.ledger.earn(500);
      one.save.sync();
      same([one.ledger.money, two.ledger.money], [500, 500], `${what}: what is earned next`);
    }
  });
  await test('buying: two tabs at the same instant, with one place left, fill it once and pay once', async () => {
    for (const locks of [null, oneByOne()]) for (let n = 1; n <= 6; n++) {
      const b = browser();
      b.at.locks = locks;
      const [one, two] = [b.tab(), b.tab()];
      one.ledger.earn(9000);
      for (let i = 0; i < OWNING.places - 1; i++) await one.ledger.buy(SALOON, 100);
      two.save.sync();
      const { money } = one.ledger;
      const got = await b.overlap(() => one.ledger.buy(SALOON, 900), () => two.ledger.buy(SALOON, 900), n);
      one.save.sync();
      same([got.filter(Boolean).length, one.ledger.cars.length, one.ledger.money], [1, OWNING.places, money - 900], `at read ${n}`);
    }
  });
  await test('paying: a colour, a repair and a car given up, twice at the same instant, count once', async () => {
    for (const locks of [null, oneByOne()]) for (let n = 1; n <= 6; n++) {
      const b = browser();
      b.at.locks = locks;
      const [one, two] = [b.tab(), b.tab()];
      one.ledger.earn(1000);
      const car = await one.ledger.buy({ ...SALOON, wear: { power: 0.7 } }, 900);
      two.save.sync();
      const work = await b.overlap(() => one.ledger.work(car, { wear: null }, 80), () => two.ledger.spend(70), n);
      one.save.sync();
      const left = work[0] ? 20 : 30;
      same([work.filter(Boolean).length, one.ledger.money, one.ledger.cars[0][1].wear === null], [1, left, Boolean(work[0])], `at read ${n}: work`);
      const gone = await b.overlap(() => one.ledger.giveUp(car, 360), () => two.ledger.giveUp(car, 360), n);
      one.save.sync();
      same([gone.filter(Boolean).length, one.ledger.money, one.ledger.cars.length], [1, left + 360, 0], `at read ${n}: given up`);
    }
  });
  await test('paying: many tabs that pay at once, in any order, never end below zero or with too many cars', async () => {
    for (let round = 0; round < 25; round++) {
      const rng = createRng(round, 'pay');
      const b = browser();
      const tabs = Array.from({ length: 3 }, () => b.tab());
      tabs[0].ledger.earn(1500);
      for (const { save } of tabs) save.sync();
      let paid = 0;
      const acts = [];
      const act = () => {
        const { ledger } = tabs[rng.int(0, 2)];
        const sum = rng.int(100, 700);
        b.at.now += rng.int(0, 3);
        acts.push((rng.chance(0.5) ? ledger.buy(SALOON, sum) : ledger.spend(sum)).then((done) => (paid += done ? sum : 0)));
      };
      for (let i = 0; i < 5; i++) {
        const n = rng.int(1, 4);
        let left = n;
        b.at.between = () => ((left -= 1) === 0 ? ((b.at.between = null), act()) : undefined);
        act();
      }
      for (let i = 0; i < acts.length; i++) await acts[i];
      b.at.between = null;
      for (const { save } of tabs) save.sync();
      const { money, cars } = b.tab().ledger;
      same([money, tabs.map(({ ledger }) => ledger.money).join()], [1500 - paid, [money, money, money].join()], `round ${round}: money`);
      assert(money >= 0 && cars.length <= OWNING.places, `round ${round}: ${money}, ${cars.length} cars`);
    }
  });
  await test('money: a save that holds less than nothing begins again with nothing, once', () => {
    const b = browser(JSON.stringify({ version: SAVE_VERSION, owning: { base: { in: 900, out: 900 }, visits: { 'abc-1': { in: 0, out: 900, at: 5 } } } }));
    const { ledger } = b.tab();
    same(ledger.money, 0, 'nothing');
    ledger.earn(500);
    same([ledger.money, b.tab().ledger.money, b.tab().ledger.money], [500, 500, 500], 'what is earned next');
  });
  await test('repair: the price follows the damage and stays well below the papers; colours come from a calm palette', () => {
    const hurt = (wear) => repairPrice({ type: 'coupe', wear: readWear(wear) });
    same(hurt(null), 0, 'nothing wrong');
    const steps = [{ lamps: [0, 1, 1, 1] }, { dents: [1, 0, 0, 0] }, { dents: [1, 1, 0, 0], lamps: [0, 0, 1, 1] }, { dents: [2, 2, 2, 2], lamps: [0, 0, 0, 0], power: 0, pull: 9, burst: 0 }].map(hurt);
    assert(steps.every((price, i) => i === 0 || price > steps[i - 1]), `rising: ${steps}`);
    for (const type in PALETTE) {
      const most = repairPrice({ type, wear: readWear({ dents: [2, 2, 2, 2], lamps: [0, 0, 0, 0], power: 0, pull: 9, burst: 0 }) });
      assert(most <= OWNING.price[type] * 0.3 && OWNING.paint[type] < OWNING.price[type] * 0.2, `${type}: ${most}`);
      const colors = PALETTE[type].map((id) => PAINTS[id]);
      assert(colors.length >= 8 && colors.length <= 12 && new Set(colors).size === colors.length, `${type}: ${colors.length} colours`);
      for (const id of PALETTE[type]) {
        assert(PAINT_NAMES[id], `${id} has no name`);
        const [r, g, b] = [PAINTS[id] >> 16, (PAINTS[id] >> 8) & 255, PAINTS[id] & 255];
        assert(id === 'works' || Math.max(r, g, b) - Math.min(r, g, b) < 110, `${id} is loud`);
        same(readCar({ type, color: PAINTS[id], wear: null, at: 1 })?.color, PAINTS[id], `${type}, ${id}`);
      }
    }
    same(readCar({ type: 'coupe', color: PAINTS.works, wear: null, at: 1 }), null, 'a colour that is not for it');
  });
  await test('an arrest: a small part of the money, within limits, never more than there is, and once in two tabs', async () => {
    const { share, least, most } = OWNING.arrest;
    const part = (money) => Math.min(most, Math.max(least, money * share));
    for (const [money, cost] of [[0, 0], [7, 7], [20, 20], [100, 20], [1000, 50], [5000, 250], [90000, 250]]) {
      const b = browser();
      const { ledger } = b.tab();
      ledger.earn(money);
      same([await ledger.pay(part), ledger.money], [cost, money - cost], `with $${money}`);
    }
    const b = browser();
    const [one, two] = [b.tab(), b.tab()];
    one.ledger.earn(25);
    two.save.sync();
    const got = await b.overlap(() => one.ledger.pay(part), () => two.ledger.pay(part), 3);
    one.save.sync();
    assert(got.reduce((x, y) => x + y) === 25 - one.ledger.money && one.ledger.money >= 0, `${got}, ${one.ledger.money} left`);
  });
  await test('start money: once for a player, in every tab and after a file; free cars of two tabs never take more places than there are', async () => {
    const b = browser();
    const [one, two] = [b.tab(), b.tab()];
    const earning = ({ ledger, save }) => createEarning({ events: createEventBus(), plan: { seed: 1 }, save }, { ledger });
    assert(earning(one).giveStart(), 'the first time');
    assert(!earning(one).giveStart() && !earning(two).giveStart() && !earning(b.tab()).giveStart(), 'and never again');
    same(two.ledger.money, OWNING.start, 'money');
    const car = { type: 'saloon', color: BODIES.saloon.colors[0], wear: null, free: 1 };
    for (let i = 1; i < OWNING.places; i++) await one.ledger.buy(car, 0);
    two.save.sync();
    await b.overlap(() => one.ledger.buy(car, 0), () => two.ledger.buy(car, 0), 3);
    one.save.sync();
    same(one.ledger.cars.length, OWNING.places, 'cars');
    assert(one.ledger.cars.every(([, { free }]) => free === 1), 'still known as free');
  });
  await test('places: bought one by one by several tabs, none lost and none twice, and kept in a save file', async () => {
    const b = browser();
    b.at.locks = oneByOne();
    const tabs = Array.from({ length: 3 }, () => b.tab());
    tabs[0].ledger.earn(9000);
    for (const { save } of tabs) save.sync();
    const got = await Promise.all(OWNING.more.map((price, i) => tabs[i % 3].ledger.addPlace(() => tabs[i % 3].ledger.nextPlace)));
    for (const { save } of tabs) save.sync();
    const sum = OWNING.more.reduce((a, b) => a + b, 0);
    for (const { ledger } of tabs) same([ledger.places, ledger.nextPlace, ledger.money], [8, null, 9000 - sum], got.join());
    assert(!await tabs[1].ledger.addPlace(0), 'a ninth');
  });

  await test('cars: more in a save than there are places are all kept', () => {
    const cars = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`car${i}-1`, { ...SALOON, at: i + 1 }]));
    const b = browser(JSON.stringify({ version: SAVE_VERSION, owning: { cars } }));
    const { ledger } = b.tab();
    ledger.earn(5);
    same([ledger.cars.length, b.tab().ledger.cars.length], [7, 7], 'cars');
  });
  await test('owning: into a file and back, the same in every city; old saves start with nothing', async () => {
    const b = browser('{"version":2,"races":{"2.1":{"1":{"coupe":61.5}}}}');
    const { save, ledger } = b.tab();
    same([ledger.money, ledger.cars.length], [0, 0], 'an old save');
    ledger.earn(500, { first: 'race:1:loop', again: ['race', 20000, 3] });
    await ledger.buy({ ...SALOON, wear: { power: 0.8 } }, 120);
    const { data, error } = readSaveFile(save.toFile());
    assert(!error, error);
    const other = browser();
    const there = other.tab();
    there.ledger.earn(7777);
    assert(there.save.replace(data));
    const after = other.tab();
    same([after.ledger.money, after.ledger.cars.length, after.ledger.cars[0][1].wear.power, after.ledger.paid], [380, 1, 0.8, { first: { 'race:1:loop': 1 }, again: { race: [20000, 3] } }], 'loaded');
    there.ledger.earn(5);
    same(other.tab().ledger.money, 380, 'the tab from before the file changes nothing');
    same(readSaveFile('{"format":"open-world-save","version":1,"races":{"1":{"coupe":61.5}}}').data.owning, undefined, 'v0.1.3');
  });
  await test('owning: nonsense loses only itself', () => {
    for (const bad of [null, 5, 'x', [], { base: 7, visits: [], cars: 'no', paid: 3, folded: null }]) same(moneyIn(readOwning(bad)), 0, JSON.stringify(bad));
    const own = readOwning({
      base: { in: -5, out: 0 },
      visits: { 'abc-1': { in: 50, out: 20, at: 5 }, 'abc-2': { in: 1e99, out: 0, at: 5 }, 'abc-3': { in: 5.5, out: 0, at: 1 }, __proto__x: { in: 5, out: 0, at: 1 } },
      cars: { 'abc-4': { ...SALOON, at: 3 }, 'abc-5': { ...SALOON, color: 1, at: 3 }, 'abc-6': { type: 'constructor', at: 3 }, 'abc-7': { ...SALOON, wear: { dents: 'x', lamps: [0], power: -4, pull: 900, burst: 9 }, at: 3 } },
      paid: { first: { 'race:1:loop': 1, '<b>': 1, 'taxi:2': 7 }, again: { race: [1, 2], drift: [1], smash: [1, -1] } },
    });
    same([moneyIn(own), Object.keys(own.visits), Object.keys(own.cars)], [30, ['abc-1'], ['abc-4', 'abc-7']], 'what is left');
    same(own.paid, { first: { 'race:1:loop': 1 }, again: { race: [1, 2] } }, 'paid');
    const { wear } = own.cars['abc-7'];
    assert(wear.power > 0 && wear.power < 1 && wear.pull < 20 && wear.burst === -1 && wear.lamps[0] === 0, JSON.stringify(wear));
    same(readWear({ dents: [0, 0, 0, 0], power: 1 }), null, 'nothing wrong');
    same(readCar({ ...SALOON, at: NaN }), null, 'no time');
    const many = readOwning({ visits: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`v${i}-1`, { in: 2, out: 1, at: i }])) });
    same([moneyIn(many), Object.keys(many.visits).length], [500, OWNING.save.visits], 'too many visits');
  });
  await test('owning: full storage keeps it for this visit, and a check that drives by itself earns nothing', async () => {
    const b = browser();
    const { save, ledger } = b.tab();
    ledger.earn(40);
    b.at.full = true;
    ledger.earn(2);
    same([ledger.money, ledger.stored], [42, false], 'full');
    b.at.full = false;
    save.set('told', { chase: 1 });
    same(b.tab().ledger.money, 42, 'stored with the next change');
    const release = save.hold();
    ledger.earn(1000);
    await ledger.buy(SALOON, 10);
    same([ledger.money, ledger.cars.length], [1032, 1], 'while it drives');
    release();
    same([ledger.money, ledger.cars.length, b.tab().ledger.money], [42, 0, 42], 'afterwards');
    ledger.earn(1);
    same(b.tab().ledger.money, 43, 'and on');
    same(createLedger(createSave(null)).earn(5), true, 'no storage at all');
  });

  await test('earning: a first finish and a new best pay well, repeating less each time, and a new day starts again', () => {
    const { reward, best, again, fade, least, cities } = OWNING;
    const b = browser();
    const { save, ledger } = b.tab();
    const events = createEventBus();
    const plan = { seed: 1 };
    const got = [];
    events.on('money_changed', ({ sum }) => got.push(sum));
    createEarning({ events, plan, save }, { ledger, now: () => b.at.now });
    const race = (record, course = 'loop') => events.emit('race_finished', { course, record });
    race(true);
    race(false);
    race(true);
    race(false);
    same(got, [reward.race.loop, Math.round(reward.race.loop * again), Math.round(reward.race.loop * best * fade), Math.round(reward.race.loop * again * fade ** 2)], 'the loop');
    race(true, 'short');
    same(got.at(-1), reward.race.short, 'another course');
    for (let i = 0; i < 60; i++) race(false);
    same(got.at(-1), least, 'again and again');
    b.at.now += 24 * HOUR;
    race(false);
    same(got.at(-1), Math.round(reward.race.loop * again), 'the next day');
    const sum = () => got.reduce((a, c) => a + c, 0);
    events.emit('trap_passed', { kind: 'trapa', record: false });
    events.emit('police_phase_changed', {});
    events.emit('crime_committed', { crime: 'person' });
    same(ledger.money, sum(), 'nothing for a crime, or for passing a trap');
    events.emit('run_finished', { kind: 'smash', value: 0, record: false });
    events.emit('run_finished', { kind: 'drift', value: OWNING.enough.drift - 1, record: true });
    same(ledger.money, sum(), 'nothing for waiting until the time is up');
    events.emit('trap_passed', { kind: 'trapa', record: true });
    events.emit('trap_passed', { kind: 'trapb', record: true });
    events.emit('thing_found', { id: 'boat-1a504b78' });
    events.emit('thing_found', { id: 'photo-clock' });
    same(got.slice(-4), [reward.trap, reward.trap, reward.boat, reward.photo], 'each by itself');
    // One new city after the other: at some point a first finish is one like any other.
    let firsts = 0;
    for (plan.seed = 2; plan.seed < 40; plan.seed++) {
      events.emit('run_finished', { kind: 'taxi', value: 200, record: true });
      firsts += got.at(-1) === reward.taxi ? 1 : 0;
    }
    same([firsts, got.at(-1), ledger.money], [cities, least, sum()], 'cities');
    assert(JSON.stringify(b.stored()).length < 3000, 'the save grows');
  });
  /** A visit with goals; `said` is what came on the screen. */
  const withGoals = (tab, over = {}) => {
    const events = createEventBus();
    const said = [];
    const hud = { message: '', toast: (text) => said.push(text) };
    const ctx = { events, hud, save: tab.save, firstGoal: { step: null }, race: { active: false }, runs: { active: false }, garage: { inside: false }, police: { phase: 'clear' }, ...over };
    return { ...tab, ctx, events, hud, said, goals: createGoals(ctx, { ledger: tab.ledger }) };
  };
  const doneIn = ({ goals }) => goals.list.filter(({ done }) => done).map(({ id }) => id).sort().join();

  await test('goals: each pays once for a player, in every tab and visit, and money for nothing never counts', async () => {
    assert(GOAL_LIST.length >= 12 && GOAL_LIST.length <= 15 && GOAL_LIST.every(({ id }) => GOALS.reward[id] > 0) && Object.keys(GOALS.reward).length === GOAL_LIST.length, 'the list');
    const b = browser();
    const [one, two] = [withGoals(b.tab()), withGoals(b.tab())];
    same([one.ledger.money, doneIn(one)], [0, ''], 'at the beginning');
    const all = (name, event) => [one, two].forEach(({ events }) => events.emit(name, event));
    const phase = (before, next, level) => all('police_phase_changed', { phase: next, before, level });
    phase('report', 'cooling', 1);
    phase('chase', 'search', 4);
    phase('search', 'clear', 4);
    phase('search', 'arrest', 4);
    same(doneIn(one), '', 'no escape');
    phase('search', 'cooling', GOALS.level - 1);
    same(doneIn(one), 'escape', 'a small one');
    phase('search', 'cooling', GOALS.level);
    all('money_changed', { sum: -90, reason: 'paint' });
    all('car_bought', { type: 'saloon', towed: true, price: 0 });
    one.save.sync();
    same([doneIn(one), one.ledger.money], ['escape,paint,wanted', GOALS.reward.escape + GOALS.reward.paint + GOALS.reward.wanted], 'once in two tabs');
    await one.ledger.buy({ ...SALOON, free: 1 }, 0);
    all('car_bought', { type: 'saloon', towed: false, price: 0 });
    same(doneIn(one), 'escape,paint,wanted', 'a free car');
    await one.ledger.buy(SALOON, 100);
    all('car_bought', { type: 'saloon', towed: true, price: 100 });
    const { money } = one.ledger;
    same([doneIn(one), doneIn(withGoals(b.tab())), b.tab().ledger.money], ['escape,paint,papers,towed,wanted', 'escape,paint,papers,towed,wanted', money], 'and in the next visit');
    const { data } = readSaveFile(JSON.stringify({ format: 'open-world-save', ...b.stored() }));
    same(Object.keys(data.owning.paid.first).filter((key) => key.startsWith('goal:')).length, 5, 'in a file');
  });
  await test('goals: what an older save knows counts from the first start, by city', () => {
    const b = browser(JSON.stringify({
      version: SAVE_VERSION, races: { 1.1: { 3: { coupe: 200 } }, 2.1: { 3: { 'short-coupe': 90 }, 4: { 'harbour-coupe': 90, 'short-saloon': 80, coupe: 200 } } },
      runs: { '3.1.2': { 3: { taxi: 90, trapa: GOALS.speed - 1, drift: GOALS.drift } } }, found: { '3.0': { 3: { 'photo-clock': 1, 'boat-1a504b78': 1 } } },
    }));
    const visit = withGoals(b.tab());
    const known = ['race', 'courses', 'taxi', 'drift', 'boat'];
    same(doneIn(visit), known.sort().join(), 'known');
    same(visit.ledger.money, known.reduce((sum, id) => sum + GOALS.reward[id], 0), 'paid');
    visit.goals.update(1 / 60);
    assert(visit.said.length === 1 && visit.said[0].startsWith('5 goals were reached before'), `said once: ${visit.said}`);
    same(withGoals(b.tab()).ledger.money, visit.ledger.money, 'the next visit');
    for (const broken of [{ races: 5, runs: [], found: 'x' }, { races: { a: null }, runs: { b: { c: 1 } }, found: { d: { e: null } } }]) {
      same(doneIn(withGoals(browser(JSON.stringify({ version: SAVE_VERSION, ...broken })).tab())), '', 'damaged');
    }
  });
  await test('goals: one quiet hint at a time, never while something goes on, and only a few in a visit', () => {
    const visit = withGoals(browser().tab());
    const { ctx, goals, said, hud } = visit;
    const wait = (seconds) => { for (let i = 0; i < seconds; i++) goals.update(1); };
    wait(GOALS.quiet - 2);
    ctx.police.phase = 'report';
    wait(5);
    ctx.police.phase = 'clear';
    wait(GOALS.quiet - 2);
    hud.message = 'something else';
    wait(20);
    same(said.length, 0, 'too early');
    hud.message = '';
    wait(3);
    same(said.length, 1, 'the first');
    wait(GOALS.quiet * 20);
    same([said.length, new Set(said).size], [GOALS.hints, GOALS.hints], 'a few');
  });

  await test('earning: two tabs are not paid twice for the same first finish', () => {
    const b = browser();
    const tabs = [b.tab(), b.tab()].map(({ save, ledger }) => {
      const events = createEventBus();
      createEarning({ events, plan: { seed: 5 }, save }, { ledger, now: () => b.at.now });
      return { events, ledger };
    });
    for (const { events } of tabs) events.emit('run_finished', { kind: 'delivery', value: 90, record: true });
    same(tabs[1].ledger.money, OWNING.reward.delivery + Math.round(OWNING.reward.delivery * OWNING.best), 'once, then a best');
    same(worth({ first: {}, again: {} }, { kind: 'race', thing: 'loop', seed: -7, reward: 10, best: true, day: 1 }).first, 'race:-7:loop', 'key');
  });
}
