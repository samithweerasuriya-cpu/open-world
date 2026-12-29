import * as THREE from 'three';
import { KNOCKOUT } from '../config.js';
import { createCrashMeter, fallDamage } from './health.js';
import { WORLD } from '../worlds/world.js';

/**
 * Hurts the player in crashes and long falls, and wakes them at the start spot when health runs
 * out. Being moved by the game (`placements` changes) never counts as an impact.
 */
export function createVitalsSystem(ctx) {
  const { entities, events, input, player, plan, vehicles } = ctx;
  const { id, state } = player;
  const health = entities.get(id, 'health');
  const stamina = entities.get(id, 'stamina');
  const crash = createCrashMeter();
  const velocity = new THREE.Vector3();
  let downFor = null; // seconds since the knockout, or null
  let moved = false; // already at the start spot, still dark
  let vehicleId = null;
  let placements = -1;
  let falling = 0; // m/s downward in the last step in the air

  const knockOut = () => {
    downFor = 0;
    moved = false;
    ctx.race.stop();
    vehicles.holdStill(KNOCKOUT.moveAfter);
    ctx.hud.fade(true);
    const { x, y, z } = ctx.focus.position;
    events.emit('player_knocked_out', { playerId: id, cause: health.cause, position: { x, y, z } });
  };

  const wake = () => {
    const { x, z, yaw } = plan.spawn.player;
    if (state.vehicleId !== null) player.exitCar();
    ctx.world.preload(x, z);
    for (const [other] of entities.all('vehicle')) {
      const p = entities.get(other, 'transform').current.position;
      if (Math.hypot(p.x - x, p.z - z) < KNOCKOUT.clearance) vehicles.returnHome(other);
    }
    player.teleport(x, 0.2, z);
    player.face(yaw);
    ctx.cameraRig.face(yaw);
    health.restore();
    stamina.restore();
  };

  return {
    health,
    stamina,
    get down() {
      return downFor !== null;
    },
    /** First in the step, so nothing else sees the keys while the player is out. */
    fixedUpdate(dt) {
      if (downFor === null) {
        health.update(dt);
        if (health.value <= 0) knockOut();
      }
      if (downFor === null) return;
      input.clear();
      downFor += dt;
      if (!moved && downFor >= KNOCKOUT.moveAfter) {
        moved = true;
        wake();
      }
      if (downFor >= KNOCKOUT.wakeAfter) {
        downFor = null;
        ctx.hud.fade(false);
        ctx.hud.toast('You blacked out and came round here');
      }
    },
    /** After the physics step: what did it do to the player? */
    afterStep(dt) {
      const driving = state.vehicleId !== null;
      const count = driving ? entities.get(state.vehicleId, 'vehicle').placements : state.placements;
      if (vehicleId !== state.vehicleId || placements !== count) {
        vehicleId = state.vehicleId;
        placements = count;
        crash.reset();
        falling = 0;
      }
      if (driving) {
        health.damage(crash.step(vehicles.bodyOf(vehicleId).linvel(velocity)), 'crash');
        return;
      }
      // Distance really moved: the walker's own speed keeps growing while wedged on a steep slope.
      const { previous, current } = player.transform;
      if (state.grounded) {
        if (WORLD.hazards.falls) health.damage(fallDamage(falling), 'fall');
        falling = 0;
      } else falling = (previous.position.y - current.position.y) / dt;
    },
  };
}
