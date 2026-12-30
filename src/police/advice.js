import { POLICE } from '../config.js';

const { advice: V } = POLICE;

/** What the police do, told while playing: one short message for each phase that is new to the player. */
export const ADVICE = {
  report: 'Somebody is calling the police. You can still get away before the call is through',
  chase: 'The police are after you. Get out of their sight',
  search: 'The blue circle is where they look. Leave it, hide, or change cars unseen',
};

/** What a save may hold of it. @param {unknown} stored @returns {Record<string, 1>} */
export const readTold = (stored) => Object.fromEntries(Object.keys(ADVICE).filter((phase) => stored?.[phase] === 1).map((phase) => [phase, 1]));

/**
 * Tells each of them once for each player. It waits for the first goal and for every other message, goes when it is not true any more, and
 * counts only when it was there long enough to be read. Otherwise it comes again another time.
 */
export function createAdvice(ctx) {
  const { save, police, hud } = ctx;
  let telling = null; // the phase whose message is on the screen
  let read = 0; // for how many seconds
  const told = () => save.get('told', null);
  return {
    update(dt) {
      if (telling) {
        if (police.phase !== telling) hud.withdraw(ADVICE[telling]);
        if (hud.message !== ADVICE[telling]) telling = null;
        else if ((read += dt) >= V.read) {
          save.set('told', { ...readTold(told()), [telling]: 1 });
          telling = null;
        }
        return;
      }
      const { phase } = police;
      if (!ADVICE[phase] || hud.message || ctx.firstGoal.step || told()?.[phase] === 1) return;
      telling = phase;
      read = 0;
      hud.toast(ADVICE[phase], V.seconds);
    },
  };
}
