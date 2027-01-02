import { OWNING } from '../config.js';
import { BODIES, hasColor } from '../vehicles/car-models.js';
import { HARM } from '../vehicles/handling.js';
import { WORLD } from '../worlds/world.js';

/**
 * What belongs to the player and not to a city: money, cars, and what has been paid for. Kept in the save under `owning`.
 * Several tabs may earn and spend at the same time. So each visit keeps its own totals, which only it changes, and the money is their
 * sum; for cars the newest word on each one counts. Put together in any order, and any number of times, it comes to the same.
 * What costs money or takes a place is one step that no other tab can get between, see `deal`.
 */
const { save: S } = OWNING;
const VISIT = /^[a-z0-9]{1,12}-[a-z0-9]{1,8}$/;
const CLAIM = /^[a-z-]{1,24}:-?\d{1,16}(:[a-z0-9-]{1,40})?$/;
const KIND = /^[a-z-]{1,24}$/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const entries = (value) => (isObject(value) ? Object.entries(value) : []);
const isSum = (value) => Number.isInteger(value) && value >= 0 && value <= S.most;
const isTime = (value) => Number.isFinite(value) && value >= 0;
/** Only the newest, so that nothing grows without end. */
const last = (list, most, age) => Object.fromEntries((list.length > most ? list.sort((a, b) => age(a[1]) - age(b[1])).slice(-most) : list));

/** Can the player own one of these? */
export const canOwn = (type) => Object.hasOwn(BODIES, type) && type !== WORLD.patrol;

const within = (value, least, most, usual) => (Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : usual);
/**
 * The condition of a car, or null when there is nothing wrong with it. dents: how hard each side was hit, front, back, left, right; lamps: 1 while they
 * work, front left and right, back left and right; the rest as in `harmOf`, vehicles/damage.js.
 */
export function readWear(wear) {
  if (!isObject(wear)) return null;
  const four = (list, read) => [0, 1, 2, 3].map((i) => read(Array.isArray(list) ? list[i] : undefined));
  const out = {
    dents: four(wear.dents, (v) => Math.round(within(v, 0, 2, 0) * 100) / 100),
    lamps: four(wear.lamps, (v) => (v === 0 ? 0 : 1)),
    power: within(wear.power, HARM.least, 1, 1),
    pull: within(wear.pull, -HARM.pullMost, HARM.pullMost, 0),
    burst: [0, 1, 2, 3].includes(wear.burst) ? wear.burst : -1,
  };
  return out.dents.some(Boolean) || out.lamps.includes(0) || out.power < 1 || out.pull || out.burst >= 0 ? out : null;
}

/**
 * What the garage asks to make a car as new: the more is wrong the more, but never more than a part of its price.
 * @param {{ type: string, wear: ReturnType<typeof readWear> }} car @returns {number}
 */
export function repairPrice({ type, wear }) {
  if (!wear) return 0;
  const { dent, lamp, engine, steering, tyre, least, most } = OWNING.repair;
  const share = dent * wear.dents.reduce((a, b) => a + b, 0) + lamp * wear.lamps.filter((works) => !works).length
    + engine * ((1 - wear.power) / (1 - HARM.least)) + steering * (Math.abs(wear.pull) / HARM.pullMost) + (wear.burst >= 0 ? tyre : 0);
  return Math.max(least, Math.round((OWNING.price[type] * Math.min(most, share)) / 5) * 5);
}

/** @returns {{ type: string, color: number, wear: object | null, at: number, paid?: number, free?: 1 } | { gone: 1, at: number, by?: string } | null} null: not a car. paid: when the garage last worked on it; free: nothing was paid for its papers, so nothing is paid back; by: which deal took it away */
export function readCar(car) {
  if (!isObject(car) || !isTime(car.at)) return null;
  if (car.gone) return VISIT.test(car.by) ? { gone: 1, at: car.at, by: car.by } : { gone: 1, at: car.at };
  const { type, color, wear, at } = car;
  if (typeof type !== 'string' || !canOwn(type) || !hasColor(type, color)) return null;
  return { type, color, wear: readWear(wear), at, ...(isTime(car.paid) && car.paid ? { paid: car.paid } : {}), ...(car.free === 1 ? { free: 1 } : {}) };
}

