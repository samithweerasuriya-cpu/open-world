import { CAMERA, OWNING, SINGLE_COST } from '../config.js';
import { needsReload, PHONE_CHOICES } from '../core/reload.js';
import { PHONE_CROWDS, SINGLES, singleOfLevel } from '../core/single-settings.js';
import { DAY_LENGTHS, DRIVING_CHOICES, FIELD_OF_VIEW, FRAME_LIMITS, GEAR_CHOICES, HUD_SIZE, MOTION_CHOICES, QUALITY_CHOICES, SENSITIVITY, SPRINT_CHOICES, TEXT_SIZE, TOUCH_CHOICES, TOUCH_RANGE, VOLUMES, WEATHER_CHOICES } from '../save/settings.js';
import { formatMoney } from '../owning/earning.js';
import { createKeysMenu } from './keys-menu.js';
import { addBadges } from './wanted-view.js';

const element = (id) => document.getElementById(id);
const title = (name) => name[0].toUpperCase() + name.slice(1);
const TOUCH_SWITCHES = ['left', 'gas', 'vibrate'];
const LABELS = { shadows: { low: 'Off' }, reflections: { low: 'Off' }, crowd: { off: 'None' } };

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

/** The settings page: graphics, sound, controls and game. */
export function createSettingsMenu(ctx) {
  const { settings } = ctx;
  const bindings = createKeysMenu(ctx);
  const question = element('reload-confirm');
  const slider = element('sensitivity');
  const view = element('fov');
  const invert = element('invert-y');
  const stats = element('show-stats');
  const mute = element('mute');
  let agreed = null; // what happens after "Reload now"

  const ask = (what, action) => {
    agreed = action;
    const kept = ctx.save.canStore() ? 'but keep settings and best times' : 'and your best times too, because this browser stores nothing';
    element('reload-question').textContent = `${what} needs a reload. You lose your place, car, race, health and waypoint, ${kept}.`;
    question.hidden = false;
    element('reload-yes').focus();
  };
  element('reload-yes').addEventListener('click', () => agreed());
  element('reload-no').addEventListener('click', () => {
    menu.closeQuestion();
    element('quality-choices').querySelector('[aria-pressed="true"]')?.focus();
  });
  const pickLevel = (name) => {
    if (needsReload(ctx.qualityName, name)) ask(name === 'ultra' ? 'Ultra' : 'Leaving ultra', () => ctx.reloadWith(name));
    else ctx.chooseQuality(name);
  };
  addChoices(element('quality-choices'), ctx.phone ? PHONE_CHOICES : QUALITY_CHOICES, title, pickLevel);
  addChoices(element('limit-choices'), FRAME_LIMITS, (limit) => (limit === 'screen' ? 'Screen rate' : `${limit} fps`), (limit) => ctx.chooseLimit(limit));

  const rows = {};
  const choicesOf = (key) => (key !== 'crowd' ? SINGLES[key] : ctx.phone ? PHONE_CROWDS : SINGLES.crowd.filter((value) => value !== 'few'));
  for (const key in SINGLES) {
    rows[key] = element(`${key}-choices`);
    addChoices(rows[key], choicesOf(key), (value) => LABELS[key]?.[value] ?? title(value), (value) => {
      if (key === 'edges' && !ctx.quality.lastPass && value !== (ctx.singles.edges ?? 'on')) ask('Smooth edges', () => ctx.reloadWithSingle(key, value));
      else ctx.chooseSingle(key, value);
    });
  }
  element('graphics-defaults').addEventListener('click', () => {
    if (needsReload(ctx.qualityName, 'auto') || ctx.singles.edges === 'off') ask('Restoring the defaults', () => {
      settings.set('fov', CAMERA.fov);
      ctx.reloadWithDefaults();
    });
    else {
      settings.set('fov', CAMERA.fov);
      ctx.restoreGraphics();
      menu.refresh();
    }
  });

  const tabs = [...element('tabs').children];
  const showTab = (name) => {
    for (const tab of tabs) {
      const chosen = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(chosen));
      element(`tab-${tab.dataset.tab}`).hidden = !chosen;
    }
    menu.closeQuestion();
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => showTab(tab.dataset.tab));
    tab.addEventListener('focus', () => showTab(tab.dataset.tab));
  }

  Object.assign(slider, { min: SENSITIVITY.min, max: SENSITIVITY.max, step: 0.05 });
  slider.addEventListener('input', () => {
    settings.set('sensitivity', Number(slider.value));
    menu.refresh();
  });
  Object.assign(view, { ...FIELD_OF_VIEW, step: 1 });
  view.addEventListener('input', () => {
    settings.set('fov', Number(view.value));
    menu.refresh();
  });
  element('pad-vibrate').addEventListener('change', (event) => settings.set('padVibrate', event.target.checked));
  invert.addEventListener('change', () => settings.set('invertY', invert.checked));
  stats.addEventListener('change', () => ctx.hud.toggleStats());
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
  const setClock = (key, value) => {
    settings.set(key, value);
    menu.refresh();
  };
  addChoices(element('day-choices'), DAY_LENGTHS, (length) => (length === 'off' ? 'Time stands still' : `${length} min`), (length) => setClock('dayLength', length));
  addChoices(element('weather-choices'), WEATHER_CHOICES, (kind) => (kind === 'auto' ? 'Changes' : title(kind)), (kind) => ctx.chooseWeather(kind));
  const setComfort = (key, value) => {
    settings.set(key, value);
    ctx.comfort.apply();
    menu.refresh();
  };
  addChoices(element('motion-choices'), MOTION_CHOICES, (kind) => ({ auto: 'As the computer', full: 'Full', less: 'Less' })[kind], (kind) => setComfort('motion', kind));
  for (const [id, key, range] of [['text-size', 'textSize', TEXT_SIZE], ['hud-size', 'hudSize', HUD_SIZE]]) {
    Object.assign(element(id), { ...range, step: 0.05 });
    element(id).addEventListener('input', () => setComfort(key, Number(element(id).value)));
  }
  addChoices(element('sprint-choices'), SPRINT_CHOICES, (kind) => (kind === 'hold' ? 'Hold the key' : 'Press once'), (kind) => {
    settings.set('sprint', kind);
    ctx.applyBindings();
    menu.refresh();
  });
  addChoices(element('driving-choices'), DRIVING_CHOICES, (kind) => (kind === 'classic' ? 'Classic' : 'Standard'), (kind) => setClock('drivingStyle', kind));
  addChoices(element('gears-choices'), GEAR_CHOICES, (kind) => (kind === 'auto' ? 'Automatic' : 'By hand'), (kind) => setClock('gears', kind));
  element('damage-drives').addEventListener('change', (event) => settings.set('damageDrives', event.target.checked));
  addBadges(element('police-badges'), 3);
  element('police').addEventListener('change', (event) => settings.set('police', event.target.checked));
  element('free-garage').addEventListener('change', (event) => settings.set('freeGarage', event.target.checked));
  element('start-money').addEventListener('change', (event) => {
    settings.set('startMoney', event.target.checked);
    if (event.target.checked) ctx.earning?.giveStart();
    menu.refresh();
  });
  addChoices(element('hours-choices'), [true, false], (hours24) => (hours24 ? '24 hours' : '12 hours'), (hours24) => setClock('hours24', hours24));
  const setTouch = (key, value) => {
    settings.set('touch', { ...settings.values.touch, [key]: value });
    ctx.touch?.refresh();
    menu.refresh();
  };
  addChoices(element('touch-choices'), TOUCH_CHOICES, title, (value) => setTouch('controls', value));
  for (const key in TOUCH_RANGE) {
    const range = element(`touch-${key}`);
    Object.assign(range, { ...TOUCH_RANGE[key], step: 0.05 });
    range.addEventListener('input', () => setTouch(key, Number(range.value)));
  }
  for (const key of TOUCH_SWITCHES) element(`touch-${key}`).addEventListener('change', (event) => setTouch(key, event.target.checked));
  // A phone has only this one of them.
  if (ctx.phone) for (const row of element('singles').children) row.hidden = row.id !== 'crowd-row';
  mute.addEventListener('click', () => setSound('muted', !settings.values.muted));

  const menu = {
    /** Drops an open question about a reload; nothing has changed yet. */
    closeQuestion() {
      agreed = null;
      question.hidden = true;
      bindings.stop();
    },
    refresh() {
      const { singles, qualityMode, qualityName } = ctx;
      showChoice(element('quality-choices'), qualityMode);
      showChoice(element('limit-choices'), ctx.frameLimit.limit);
      element('limit-note').textContent = { address: 'Set by the address of this page.', level: `${title(qualityName)} starts at this limit.` }[ctx.limitFrom] ?? '';
      let own = false;
      for (const key in SINGLES) {
        const value = key === 'crowd' && ctx.crowdSent ? 'off' : singles[key] ?? singleOfLevel(key, qualityName, ctx.phone);
        own ||= key in singles && !ctx.phone;
        showChoice(rows[key], value);
        const cost = element(`${key}-cost`);
        cost.textContent = SINGLE_COST[key][value] ?? '';
        cost.dataset.cost = cost.textContent;
      }
      element('effects-row').hidden = element('blur-row').hidden = !ctx.quality.lastPass;
      element('edges-row').hidden = ctx.phone || Boolean(ctx.quality.lastPass);
      element('quality-note').textContent = [
        qualityMode === 'auto' ? `Now ${qualityName}. Steps down by itself if the game runs slowly.` : '',
        own ? 'With your own changes below. Picking a level clears them.' : '',
      ].filter(Boolean).join(' ');
      view.value = settings.values.fov;
      element('fov-value').textContent = `${Math.round(settings.values.fov)}°`;
      slider.value = settings.values.sensitivity;
      element('sensitivity-value').textContent = `${Number(settings.values.sensitivity).toFixed(2)}x`;
      const { touch } = settings.values;
      showChoice(element('touch-choices'), touch.controls);
      for (const key in TOUCH_RANGE) {
        element(`touch-${key}`).value = touch[key];
        element(`touch-${key}-value`).textContent = `${Math.round(touch[key] * 100)}%`;
      }
      for (const key of TOUCH_SWITCHES) element(`touch-${key}`).checked = touch[key];
      showChoice(element('day-choices'), settings.values.dayLength);
      showChoice(element('weather-choices'), settings.values.weather);
      const { drivingStyle, gears, damageDrives } = settings.values;
      showChoice(element('driving-choices'), drivingStyle);
      showChoice(element('gears-choices'), gears);
      element('damage-drives').checked = damageDrives;
      element('police').checked = settings.values.police;
      element('free-garage').checked = settings.values.freeGarage;
      element('start-money').checked = settings.values.startMoney;
      element('start-money-note').textContent = `${formatMoney(OWNING.start)} to begin with, once. Switched off again, you keep it. You have ${formatMoney(ctx.ledger.money)}.`;
      element('gears-row').hidden = element('damage-drives-row').hidden = drivingStyle === 'classic';
      showChoice(element('hours-choices'), settings.values.hours24);
      showChoice(element('motion-choices'), settings.values.motion);
      showChoice(element('sprint-choices'), settings.values.sprint);
      for (const [id, key] of [['text-size', 'textSize'], ['hud-size', 'hudSize']]) {
        element(id).value = settings.values[key];
        element(`${id}-value`).textContent = `${Math.round(settings.values[key] * 100)}%`;
      }
      bindings.refresh();
      invert.checked = settings.values.invertY;
      element('pad-vibrate').checked = settings.values.padVibrate;
      stats.checked = !element('stats').hidden;
      for (const key of VOLUMES) {
        element(key).value = settings.values[key];
        element(`${key}-value`).textContent = `${Math.round(settings.values[key] * 100)}%`;
      }
      mute.setAttribute('aria-pressed', String(settings.values.muted));
    },
  };
  showTab('graphics');
  return menu;
}
