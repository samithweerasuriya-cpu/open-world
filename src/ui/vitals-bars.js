import { HEALTH } from '../config.js';

const element = (id) => document.getElementById(id);

/** Health and stamina beside the minimap, each shown only when it is not full. */
export function createVitalsBars(ctx) {
  const rows = { health: element('health'), stamina: element('stamina') };
  const bars = { health: element('health-bar'), stamina: element('stamina-bar') };
  const digits = element('health-value');
  const shown = { health: 100, stamina: 100 };

  const show = (name, share) => {
    const percent = share > 0 ? Math.max(1, Math.round(share * 100)) : 0;
    if (percent === shown[name]) return false;
    shown[name] = percent;
    rows[name].classList.toggle('on', percent < 100);
    bars[name].style.transform = `scaleX(${percent / 100})`;
    return true;
  };
  ctx.events.on('player_damaged', () => {
    rows.health.animate([{ background: '#fff', color: '#181b1f' }, {}], { duration: 500, easing: 'ease-out' });
  });

  return {
    update() {
      const { health, stamina } = ctx.vitals;
      if (show('health', health.value / HEALTH.max)) digits.textContent = shown.health;
      if (show('stamina', stamina.value)) rows.stamina.classList.toggle('tired', stamina.exhausted);
    },
  };
}