/** Of two words on the same car the one that counts: gone stays gone, no older tab undoes the work of the garage, and else it is the newer one. */
function newest(a, b) {
  if (!a || !b) return a ?? b;
  if (Boolean(a.gone) !== Boolean(b.gone)) return a.gone ? a : b;
  if ((a.paid ?? 0) !== (b.paid ?? 0)) return (a.paid ?? 0) > (b.paid ?? 0) ? a : b;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return JSON.stringify(a) > JSON.stringify(b) ? a : b; // the same for every tab
}

/** The steps of a deed, see deeds.js, are claims too, and are forgotten once it is done. Of the others, papers and places are the last to go when there are too many. */
const STEP = /^did:-?\d+:([a-z]+)-/;
function readClaims(first) {
  const good = entries(first).filter(([id, v]) => CLAIM.test(id) && v === 1 && !(STEP.test(id) && first[`deed:0:${STEP.exec(id)[1]}`] === 1));
  const rank = ([id]) => (/^(place|deed):/.test(id) ? 0 : STEP.test(id) ? 1 : 2);
  return Object.fromEntries((good.length > S.claims ? good.sort((a, b) => rank(a) - rank(b)) : good).slice(0, S.claims));
}

/** Takes what makes sense and leaves out the rest, each part by itself. */
export function readOwning(value) {
  const from = isObject(value) ? value : {};
  const base = isObject(from.base) && isSum(from.base.in) && isSum(from.base.out) ? { in: from.base.in, out: from.base.out } : { in: 0, out: 0 };
  const visits = entries(from.visits).filter(([id, v]) => VISIT.test(id) && isObject(v) && isSum(v.in) && isSum(v.out) && isTime(v.at)).map(([id, v]) => [id, { in: v.in, out: v.out, at: v.at }]);
  const folded = entries(from.folded).filter(([id, v]) => VISIT.test(id) && Array.isArray(v) && v.length === 3 && isSum(v[0]) && isSum(v[1]) && isTime(v[2]));
  // More visits than there is room for: the oldest are added up, never dropped.
  visits.sort((a, b) => a[1].at - b[1].at);
  while (visits.length > S.visits) {
    const [id, v] = visits.shift();
    Object.assign(base, { in: Math.min(S.most, base.in + v.in), out: Math.min(S.most, base.out + v.out) });
    folded.push([id, [v.in, v.out, v.at]]);
  }
  const cars = entries(from.cars).map(([id, car]) => [id, VISIT.test(id) ? readCar(car) : null]).filter(([, car]) => car);
  const paid = isObject(from.paid) ? from.paid : {};
  return {
    base,
    visits: Object.fromEntries(visits),
    folded: last(folded, S.folded, (v) => v[2]),
    deals: last(entries(from.deals).filter(([id, d]) => VISIT.test(id) && isObject(d) && isTime(d.at) && isSum(d.sum)).map(([id, d]) => [id, { at: d.at, sum: d.sum, ...(d.car ? { car: 1 } : {}) }]), S.deals, (d) => d.at),
    cars: { ...last(cars.filter(([, c]) => c.gone), S.gone, (c) => c.at), ...last(cars.filter(([, c]) => !c.gone), S.cars, (c) => c.at) },
    paid: {
      first: readClaims(paid.first),
      again: Object.fromEntries(entries(paid.again).filter(([kind, v]) => KIND.test(kind) && Array.isArray(v) && Number.isInteger(v[0]) && v[0] >= 0 && Number.isInteger(v[1]) && v[1] >= 0 && v[1] < 1e6).map(([kind, v]) => [kind, [v[0], v[1]]])),
    },
  };
}

/** What was earned minus what was paid, also below nothing. */
function balance({ base, visits }) {
  let sum = base.in - base.out;
  for (const id in visits) sum += visits[id].in - visits[id].out;
  return sum;
}
/** The money there is, never less than none. */
export const moneyIn = (owning) => Math.min(S.most, Math.max(0, balance(owning)));

