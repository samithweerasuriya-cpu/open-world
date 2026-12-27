import { QUALITY_CHOICES, SENSITIVITY } from '../save/settings.js';

const element = (id) => document.getElementById(id);

/** Start screen and pause menu: controls, settings and race buttons. */
export function createPauseMenu(ctx) {
  const { settings } = ctx;
  const choices = element('quality-choices');
  const note = element('quality-note');
  const slider = element('sensitivity');
  const shown = element('sensitivity-value');
  const invert = element('invert-y');

  for (const name of QUALITY_CHOICES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name[0].toUpperCase() + name.slice(1);
    button.dataset.quality = name;
    button.addEventListener('click', () => ctx.chooseQuality(name));
    choices.append(button);
  }
  Object.assign(slider, { min: SENSITIVITY.min, max: SENSITIVITY.max, step: 0.05 });
  slider.addEventListener('input', () => {
    settings.set('sensitivity', Number(slider.value));
    menu.refresh();
  });
  invert.addEventListener('change', () => settings.set('invertY', invert.checked));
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
    refresh() {
      for (const button of choices.children) button.setAttribute('aria-pressed', String(button.dataset.quality === ctx.qualityMode));
      note.textContent = ctx.qualityMode === 'auto' ? `Now ${ctx.qualityName}. Steps down by itself if the game runs slowly.` : '';
      slider.value = settings.values.sensitivity;
      shown.textContent = `${Number(settings.values.sensitivity).toFixed(2)}x`;
      invert.checked = settings.values.invertY;
      element('race-actions').hidden = ctx.race.phase === 'idle';
      element('race-quit').hidden = !ctx.race.active;
    },
    /** Called once the city is ready, and again each time the game pauses. */
    show(started) {
      element('overlay-status').textContent = started ? 'Paused' : 'Ready';
      element('resume').textContent = started ? 'Resume' : 'Play';
      element('menu').hidden = false;
      menu.refresh();
    },
  };
  return menu;
}
