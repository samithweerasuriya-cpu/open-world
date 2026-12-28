import { needsReload } from '../core/reload.js';
import { FRAME_LIMITS, QUALITY_CHOICES, SENSITIVITY, VOLUMES } from '../save/settings.js';

const element = (id) => document.getElementById(id);
const title = (name) => name[0].toUpperCase() + name.slice(1);

/** One button for each value. */
function addChoices(row, values, label, pick) {
  for (const value of values) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label(value);
    button.dataset.value = value;
    button.addEventListener('click', () => pick(value));
    row.append(button);
  }
}

function showChoice(row, value) {
  for (const button of row.children) button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
}

/** Start screen and pause menu: controls, settings and race buttons. */
export function createPauseMenu(ctx) {
  const { settings } = ctx;
  const choices = element('quality-choices');
  const note = element('quality-note');
  const limits = element('limit-choices');
  const question = element('reload-confirm');
  const slider = element('sensitivity');
  const shown = element('sensitivity-value');
  const invert = element('invert-y');
  const mute = element('mute');

  let asked = null; // the level waiting for an answer

  const ask = (name) => {
    asked = name;
    const kept = ctx.save.canStore() ? 'but keep settings and best times' : 'and your best times too, because this browser stores nothing';
    element('reload-question').textContent = `${name === 'ultra' ? 'Ultra' : 'Leaving ultra'} needs a reload. You lose your place, car, race, health and waypoint, ${kept}.`;
    question.hidden = false;
    element('reload-yes').focus();
  };
  addChoices(choices, QUALITY_CHOICES, title, (name) => {
    if (needsReload(ctx.qualityName, name)) ask(name);
    else ctx.chooseQuality(name);
  });
  element('reload-yes').addEventListener('click', () => ctx.reloadWith(asked));
  element('reload-no').addEventListener('click', () => menu.closeQuestion());
  addChoices(limits, FRAME_LIMITS, (limit) => (limit === 'screen' ? 'Screen rate' : `${limit} fps`), (limit) => ctx.chooseLimit(limit));
  Object.assign(slider, { min: SENSITIVITY.min, max: SENSITIVITY.max, step: 0.05 });
  slider.addEventListener('input', () => {
    settings.set('sensitivity', Number(slider.value));
    menu.refresh();
  });
  invert.addEventListener('change', () => settings.set('invertY', invert.checked));
  const setSound = (key, value) => {
    settings.set(key, value);
    ctx.audio.setVolumes();
    menu.refresh();
  };
  for (const key of VOLUMES) {
    const volume = element(key);
    Object.assign(volume, { min: 0, max: 1, step: 0.05 });
    volume.addEventListener('input', () => setSound(key, Number(volume.value)));
  }
  mute.addEventListener('click', () => setSound('muted', !settings.values.muted));
  element('resume').addEventListener('click', () => ctx.captureMouse());
  element('open-map').addEventListener('click', () => ctx.openMap());
  element('race-restart').addEventListener('click', () => {
    ctx.race.begin();
    ctx.captureMouse();
  });
  element('race-quit').addEventListener('click', () => {
    ctx.race.quit();
    menu.refresh();
  });

  const menu = {
    /** Drops an open question about a reload; nothing has changed yet. */
    closeQuestion() {
      asked = null;
      question.hidden = true;
    },
    refresh() {
      showChoice(choices, ctx.qualityMode);
      showChoice(limits, ctx.frameLimit.limit);
      element('limit-note').textContent = { address: 'Set by the address of this page.', level: `${title(ctx.qualityName)} starts at this limit.` }[ctx.limitFrom] ?? '';
      note.textContent = ctx.qualityMode === 'auto' ? `Now ${ctx.qualityName}. Steps down by itself if the game runs slowly.` : '';
      slider.value = settings.values.sensitivity;
      shown.textContent = `${Number(settings.values.sensitivity).toFixed(2)}x`;
      invert.checked = settings.values.invertY;
      for (const key of VOLUMES) {
        element(key).value = settings.values[key];
        element(`${key}-value`).textContent = `${Math.round(settings.values[key] * 100)}%`;
      }
      mute.setAttribute('aria-pressed', String(settings.values.muted));
      element('race-actions').hidden = ctx.race.phase === 'idle';
      element('race-quit').hidden = !ctx.race.active;
    },
    /** Called once the city is ready, and again each time the game pauses. */
    show(started) {
      element('overlay-status').textContent = started ? 'Paused' : 'Ready';
      element('resume').textContent = started ? 'Resume' : 'Play';
      element('menu').hidden = false;
      menu.closeQuestion();
      menu.refresh();
    },
  };
  return menu;
}