/** How many cars there is room for. Each further place is a claim of its own, so that two tabs never lose one. */
const placeClaim = (n) => `place:0:${n}`;
const placesIn = ({ paid }) => OWNING.places + OWNING.more.filter((_, i) => paid.first[placeClaim(i)]).length;

/** The deals of the last seconds that do not fit together with the others: the latest of them, until money and places are enough. */
function tooMuch(owning, now) {
  let debt = -balance(owning);
  let crowd = Object.values(owning.cars).filter((car) => !car.gone).length - placesIn(owning);
  const over = new Set();
  const recent = Object.entries(owning.deals).filter(([, deal]) => (deal.sum || deal.car) && Math.abs(now - deal.at) < S.recent * 1000);
  recent.sort((a, b) => b[1].at - a[1].at || (a[0] < b[0] ? 1 : -1));
  for (const [key, { sum, car }] of recent) {
    if (!(sum && debt > 0) && !(car && crowd > 0)) continue;
    over.add(key);
    debt -= sum;
    if (car) crowd -= 1;
  }
  return over;
}

const none = () => ({ in: 0, out: 0, at: 0, cars: {}, deals: {}, first: {}, again: {} });
const later = (a, b) => (!a ? b : !b ? a : b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a);

/**
 * @param {ReturnType<import('../save/save.js').createSave>} save
 * @param {{ now?: () => number, random?: () => number, locks?: LockManager | null, settle?: (ms: number) => Promise<void> }} [options] for tests; locks: null where the browser has none
 */
