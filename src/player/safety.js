import { roomLeft } from '../world/regions.js';
import { PLAYER, SAFETY } from '../config.js';
import { rideHeight } from '../vehicles/car-physics.js';
import { BODIES } from '../vehicles/car-models.js';
import { WORLD } from '../worlds/world.js';

const FEET = PLAYER.halfHeight + PLAYER.radius;

/**
 * Recovery rules:
 *   fell through the world   player returns to the last safe spot, a car to the nearest road
 *   deep water on foot       back to the last safe spot
 *   deep water in a car      engine floods, then car and driver return to the nearest road
 *   map edge                 the boundary walls stop you, with a message
 */
export function createSafetySystem(ctx) {
  const { entities, plan, player, vehicles, hud, input } = ctx;
  const { terrain } = plan;
  const safe = { ...plan.spawn.player, y: 0.2 };
  let sinceSafe = 0;
  let sinking = 0;
  let edgeToast = 0;
  let flippedFor = 0;
  const stats = { falls: 0 };

  const isBad = (p) => !Number.isFinite(p.x + p.y + p.z) || p.y < terrain.height(p.x, p.z) - SAFETY.fallMargin;

  const recoverCar = (id) => {
    const t = entities.get(id, 'transform');
    if (!Number.isFinite(t.current.position.x + t.current.position.z)) {
      t.current.position.set(safe.x, 0, safe.z);
    }
    vehicles.returnToRoad(id);
  };

  return {
    stats,
    fixedUpdate(dt) {
      const { vehicleId, grounded } = player.state;
      edgeToast -= dt;

      if (player.state.aboard) {
        // The boat has its own R, and nothing at sea is a safe place to stand.
      } else if (vehicleId === null) {
        const p = player.transform.current.position;
        const feet = p.y - FEET;
        const depth = terrain.waterDepth(p.x, feet, p.z);
        if (isBad(p) || (WORLD.hazards.deepWater && !(ctx.boats?.state.swimming > 0) && depth > SAFETY.playerDrownDepth)) {
          if (isBad(p)) stats.falls += 1;
          else hud.help('Too deep. Back to shore.');
          hud.flash();
          ctx.world.preload(safe.x, safe.z);
          player.teleport(safe.x, safe.y, safe.z);
          return;
        }
        sinceSafe += dt;
        if (grounded && depth === 0 && sinceSafe > SAFETY.safePointInterval) {
          sinceSafe = 0;
          safe.x = p.x;
          safe.y = feet + 0.1;
          safe.z = p.z;
        }
        if (input.wasPressed('reset')) hud.help(`${input.label('reset')} resets a car while you are driving`);
      } else {
        const vehicle = entities.get(vehicleId, 'vehicle');
        const p = entities.get(vehicleId, 'transform').current.position;
        const underside = p.y - BODIES[vehicle.type].hull / 2;
        if (input.wasPressed('reset')) {
          if (vehicles.reset(vehicleId) === 'road') hud.help(vehicle.owned ? 'Back on the road, and fit to drive. The garage does the rest' : 'Back on the road, and repaired');
          else hud.help(`Not on the road? Press ${input.label('reset')} again to put the car back on it`, SAFETY.resetAgain);
        }
        vehicle.flooded = WORLD.hazards.deepWater && terrain.waterDepth(p.x, underside, p.z) > SAFETY.carFloodDepth;
        if (vehicle.flooded && sinking === 0) hud.help('Engine flooded');
        sinking = vehicle.flooded ? sinking + dt : 0;
        if (sinking > SAFETY.carFloodSeconds) {
          sinking = 0;
          vehicle.flooded = false;
          hud.flash();
          recoverCar(vehicleId);
          hud.help('Car recovered to the nearest road');
        }
        flippedFor = vehicles.isFlipped(vehicleId) ? flippedFor + dt : 0;
        if (flippedFor > 1.5) {
          flippedFor = -4;
          hud.help(`Press ${input.label('reset')} to flip the car back over`);
        }
        safe.x = p.x;
        safe.z = p.z;
        safe.y = p.y - rideHeight(vehicle.type) + 0.1;
      }

      // A car left in the sea, or one that somehow fell, goes back to where it started.
      for (const [id, vehicle] of entities.all('vehicle')) {
        if (!vehicle.car) continue;
        const p = entities.get(id, 'transform').current.position;
        if (id === vehicleId) {
          if (isBad(p)) {
            stats.falls += 1;
            hud.flash();
            recoverCar(id);
          }
        } else if (isBad(p) || terrain.waterDepth(p.x, p.y, p.z) > 1.5) {
          if (isBad(p)) stats.falls += 1;
          vehicles.returnHome(id);
        }
      }

      const { x, z } = ctx.focus.position;
      if (roomLeft(x, z) < 8 && edgeToast <= 0) {
        edgeToast = 6;
        hud.toast('Edge of the map');
      }
    },
  };
}
