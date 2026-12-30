import { LEFT_CAR } from '../config.js';

/**
 * An activity belongs to the car it began with. Who gets out is told to come back, sees the car on both maps, and has
 * a minute; it also ends when that car is gone: in deep water, or set elsewhere by the game.
 */
export function createLeftCar(ctx) {
  const { race, runs, player, entities, plan } = ctx;
  let away = 0;
  let placed = 0;
  const left = {
    /** The car somebody has to go back to, or null. */
    vehicleId: null,
    get seconds() {
      return Math.max(0, Math.ceil(LEFT_CAR.seconds - away));
    },
    get position() {
      return left.vehicleId === null ? null : entities.get(left.vehicleId, 'transform').render.position;
    },
    text: () => `Get back into your car: ${left.seconds} s left`,
    fixedUpdate(dt) {
      const activity = race.phase === 'running' ? race : runs.active && runs.ownCar ? runs : null;
      const id = activity?.vehicleId ?? null;
      if (id === null || player.state.vehicleId === id) {
        left.vehicleId = null;
        return;
      }
      const { placements } = entities.get(id, 'vehicle');
      if (left.vehicleId !== id) [left.vehicleId, away, placed] = [id, 0, placements];
      away += dt;
      const { x, y, z } = entities.get(id, 'transform').current.position;
      const lost = placements !== placed || plan.terrain.waterDepth(x, y - 0.5, z) > LEFT_CAR.deep;
      if (!lost && away < LEFT_CAR.seconds) return;
      left.vehicleId = null;
      activity.quit(lost ? 'Your car is gone: that ends it' : 'You left your car: that ends it');
    },
  };
  return left;
}
