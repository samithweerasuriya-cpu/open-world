import { HANDLING } from '../vehicles/handling.js';

/** Speed in km/h, and with standard driving gear and revs, shown only while driving. */
export function createSpeedometer(ctx) {
  const root = document.getElementById('speed');
  const digits = document.getElementById('speed-value');
  const bar = document.getElementById('speed-bar');
  const box = document.getElementById('gearbox');
  const gear = document.getElementById('gear');
  const revs = document.getElementById('rev-bar');
  let shown = -1;
  let shownGear = 0;
  let shownRevs = -1;
  const showEngine = (type) => {
    const { engine } = ctx.vehicles;
    if (engine.gear !== shownGear) {
      shownGear = engine.gear;
      gear.textContent = shownGear < 0 ? 'R' : shownGear;
    }
    const turning = Math.round((engine.rpm / HANDLING[type].engine.redline) * 50);
    if (turning === shownRevs) return;
    shownRevs = turning;
    revs.style.transform = `scaleX(${Math.min(1, turning / 50)})`;
    revs.classList.toggle('high', turning > 46);
  };
  return {
    update() {
      const { vehicleId } = ctx.player.state;
      const { ride } = ctx.boats;
      const driving = vehicleId !== null || ride !== null;
      if (root.hidden === driving) root.hidden = !driving;
      if (!driving) return;
      const { speed, type } = ride ?? ctx.entities.get(vehicleId, 'vehicle');
      const engine = !ride && ctx.driving.isStandard(vehicleId);
      if (box.hidden === engine) box.hidden = !engine;
      if (engine) showEngine(type);
      const kmh = Math.round(Math.abs(speed) * 3.6);
      if (kmh === shown) return;
      shown = kmh;
      digits.textContent = kmh;
      bar.style.transform = `scaleX(${Math.min(1, kmh / (ride?.topSpeed ?? HANDLING[type].topSpeed))})`;
    },
  };
}
