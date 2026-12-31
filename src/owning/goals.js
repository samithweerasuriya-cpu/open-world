import { GOALS } from '../config.js';
import { isFind } from '../activities/finds.js';
import { isRecordKey } from '../activities/race.js';
import { PLACE_NAMES } from '../names.js';
import { formatMoney } from './earning.js';

/**
 * Small goals: things to try once, in any city. Each pays once for each player, and is remembered beside everything else that was paid for the first time.
 * `kept` finds it in what the save knows, so that whatever was done before there were goals counts too. The others happen in front of us: see `createGoals`.
 * title: what to do; how: one sentence for whoever does not know where to begin.
 */
const cities = (part) => Object.values(part ?? {}).flatMap((rules) => Object.values(rules ?? {})).filter((city) => city && typeof city === 'object');
const anyRun = (save, kind, enough = 0) => cities(save.get('runs', null)).some((city) => city[kind] > 0 && city[kind] >= enough);
const courseOf = (key) => (key.includes('-') ? key.split('-')[0] : 'loop');
const coursesIn = (city) => new Set(Object.keys(city).filter(isRecordKey).map(courseOf)).size;
const mostFound = (save, photo) => Math.max(0, ...cities(save.get('found', null)).map((city) => Object.keys(city).filter((id) => isFind(id) && id.startsWith('photo-') === photo).length));
const bought = (ledger) => ledger.cars.filter(([, car]) => !car.free).length;

export const GOAL_LIST = [
  { id: 'race', title: 'Finish a race', how: 'The three starts are on the map', kept: ({ save }) => cities(save.get('races', null)).some((city) => coursesIn(city) > 0) },
  { id: 'papers', title: 'Buy the papers of a car', how: 'Bring one to the auto parts shop and stop at its kerb', kept: ({ ledger }) => bought(ledger) > 0 },
  { id: 'boat', title: 'Find a tin boat', how: 'They lie behind trees, bins and crates, a little off the street', kept: ({ save }) => mostFound(save, false) > 0 },
  { id: 'taxi', title: `Finish the ${PLACE_NAMES.taxi}`, how: 'Take passengers where they want to go; the start is on the map', kept: ({ save }) => anyRun(save, 'taxi') },
  { id: 'speed', title: `Pass a speed trap at ${GOALS.speed} km/h`, how: 'Yellow boxes beside four long streets', kept: ({ save }) => ['trapa', 'trapb', 'trapc', 'trapd'].some((kind) => anyRun(save, kind, GOALS.speed)) },
  { id: 'escape', title: 'Get away from the police', how: 'Out of their sight, and then out of the blue circle' },
  { id: 'tow', title: `Finish the ${PLACE_NAMES.tow}`, how: 'The tow truck stands somewhere in the city, the job begins at the auto parts shop', kept: ({ save }) => anyRun(save, 'tow') },
  { id: 'paint', title: 'Give a car of your own a new colour', how: 'At the workbench in the garage' },
  { id: 'drift', title: `Score ${GOALS.drift.toLocaleString('en-US')} points in the ${PLACE_NAMES.drift}`, how: 'With the coupe and the handbrake; the start is on the map', kept: ({ save }) => anyRun(save, 'drift', GOALS.drift) },
  { id: 'photos', title: `Do the ${GOALS.photos} photo tasks of a city`, how: 'Photo mode is in the pause menu, the tasks are on the page Results', kept: ({ save }) => mostFound(save, true) >= GOALS.photos },
  { id: 'towed', title: 'Buy the papers of a car you towed in', how: 'With the tow truck, and the car still on its hook, papers cost less' },
  { id: 'courses', title: 'Finish all three races of a city', how: 'Each has its own start on the map', kept: ({ save }) => cities(save.get('races', null)).some((city) => coursesIn(city) >= 3) },
  { id: 'wanted', title: `Get away with ${GOALS.level} badges or more`, how: 'The more they want you, the longer they look' },
  { id: 'boats', title: `Find all ${GOALS.boats} tin boats of a city`, how: 'North, south, by the water and in the wasteland', kept: ({ save }) => mostFound(save, false) >= GOALS.boats },
  { id: 'full', title: 'Fill the garage with four cars', how: 'Every one with papers you paid for', kept: ({ ledger }) => bought(ledger) >= 4 },
];

/** Notices when one is reached, pays for it and says so; and now and then, when nothing happens, suggests the next one. */
export function createGoals(ctx, { ledger }) {
  const { events, save, hud } = ctx;
  const claim = (id) => `goal:0:${id}`;
  const isDone = (id) => ledger.paid.first[claim(id)] === 1;
  const news = []; // what is to be said, when there is room for it
  const hinted = new Set();
  let quiet = 0; // seconds in which nothing happened

  const pay = (reached) => {
    save.sync(); // another tab may have been paid for it by now
    const fresh = reached.filter(({ id }) => !isDone(id));
    let sum = 0;
    for (const { id } of fresh) if (ledger.earn(GOALS.reward[id], { first: claim(id) })) sum += GOALS.reward[id];
    if (sum) events.emit('money_changed', { sum, money: ledger.money, reason: 'goal' });
    return { fresh, sum };
  };
  const reach = (id) => {
    const { fresh, sum } = pay(GOAL_LIST.filter((goal) => goal.id === id));
    if (fresh.length) news.push(`Goal reached: ${fresh[0].title}. You earned ${formatMoney(sum)}`);
  };
  const look = () => {
    for (const { id, kept } of GOAL_LIST) if (kept?.({ save, ledger }) && !isDone(id)) reach(id);
  };
  const before = pay(GOAL_LIST.filter(({ kept }) => kept?.({ save, ledger })));
  if (before.fresh.length) news.push(`${before.fresh.length === 1 ? 'One goal was' : `${before.fresh.length} goals were`} reached before: ${formatMoney(before.sum)} for you. Menu, Goals shows them all`);

  const stops = [
    ...['race_finished', 'run_finished', 'trap_passed', 'thing_found', 'car_bought'].map((name) => events.on(name, look)),
    events.on('car_bought', ({ towed, price }) => towed && price && reach('towed')),
    events.on('money_changed', ({ reason }) => reason === 'paint' && reach('paint')),
    events.on('police_phase_changed', ({ phase, before: from, level }) => {
      if (phase !== 'cooling' || from !== 'search') return;
      reach('escape');
      if (level >= GOALS.level) reach('wanted');
    }),
  ];
  const goals = {
    /** @returns {{ id: string, title: string, how: string, reward: number, done: boolean }[]} */
    get list() {
      return GOAL_LIST.map(({ id, title, how }) => ({ id, title, how, reward: GOALS.reward[id], done: isDone(id) }));
    },
    /** While the city goes on. */
    update(dt) {
      if (hud.message) return;
      if (news.length) {
        hud.toast(news.shift(), GOALS.shown);
        quiet = 0;
        return;
      }
      const busy = ctx.firstGoal.step || ctx.race.active || ctx.runs.active || ctx.garage.inside || ctx.police.phase !== 'clear';
      quiet = busy ? 0 : quiet + dt;
      if (quiet < GOALS.quiet || hinted.size >= GOALS.hints) return;
      quiet = 0;
      const next = GOAL_LIST.find(({ id }) => !isDone(id) && !hinted.has(id));
      if (!next) return;
      hinted.add(next.id);
      hud.toast(`Something to do: ${next.title}. ${next.how}`, GOALS.shown);
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
  return goals;
}
