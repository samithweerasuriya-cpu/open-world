import { HANDLING } from '../vehicles/handling.js';

/** Speed in km/h, shown only while driving. */
export function createSpeedometer(ctx) {
  const root = document.getElementById('speed');
  const digits = document.getElementById('speed-value');
  const bar = document.getElementById('speed-bar');
  let shown = -1;
  return {
    update() {
      const { vehicleId } = ctx.player.state;
      const driving = vehicleId !== null;
      if (root.hidden === driving) root.hidden = !driving;
      if (!driving) return;
      const { speed, type } = ctx.entities.get(vehicleId, 'vehicle');
      const kmh = Math.round(Math.abs(speed) * 3.6);
      if (kmh === shown) return;
      shown = kmh;
      digits.textContent = kmh;
      bar.style.transform = `scaleX(${Math.min(1, kmh / HANDLING[type].topSpeed)})`;
    },
  };
}
