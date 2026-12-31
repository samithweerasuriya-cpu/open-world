import { POLICE } from '../config.js';
import { BODIES, PAINTS, PALETTE } from '../vehicles/car-models.js';
import { WORLD } from '../worlds/world.js';

const { respray: R } = POLICE;
const DARK = 0.9; // seconds of black while they paint

/** A new colour at the auto parts shop, once for each look that the police know, and only while none of them sees the player. */
export function createRespray(ctx) {
  const { vehicles, police } = ctx;
  const shop = ctx.locations.find((l) => l.type === 'garage');
  let stood = 0;
  let dark = 0;
  /** The car, if this is the place and the moment for it. */
  const ready = () => {
    const { drivenId } = vehicles;
    if (!shop || drivenId === null || !police.level) return null;
    const { x, z } = ctx.focus.position;
    if (Math.hypot(x - shop.x, z - shop.z) > R.reach) return null;
    const vehicle = ctx.entities.get(drivenId, 'vehicle');
    const { car } = police.lastSeen ?? {};
    if (car?.id !== drivenId || car.color !== vehicle.slot.color.getHex()) return null; // they do not know it as it looks now
    return vehicle.type === WORLD.patrol ? null : vehicle;
  };
  return {
    /** What the prompt says, or ''. */
    prompt() {
      if (dark > 0 || !ready()) return '';
      return police.phase === 'chase' ? `${shop.name}: not while the police see you` : `${shop.name}: stop here for a new colour`;
    },
    fixedUpdate(dt) {
      if (dark > 0) {
        dark -= dt;
        if (dark <= 0) ctx.hud.fade(false);
        return;
      }
      const vehicle = ready();
      stood = vehicle && police.phase !== 'chase' && police.phase !== 'arrest' && Math.abs(vehicle.speed) < 0.4 ? stood + dt : 0;
      if (stood < R.seconds) return;
      stood = 0;
      const now = vehicle.slot.color.getHex();
      const { colors } = BODIES[vehicle.type];
      const others = (colors.length > 1 ? colors : PALETTE[vehicle.type].map((id) => PAINTS[id])).filter((color) => color !== now);
      const next = others[Math.floor(ctx.clock.minutes * 7) % others.length];
      if (next === undefined) return;
      dark = DARK;
      ctx.hud.fade(true);
      vehicles.visuals.setHidden(vehicle.slot, false, next);
      police.lose('respray');
      const { x, y, z } = ctx.focus.position;
      ctx.events.emit('car_resprayed', { vehicleId: vehicles.drivenId, color: next, position: { x, y, z } });
      ctx.hud.toast('A new colour. The police do not know this car any more', 5);
    },
  };
}
