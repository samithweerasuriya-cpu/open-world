import { OWNING } from '../config.js';
import { formatMoney } from '../owning/earning.js';

/** What was just earned or paid, and what there is now, for a few seconds beside the small map. */
export function createMoneyView(ctx) {
  const box = document.getElementById('money');
  const change = box.appendChild(document.createElement('b'));
  const all = box.appendChild(document.createElement('span'));
  let left = 0;
  let sum = 0;
  let room = false; // in the garage it stays on the screen
  ctx.events.on('money_changed', (event) => {
    sum = left > 0 ? sum + event.sum : event.sum; // two at once are shown as one
    left = OWNING.shown;
    change.textContent = `${sum < 0 ? '−' : '+'}${formatMoney(Math.abs(sum))}`;
    all.textContent = ` ${formatMoney(event.money)}`; // the space is for who has it read aloud
    box.classList.add('on');
  });
  return {
    update(dt) {
      const inside = Boolean(ctx.garage?.inside);
      if (inside !== room) {
        room = inside;
        if (left <= 0) change.textContent = '';
        all.textContent = ` ${formatMoney(ctx.ledger.money)}`;
      }
      if (left > 0 && (left -= dt) <= 0) change.textContent = '';
      box.classList.toggle('on', room || left > 0);
    },
  };
}
