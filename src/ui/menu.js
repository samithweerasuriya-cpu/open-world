import { challengeLink, runLink } from '../activities/challenge.js';
import { formatTime, recordKey } from '../activities/race.js';
import { challengeText, RUN_KINDS } from '../activities/side-runs.js';
import { createButtonHints } from './button-hints.js';
import { createCarsMenu } from './cars-menu.js';
import { CAR_NAMES, COURSE_NAMES, PLACE_NAMES } from '../names.js';
import { fillNews } from './news.js';
import { createGoalsMenu } from './goals-menu.js';
import { createResults } from './results.js';
import { createSettingsMenu } from './settings-menu.js';

const element = (id) => document.getElementById(id);
const STOPS = 'button, input:not([type="file"]), a[href], [data-stop]'; // data-stop: only to read, so that keys can scroll there

/**
 * Moves the focus inside one page of the menu. Things in a `data-row` count as one step up or down,
 * and left and right move between them. For the arrow keys, and later for a gamepad.
 * @param {HTMLElement} page
 * @param {number} x -1 left, 1 right
 * @param {number} y -1 up, 1 down
 */
export function moveFocus(page, x, y) {
  const stops = [...page.querySelectorAll(STOPS)].filter((stop) => !stop.disabled && stop.getClientRects().length > 0);
  if (stops.length === 0) return undefined;
  const rowOf = (stop) => stop.closest('[data-row]') ?? stop;
  const inRow = (row) => stops.filter((stop) => rowOf(stop) === row);
  const now = stops.includes(document.activeElement) ? document.activeElement : null;
  if (!now) return stops[0].focus();
  if (x) {
    const row = inRow(rowOf(now));
    row[(row.indexOf(now) + x + row.length) % row.length].focus();
    return;
  }
  const rows = [...new Set(stops.map(rowOf))];
  const next = inRow(rows[(rows.indexOf(rowOf(now)) + y + rows.length) % rows.length]);
  (next.find((stop) => stop.matches('[aria-pressed="true"], [aria-selected="true"]')) ?? next[0]).focus();
}

/**
 * The start menu and the pause menu, and the pages both lead to. `ctx.pause`, `ctx.resume`, `ctx.openMap`
 * and `ctx.closeMap` decide whether any of it is on screen; this only decides what it shows.
 */
