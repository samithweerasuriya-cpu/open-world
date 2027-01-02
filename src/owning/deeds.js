import { DEEDS, SWEEPER } from '../config.js';
import { formatMoney } from './earning.js';

/**
 * Nobody sells papers for one of a kind to just anybody: each asks for a deed first, done once and then remembered for good, as the goals are.
 * need: how often it takes; each: steps that make one, where the event says which steps they were (`steps`); what: for the message on the way; rumour: all that the page with the goals says about it.
 */
export const DEED_LIST = {
  icecream: { event: 'treat_served', need: 10, what: 'people have an ice cream', rumour: 'Somewhere at a kerb waits a van with a cone on its roof. Ring its chime, stand still, and see who comes: ten happy people are all its owner asks' },
  sweeper: { event: 'street_swept', need: 8, each: SWEEPER.stretch, what: 'stretches of street swept', rumour: 'The city has lost its orange street sweeper, parked and forgotten. Whoever turns its brushes on and cleans eight stretches of street may ask for the papers' },
  roadster: { event: 'roadster_repaired', need: 1, what: 'engine running', rumour: 'A racing car lies under canvas in a red barn east of the port. Get in and reset it twice to bring its engine back to life' },
  hauler: { event: 'container_set', need: 6, what: 'containers set down', rumour: 'A stubby yellow tractor works the container terminal on the island across the channel. Whoever brings six containers into the yellow bay with it may ask for the papers' },
  buggy: { event: 'long_jump', need: 3, what: 'long jumps', rumour: 'East of the city, among the rust of the wasteland, somebody has welded a buggy from scrap, on springs that throw it into the air. Fly twenty metres with it, three times, and the garage will believe it is yours' },
  firetruck: { event: 'fire_put_out', need: 3, what: 'fires put out', rumour: 'An old fire engine stands forgotten at some kerb far from the centre, while bins burn in the streets. Whoever puts out three with it may keep it, they say' },
};
const claim = (type) => `deed:0:${type}`;

const once = () => `${Date.now().toString(36)}-${Math.floor(Math.random() * 36 ** 6).toString(36)}`;

/**
 * Every step has a name of its own and is kept with what was paid for: so what several tabs have done adds up, nothing counts twice, and a reload loses none.
 * @param {{ ledger: object }} services
 */
export function createDeeds(ctx, { ledger }) {
  const { events } = ctx;
  const isOpen = (type) => !Object.hasOwn(DEED_LIST, type) || ledger.paid.first[claim(type)] === 1;
  const stops = Object.entries(DEED_LIST).map(([type, { event, need, what, each = 1 }]) => events.on(event, ({ steps = [once()] }) => {
    if (isOpen(type)) return;
    ctx.save.sync(); // another tab may have done it by now
    if (isOpen(type)) return;
    const before = ledger.stepsOf(type).length;
    ledger.step(steps.map((step) => `${type}-${step}`), ctx.plan.seed);
    const count = Math.floor(ledger.stepsOf(type).length / each);
    if (count < need) {
      if (count > Math.floor(before / each)) ctx.hud.toast(`${count} of ${need} ${what}`, 4);
      return;
    }
    if (isOpen(type) || !ledger.earn(DEEDS.reward, { first: claim(type) })) return;
    events.emit('money_changed', { sum: DEEDS.reward, money: ledger.money, reason: 'deed' });
    ctx.hud.toast(`Well done: ${formatMoney(DEEDS.reward)} for you. The garage now sells papers for it`, 7);
  }));
  return {
    /** May its papers be sold? */
    isOpen,
    /** What of it is done in this city, by the names of the steps. */
    stepsHere: (type) => ledger.stepsOf(type).filter(([seed]) => seed === ctx.plan.seed).map(([, step]) => step.slice(type.length + 1)),
    get rumours() {
      return Object.entries(DEED_LIST).map(([type, { rumour }]) => ({ type, rumour, done: isOpen(type) }));
    },
    dispose: () => stops.forEach((stop) => stop()),
  };
}
