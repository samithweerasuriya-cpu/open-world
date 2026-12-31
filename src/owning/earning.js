import { OWNING as O } from '../config.js';

const DAY = 86_400_000;
const START = 'start:0'; // remembered beside what was paid for the first time
/** Which reward a small activity counts for: the four speed traps share theirs, each is paid by itself. */
const rewardOf = (kind) => O.reward[kind] ?? (kind.startsWith('trap') ? O.reward.trap : 0);

export const MONEY_NOT_KEPT = 'This browser could not store your money: it is gone when the page closes';

/** Money as it is written everywhere. */
export const formatMoney = (sum) => `$${Math.round(sum).toLocaleString('en-US')}`;
/** What something costs, in words. */
export const formatPrice = (sum) => (sum ? formatMoney(sum) : 'free');

/**
 * What one finish is worth. The first one of a kind pays in full, but only in a few cities, or every new city would be a new source of it.
 * A new best pays well, anything else little, and both less each time on the same day.
 * @param {{ first: Record<string, 1>, again: Record<string, [number, number]> }} paid
 * @param {{ kind: string, thing: string, seed: number, reward: number, best: boolean, day: number }} finish kind: what counts together for `again` and for the cities
 * @returns {{ sum: number, first: string | null, again: [string, number, number] | null }}
 */
export function worth(paid, { kind, thing, seed, reward, best, day }) {
  const key = `${kind}:${seed}:${thing}`;
  if (!paid.first[key]) {
    const cities = new Set(Object.keys(paid.first).filter((k) => k.startsWith(`${kind}:`)).map((k) => k.split(':')[1]));
    if (cities.has(String(seed)) || cities.size < O.cities) return { sum: reward, first: key, again: null };
    best = false; // the first result in yet another city is not a better one
  }
  const [last, times] = paid.again[kind] ?? [0, 0];
  const before = last === day ? times : 0;
  return { sum: Math.max(O.least, Math.round(reward * (best ? O.best : O.again) * O.fade ** before)), first: null, again: [kind, day, before + 1] };
}

/** Money for what the player does in the city. Listens only: races, activities and finds know nothing of it, and nothing the police count is ever paid. */
export function createEarning(ctx, { ledger, now = Date.now }) {
  const { events, plan, save } = ctx;
  let warned = false;
  const pay = (kind, thing, reward, best) => {
    if (!reward) return;
    save.sync(); // another tab may have been paid for it by now
    const day = Math.floor(now() / DAY);
    const { sum, first, again } = worth(ledger.paid, { kind, thing, seed: plan.seed, reward, best, day });
    ledger.earn(sum, { first, again });
    if (!ledger.stored && !warned) {
      warned = true; // once is enough
      ctx.hud?.toast(MONEY_NOT_KEPT, 6);
    }
    events.emit('money_changed', { sum, money: ledger.money, reason: kind });
  };
  const stops = [
    events.on('race_finished', ({ course, record }) => pay('race', course, O.reward.race[course], record)),
    events.on('run_finished', ({ kind, value, record }) => value >= (O.enough[kind] ?? 0) && pay(kind, 'run', rewardOf(kind), record)),
    // Driving past one is no achievement, being faster than ever is.
    events.on('trap_passed', ({ kind, record }) => record && pay('trap', kind, O.reward.trap, true)),
    events.on('thing_found', ({ id }) => (id.startsWith('photo-') ? pay('photo', id, O.reward.photo, false) : pay('boat', id, O.reward.boat, false))),
  ];
  return {
    /** Money to begin with, for who asks for it in the settings: once for each player. @returns {boolean} whether it was paid now */
    giveStart() {
      save.sync();
      if (ledger.paid.first[START] || !ledger.earn(O.start, { first: START })) return false;
      events.emit('money_changed', { sum: O.start, money: ledger.money, reason: 'start' });
      return true;
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
}
