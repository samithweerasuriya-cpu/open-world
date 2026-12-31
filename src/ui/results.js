import { challengeLink, runLink } from '../activities/challenge.js';
import { formatTime, recordKey } from '../activities/race.js';
import { resultText } from '../activities/side-runs.js';
import { formatMoney } from '../owning/earning.js';
import { CAR_NAMES, COURSE_NAMES, FIND_NAME, PHOTO_NAMES, PLACE_NAMES } from '../names.js';

const make = (tag, text = '', className = '') => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};

/** The page with every best result in this city and what was found, each result with its challenge link. */
export function createResults(ctx) {
  const list = document.getElementById('result-list');
  const field = document.getElementById('result-link');

  const copy = async (button, link) => {
    field.hidden = true;
    try {
      await navigator.clipboard.writeText(link);
      button.textContent = 'Copied';
    } catch {
      // Not allowed: show it, so that it can be copied by hand.
      field.hidden = false;
      field.value = link;
      field.focus();
      field.select();
    }
  };
  const row = (name, value, link = null) => {
    const line = make('div', '', 'result');
    if (link) line.dataset.row = '';
    else {
      line.dataset.stop = '';
      line.tabIndex = -1;
    }
    line.append(make('span', name), make('b', value));
    if (link) {
      const button = make('button', 'Copy link');
      button.type = 'button';
      button.setAttribute('aria-label', `Copy the challenge link: ${name}, ${value}`);
      button.addEventListener('click', () => copy(button, link));
      line.append(button);
    }
    list.append(line);
  };
  const NONE = 'not yet';

  return {
    refresh() {
      const { race, runs, finds, traps, plan } = ctx;
      const { seed } = plan;
      field.hidden = true;
      list.replaceChildren();
      list.append(make('h3', 'Money'));
      row('In every city', formatMoney(ctx.ledger?.money ?? 0));
      list.append(make('p', 'The first finish and a new best pay well, the same thing again a little.', 'hint'), make('h3', 'Races'));
      for (const course in race.courses) {
        const cars = Object.keys(CAR_NAMES).map((car) => [car, race.records.best(recordKey(course, car))]).filter(([, time]) => time !== null).sort((a, b) => a[1] - b[1]);
        if (cars.length === 0) row(COURSE_NAMES[course], NONE);
        for (const [car, time] of cars) row(`${COURSE_NAMES[course]}, ${CAR_NAMES[car]}`, formatTime(time), challengeLink({ seed, course, car, time }));
      }
      const best = (kind) => {
        const value = runs.records.best(kind);
        row(PLACE_NAMES[kind], value === null ? NONE : resultText(kind, value), value === null ? null : runLink({ seed, kind, value }));
      };
      list.append(make('h3', 'Against the clock'));
      for (const kind in runs.plans) best(kind);
      list.append(make('h3', 'Speed traps'));
      for (const kind of traps.kinds) best(kind);
      list.append(make('h3', 'Found on foot'));
      row(FIND_NAME.many, `${finds.count} of ${finds.spots.length}`);
      list.append(make('p', 'Look behind trees, bins and crates, away from the street.', 'hint'), make('h3', 'Photographs'));
      for (const id of finds.photos) row(PHOTO_NAMES[id], finds.found.has(`photo-${id}`) ? 'taken' : NONE);
      list.append(make('p', 'Open photo mode close to it and save the picture.', 'hint'));
    },
  };
}