export function createMenu(ctx) {
  const overlay = element('overlay');
  const pages = new Map([...element('menu').querySelectorAll('[data-page]')].map((page) => [page.dataset.page, page]));
  const settings = createSettingsMenu(ctx);
  const results = createResults(ctx);
  const cars = createCarsMenu(ctx);
  const goals = createGoalsMenu(ctx);
  fillNews(element('news-list'), element('next-list'));
  const trail = []; // pages to go back through, each with what had the focus
  let page = 'root';
  let played = false;
  createButtonHints(ctx);

  const showPage = (name, focus) => {
    page = name;
    for (const [key, shown] of pages) shown.hidden = key !== name;
    settings.closeQuestion();
    (focus ?? [...pages.get(name).querySelectorAll(STOPS)].find((stop) => !stop.hidden))?.focus({ preventScroll: true });
    pages.get(name).scrollTop = 0;
  };
  const showScreen = (screen) => {
    const main = screen === 'main';
    menu.screen = screen;
    overlay.dataset.screen = document.body.dataset.screen = screen;
    element('overlay-status').textContent = main ? '' : 'Paused';
    element('resume').textContent = main ? (played ? 'Continue' : 'Play') : 'Resume';
    for (const id of ['open-saved', 'open-credits', 'version']) element(id).hidden = !main;
    element('main-menu').hidden = element('open-photo').hidden = main;
    element('menu').hidden = false;
    trail.length = 0;
    menu.refresh();
    showPage('root');
  };

  element('resume').addEventListener('click', () => ctx.play());
  element('open-map').addEventListener('click', () => ctx.openMap());
  element('open-photo').addEventListener('click', () => ctx.openPhoto());
  element('race-restart').addEventListener('click', () => {
    ctx.race.begin();
    ctx.play();
  });
  element('challenge-start').addEventListener('click', () => {
    ctx.race.accept();
    ctx.play();
  });
  /** What was finished last: the race, or a small activity. */
  let last = null;
  ctx.events.on('race_finished', () => (last = 'race'));
  ctx.events.on('run_finished', ({ value }) => (last = value > 0 ? 'run' : last));
  const linkOfLast = () => {
    const { seed } = ctx.plan;
    if (last === 'run') {
      const { kind, value } = ctx.runs.result;
      return runLink({ seed, kind, value: ctx.runs.records.best(kind) ?? value });
    }
    const { course, car, time } = ctx.race.result;
    return challengeLink({ seed, course, car, time: ctx.race.records.best(recordKey(course, car)) ?? time });
  };
  element('challenge-copy').addEventListener('click', async () => {
    const link = linkOfLast();
    try {
      await navigator.clipboard.writeText(link);
      element('challenge-copy').textContent = 'Link copied';
    } catch {
      // Not allowed: show it, so that it can be copied by hand.
      const field = element('challenge-link');
      field.hidden = false;
      field.value = link;
      field.focus();
      field.select();
    }
  });
  element('run-quit').addEventListener('click', () => {
    ctx.runs.quit();
    menu.refresh();
    element('resume').focus();
  });
  element('race-quit').addEventListener('click', () => {
    ctx.race.quit();
    menu.refresh();
    element('resume').focus();
  });
  element('main-menu').addEventListener('click', () => ctx.toStart());
  for (const link of element('menu').querySelectorAll('[data-open]')) {
    link.addEventListener('click', () => {
      trail.push({ page, focus: link });
      if (link.dataset.open === 'results') results.refresh();
      if (link.dataset.open === 'goals') goals.refresh();
      showPage(link.dataset.open);
    });
  }
  for (const button of element('menu').querySelectorAll('.back')) button.addEventListener('click', () => menu.back());
  overlay.addEventListener('keydown', (event) => {
    const x = Number(event.code === 'ArrowRight') - Number(event.code === 'ArrowLeft');
    const y = Number(event.code === 'ArrowDown') - Number(event.code === 'ArrowUp');
    if ((!x && !y) || element('menu').hidden) return;
    if (x && event.target.type === 'range') return; // the slider moves
    event.preventDefault();
    moveFocus(pages.get(page), x, y);
  });

  const menu = {
    /** 'loading' until the city is ready, then 'main' or 'pause': the last one shown. */
    screen: 'loading',
    /** The page on screen. */
    get element() {
      return pages.get(page);
    },
    get page() {
      return page;
    },
    closeQuestion: settings.closeQuestion,
    /** One step back. @returns {boolean} false on the first page */
    back() {
      const last = trail.pop();
      if (!last) {
        if (page === 'root') return false;
        ctx.play(); // it was opened from the game
        return true;
      }
      showPage(last.page, last.focus);
      return true;
    },
    /** One page alone, from the game and back to it. */
    open(name) {
      if (name === 'cars') cars.refresh();
      showPage(name);
    },
    /** After the map: the same page as before it. */
    focus() {
      element('open-map').focus({ preventScroll: true });
    },
    refresh() {
      settings.refresh();
      element('race-actions').hidden = ctx.race.phase === 'idle' || menu.screen === 'main';
      element('race-quit').hidden = !ctx.race.active;
      const { challenge, result } = ctx.race;
      const run = ctx.runs.challenge;
      element('run-quit').hidden = !ctx.runs.active || menu.screen === 'main';
      element('challenge-start').hidden = !challenge || menu.screen !== 'main'; // never the first button in a paused race
      element('challenge-note').hidden = !challenge && !run && !ctx.oldChallenge;
      element('challenge-note').textContent = challenge
        ? `Challenge: beat ${formatTime(challenge.time)} on ${COURSE_NAMES[challenge.course]} in the ${CAR_NAMES[challenge.car]}.`
        : run ? `Challenge: ${challengeText(run)}. ${PLACE_NAMES[run.kind]} is on the map${ctx.runs.plans[run.kind] ? RUN_KINDS[run.kind].car ? `, and it needs the ${CAR_NAMES[RUN_KINDS[run.kind].car]}` : RUN_KINDS[run.kind].boat ? ', and it needs the motorboat' : '' : ', and any car will do'}.`
        : 'This challenge was made with an earlier version of the game, with other driving or another city, so its result does not count here. Races and activities work as usual.';
      element('challenge-copy').hidden = (!result && !ctx.runs.result) || menu.screen === 'main';
      element('challenge-copy').textContent = 'Copy challenge link';
      element('challenge-link').hidden = true;
    },
    /** @param {boolean} started false for the start menu, once the city is ready; true each time the game pauses */
    show(started) {
      played ||= started;
      showScreen(started ? 'pause' : 'main');
    },
  };
  return menu;
}