export function createLedger(save, { now = Date.now, random = Math.random, locks = globalThis.navigator?.locks ?? null, settle = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  const newId = () => `${Math.floor(now()).toString(36).slice(-12)}-${Math.floor(random() * 36 ** 6).toString(36)}`;
  let id = newId();
  let mine = none(); // what this visit did
  let written = { in: 0, out: 0, at: 0 }; // of it, what was stored for certain
  let all = readOwning(null);
  let forgive = false; // a save that holds less than nothing begins again with nothing
  let queue = Promise.resolve();

  /** What this visit did, on top of what is stored now. */
  const onto = (stored) => {
    const out = readOwning(stored);
    const old = now() - S.fold * 3600e3;
    // This tab slept for days, and another one has added up what it had done until then.
    const [gotIn, gotOut] = out.folded[id] ?? (written.at && written.at < old && !out.visits[id] ? [written.in, written.out] : [0, 0]);
    if (out.folded[id] || gotIn || gotOut) {
      mine.in -= gotIn;
      mine.out -= gotOut;
      id = newId();
      written = { in: 0, out: 0, at: 0 };
    }
    if (mine.in || mine.out) out.visits[id] = { in: mine.in, out: mine.out, at: mine.at };
    for (const [key, visit] of Object.entries(out.visits)) {
      if (key === id || visit.at > old) continue;
      out.base = { in: out.base.in + visit.in, out: out.base.out + visit.out };
      out.folded[key] = [visit.in, visit.out, now()];
      delete out.visits[key];
    }
    // The money stays, however large the two sums have become.
    const both = Math.min(out.base.in, out.base.out);
    if (both > S.most / 2) out.base = { in: out.base.in - both, out: out.base.out - both };
    for (const [key, car] of Object.entries(mine.cars)) out.cars[key] = newest(out.cars[key], car);
    for (const [key, deal] of Object.entries({ ...out.deals, ...mine.deals })) {
      if (now() - deal.at < 6 * S.recent * 1000) out.deals[key] = deal;
      else delete out.deals[key];
    }
    if (forgive && balance(out) < 0) out.base.in -= balance(out);
    Object.assign(out.paid.first, mine.first);
    for (const kind in mine.again) out.paid.again[kind] = later(out.paid.again[kind], mine.again[kind]);
    all = readOwning(out);
    return all;
  };
  const store = () => {
    ledger.stored = save.store();
    return ledger.stored;
  };
  const stamp = (before = 0) => (mine.at = Math.max(now(), before + 1));

  /** One after the other, in this tab and across tabs. `wait`: until every tab has seen what all of them wrote. */
  const alone = (act) => {
    const wait = async () => {
      for (let i = 0; i < S.rounds; i++) {
        await settle(S.settle[locks ? 0 : 1]);
        store(); // on top of what others have written meanwhile, and if they wrote over it once more
      }
    };
    const next = async () => {
      if (!locks || save.held) return act(wait);
      let begun = false;
      const once = () => {
        begun = true;
        return act(wait);
      };
      try {
        return await locks.request('open-world:owning', once);
      } catch (error) {
        if (begun) throw error;
        return act(wait); // the browser has locks, but not for this page
      }
    };
    const done = queue.then(next);
    queue = done.catch(() => {});
    return done;
  };
  /**
   * Something that costs money. Whether there is enough, and whether it fits, is asked when it is this tab's turn; afterwards all of it is looked at again. If another
   * tab has paid at the same instant all the same, and both are too much, the later one takes its own back.
   * @param {number | (() => number)} cost @param {{ car?: boolean, fits?: () => boolean, clash?: () => boolean, apply?: () => void, undo?: () => void }} what
   */
  const deal = (cost, { car = false, fits = () => true, clash = () => false, apply = () => {}, undo = () => {} }) => alone(async (wait) => {
    save.sync();
    const sum = typeof cost === 'function' ? cost() : cost;
    if (!isSum(sum) || balance(all) < sum || !fits()) return false;
    const key = newId();
    mine.out += sum;
    stamp();
    mine.deals[key] = { at: mine.at, sum, ...(car ? { car: 1 } : {}) };
    apply();
    if (!store() || save.held) return true;
    await wait();
    if (!tooMuch(all, now()).has(key) && !clash()) return true;
    mine.out -= sum;
    mine.deals[key] = { at: mine.at, sum: 0 };
    stamp();
    undo();
    store();
    return false;
  });

  const ledger = {
    /** Whether the browser kept the last change. */
    stored: true,
    get money() {
      return moneyIn(all);
    },
    /** The cars of the player: [id, car], the oldest first. */
    get cars() {
      return Object.entries(all.cars).filter(([, car]) => !car.gone).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    },
    /** Cars there is room for. */
    get places() {
      return placesIn(all);
    },
    /** What the next place costs, null: there is no more. */
    get nextPlace() {
      return OWNING.more[OWNING.more.findIndex((_, i) => !all.paid.first[placeClaim(i)])] ?? null;
    },
    get paid() {
      return all.paid;
    },
    /** @param {number} sum @param {{ first?: string | null, again?: [string, number, number] | null }} [what] it was for: the first time, and how often its kind was paid today */
    earn(sum, { first = null, again = null } = {}) {
      if (!isSum(sum) || !sum) return false;
      mine.in += sum;
      if (first) mine.first[first] = 1;
      if (again) mine.again[again[0]] = [again[1], again[2]];
      stamp();
      store();
      return true;
    },
    /** @returns {Promise<boolean>} false when there is not enough: then nothing has changed. @param {number | (() => number)} sum asked for in that moment */
    spend: (sum) => deal(sum, {}),
    /** Pay part of what there is, never more than that. @param {(money: number) => number} part of the money, in whole dollars @returns {Promise<number>} what was paid */
    async pay(part) {
      let sum = 0;
      const done = await deal(() => (sum = Math.max(0, Math.min(moneyIn(all), Math.round(part(moneyIn(all)))))), { fits: () => sum > 0 });
      return done ? sum : 0;
    },
    /** Is there one of this type? */
    owns: (type) => ledger.cars.some(([, car]) => car.type === type),
    /** Remember steps of a deed, in every tab and for later visits. @param {string[]} ids @param {number} seed of the city */
    step(ids, seed) {
      for (const one of ids) mine.first[`did:${seed}:${one}`] = 1;
      stamp();
      store();
    },
    /** The steps made so far. @returns {[seed: number, id: string][]} */
    stepsOf: (type) => Object.keys(all.paid.first).filter((id) => STEP.exec(id)?.[1] === type).map((id) => id.split(':')).map(([, seed, one]) => [Number(seed), one]),
    /** Buy a car: money, place and car in one step, or nothing at all. @returns {Promise<string | null>} its id */
    async buy(car, price) {
      let key = null;
      const single = WORLD.specials.includes(car.type); // there is only one, whichever tab asks
      const done = await deal(price, {
        car: true,
        fits: () => Boolean(readCar({ ...car, at: now() })) && !car.gone && ledger.cars.length < ledger.places && !(single && ledger.owns(car.type)),
        clash: () => single && ledger.cars.some(([other, { type }]) => type === car.type && other < key),
        apply: () => (mine.cars[(key = newId())] = readCar({ ...car, at: mine.at, paid: mine.at })),
        undo: () => (mine.cars[key] = { gone: 1, at: stamp(mine.cars[key].at) }),
      });
      return done ? key : null;
    },
    /** One more place in the garage. @param {number} price asked for @returns {Promise<boolean>} */
    async addPlace(price) {
      let n = -1;
      return deal(price, {
        fits: () => (n = OWNING.more.findIndex((_, i) => !all.paid.first[placeClaim(i)])) >= 0,
        apply: () => (mine.first[placeClaim(n)] = 1),
        undo: () => delete mine.first[placeClaim(n)], // another tab has paid for the same one, or it stays as a gift
      });
    },
    /** Papers that are no car, paid for once. @param {string} id as in `paid.first` @returns {Promise<boolean>} */
    claim: (id, price) => deal(price, {
      fits: () => !all.paid.first[id],
      apply: () => (mine.first[id] = 1),
      undo: () => delete mine.first[id],
    }),
    /** Work of the garage on a car: paid for and done in one step. @param {{ color?: number, wear?: object | null }} what @returns {Promise<boolean>} */
    async work(key, what, price) {
      let before = null;
      const next = () => readCar({ ...before, ...what, at: Math.max(now(), before.at + 1), paid: Math.max(now(), before.at + 1) });
      return deal(price, {
        fits: () => (before = all.cars[key]) && !before.gone && Boolean(next()),
        apply: () => (mine.cars[key] = next()),
        undo: () => (mine.cars[key] = { ...before, at: stamp(mine.cars[key].at), paid: mine.at }),
      });
    },
    /** Give a car up for money. Two tabs that do so at once are paid once. @returns {Promise<boolean>} */
    async giveUp(key, sum) {
      if (!isSum(sum)) return false;
      return alone(async (wait) => {
        save.sync();
        const before = all.cars[key];
        if (!before || before.gone) return false;
        const by = newId();
        mine.in += sum;
        mine.cars[key] = { gone: 1, at: stamp(before.at), by };
        if (!store() || save.held) return true;
        await wait();
        if (all.cars[key]?.by === by) return true;
        mine.in -= sum;
        stamp();
        store();
        return false;
      });
    },
    /** A new colour or condition, from the street. @param {number} [when] it happened, if not now @returns {boolean} */
    change(key, what, when = now()) {
      save.sync();
      const before = all.cars[key];
      const next = before && !before.gone ? readCar({ ...before, ...what, at: Math.max(when, before.at + 1) }) : null;
      if (!next || next.gone) return false;
      stamp();
      mine.cars[key] = next;
      store();
      return true;
    },
    remove(key) {
      save.sync();
      const before = all.cars[key];
      if (!before || before.gone) return false;
      mine.cars[key] = { gone: 1, at: stamp(before.at) };
      store();
      return true;
    },
  };
  save.join('owning', {
    onto,
    stored: () => (written = { in: mine.in, out: mine.out, at: mine.at }),
    hold() {
      const before = { id, mine, written, all };
      mine = JSON.parse(JSON.stringify(mine));
      return () => ({ id, mine, written, all } = before);
    },
  });
  // Nobody is in the middle of a payment: then a sum below nothing is a fault of an older version, and would swallow what is earned next.
  const quietSince = now() - S.recent * 1000;
  if (balance(all) < 0 && !Object.values(all.visits).some((visit) => visit.at > quietSince)) {
    forgive = true;
    if (store()) forgive = false;
  }
  return ledger;
}
