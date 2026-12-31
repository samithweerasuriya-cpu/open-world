import { CAR_NAMES, PAINT_NAMES } from '../names.js';
import { formatMoney, formatPrice } from '../owning/earning.js';
import { PAINTS, PALETTE } from '../vehicles/car-models.js';

const make = (tag, text = '', className = '') => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};

/** The page about every car of the player, opened in the garage: also those for which there is no bay. */
export function createCarsMenu(ctx) {
  const list = document.getElementById('car-list');
  const note = document.getElementById('cars-note');
  let asked = null; // the car somebody wants to give up
  let painting = null; // the car whose colours are shown
  let busy = false;

  const button = (text, label, act) => {
    const one = make('button', text);
    one.type = 'button';
    one.setAttribute('aria-label', label);
    one.addEventListener('click', act);
    return one;
  };
  const focusOn = (key, what) => list.querySelector(`[data-key="${key}"] [data-does="${what}"]`)?.focus();
  const giveUp = async (key, name) => {
    if (busy) return;
    busy = true;
    const before = ctx.ledger.money;
    const done = await ctx.garage.giveUp(key).finally(() => (busy = false));
    asked = null;
    page.refresh();
    note.textContent = done ? `The ${name} is gone.${ctx.ledger.money > before ? ` You got ${formatMoney(ctx.ledger.money - before)}.` : ''}` : 'That did not work: another tab was quicker.';
    (list.querySelector('button') ?? list.parentElement.querySelector('.back')).focus();
  };
  const work = async (key, what, price, done) => {
    if (busy) return;
    if (ctx.ledger.money < price) return void (note.textContent = `That costs ${formatMoney(price)}. You have ${formatMoney(ctx.ledger.money)}.`);
    busy = true;
    const ok = await ctx.garage.work(key, what, price).finally(() => (busy = false));
    if (ok) painting = null;
    page.refresh();
    note.textContent = ok ? `${done} You have ${formatMoney(ctx.ledger.money)}.` : 'That did not work: something has changed in another tab. Look again.';
    focusOn(key, 'paint');
  };
  const addPlace = async (price) => {
    if (busy) return;
    if (ctx.ledger.money < price) return void (note.textContent = `That costs ${formatMoney(price)}. You have ${formatMoney(ctx.ledger.money)}.`);
    busy = true;
    const ok = await ctx.garage.addPlace(price).finally(() => (busy = false));
    page.refresh();
    if (!ok) note.textContent = 'That did not work: something has changed in another tab. Look again.';
    (list.querySelector(':scope > button') ?? list.parentElement.querySelector('.back')).focus();
  };
  const swatchOf = (color) => {
    const swatch = make('i');
    swatch.style.background = `#${color.toString(16).padStart(6, '0')}`;
    swatch.ariaHidden = 'true';
    return swatch;
  };
  /** The colours for one car, each a button. */
  const colorsOf = (key, car, name) => {
    const price = ctx.garage.paintCost(car);
    const box = make('div', '', 'own-colors');
    box.dataset.row = '';
    for (const id of PALETTE[car.type]) {
      const same = PAINTS[id] === car.color;
      const one = button('', `${PAINT_NAMES[id]}${same ? ', as it is now' : `, ${formatPrice(price)}`}`, () => work(key, { color: PAINTS[id] }, price, `The ${name} is painted: ${PAINT_NAMES[id]}.`));
      one.title = PAINT_NAMES[id];
      one.disabled = same;
      one.append(swatchOf(PAINTS[id]));
      box.append(one);
    }
    return box;
  };
  const row = ([key, car]) => {
    const name = CAR_NAMES[car.type];
    const worth = ctx.garage.worthOf(car);
    const forWorth = worth ? ` for ${formatMoney(worth)}` : '';
    const line = make('div', '', 'own-car');
    line.dataset.key = key;
    const swatch = swatchOf(car.color);
    const head = make('p');
    const acts = make('div', '', 'own-acts');
    acts.dataset.row = '';
    line.append(head, acts);
    if (asked === key) {
      head.append(swatch, make('span', `Give the ${name} up${forWorth}? It does not come back.${worth ? '' : ' It was free, so nothing is paid back.'}`));
      const keep = button('Keep it', `Keep the ${name}`, () => {
        asked = null;
        page.refresh();
        focusOn(key, 'give');
      });
      keep.dataset.does = 'keep';
      acts.append(keep, button('Give it up', `Give the ${name} up${forWorth}`, () => giveUp(key, name)));
      return line;
    }
    const inStreets = !ctx.owned.waiting.some(([k]) => k === key);
    head.append(swatch, make('span', name), make('small', inStreets ? 'in the streets' : ctx.garage.stands(key) ? 'in its bay' : 'waiting, no bay is free'));
    if (!inStreets) {
      acts.append(button('Drive out', `Drive the ${name} out`, () => {
        ctx.garage.takeOut(key);
        ctx.play();
      }));
      const repair = ctx.garage.repairCost(car);
      if (car.wear) acts.append(button(`Repair, ${formatPrice(repair)}`, `Repair the ${name}, ${formatPrice(repair)}`, () => work(key, { wear: null }, repair, `The ${name} is as new.`)));
      const paint = button(`New colour, ${formatPrice(ctx.garage.paintCost(car))}`, `A new colour for the ${name}, ${formatPrice(ctx.garage.paintCost(car))}`, () => {
        painting = painting === key ? null : key;
        page.refresh();
        focusOn(key, 'paint');
      });
      paint.dataset.does = 'paint';
      paint.setAttribute('aria-expanded', String(painting === key));
      acts.append(paint);
      if (painting === key) line.append(colorsOf(key, car, name));
    }
    const give = button(`Give up${worth ? `, ${formatMoney(worth)}` : ''}`, `Give the ${name} up${forWorth}`, () => {
      asked = key;
      page.refresh();
      focusOn(key, 'keep');
    });
    give.dataset.does = 'give';
    acts.append(give);
    return line;
  };

  const page = {
    refresh() {
      ctx.save.look();
      const { cars, money } = ctx.ledger;
      note.textContent = `${cars.length} of ${ctx.ledger.places} places taken. You have ${formatMoney(money)}.`;
      const { placeCost } = ctx.garage;
      const more = placeCost === null ? [] : [button(`One more place, ${formatPrice(placeCost)}`, `Buy one more place for a car, ${formatPrice(placeCost)}`, () => addPlace(placeCost))];
      list.replaceChildren(...cars.map(row), ...more);
    },
  };
  return page;
}
