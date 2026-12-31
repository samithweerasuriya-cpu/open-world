import { JUMPS } from '../config.js';
import { BODIES } from './car-models.js';

/** The springs of the scrap buggy throw it into the air. How far it flies is told, and a long jump counts. */
export function createBuggyJumps(ctx) {
  const { vehicles, entities, events, input } = ctx;
  let rested = 0;
  const from = { x: 0, z: 0, time: 0, placements: -1, id: null };
  const driven = () => (vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle'));
  return {
    get offered() {
      return Boolean(BODIES[driven()?.type]?.cage);
    },
    fixedUpdate(dt) {
      const vehicle = driven();
      rested += dt;
      if (!vehicle?.car || !this.offered) {
        from.id = null;
        return;
      }
      const { position: p, rotation: q } = entities.get(vehicles.drivenId, 'transform').current;
      const { rigid } = vehicle.car;
      if (input.wasPressed('car_extra') && vehicle.car.grounded >= 3 && rested > JUMPS.rest) {
        rested = 0;
        const v = rigid.linvel();
        rigid.setLinvel({ x: v.x, y: Math.max(v.y, 0) + JUMPS.kick, z: v.z }, true);
        ctx.audio?.play('hit-drum', 0.5, p);
      }
      if (vehicle.car.grounded === 0) {
        // It stays level in the air, or it would land on its nose.
        const spin = rigid.angvel();
        const left = JUMPS.calm ** dt;
        rigid.setAngvel({ x: spin.x * left, y: spin.y, z: spin.z * left }, true);
        if (from.id !== vehicles.drivenId) Object.assign(from, { x: p.x, z: p.z, time: 0, placements: vehicle.placements, id: vehicles.drivenId });
        from.time += dt;
        return;
      }
      if (vehicle.car.grounded < 2 || from.id === null) return;
      const upright = 1 - 2 * (q.x * q.x + q.z * q.z) > JUMPS.upright;
      const metres = Math.hypot(p.x - from.x, p.z - from.z);
      if (from.time > JUMPS.seconds && metres > JUMPS.told && upright && from.placements === vehicle.placements) {
        ctx.hud.toast(`Jump: ${Math.round(metres)} m`, 3);
        if (metres >= JUMPS.long) events.emit('long_jump', { vehicleId: from.id, metres, position: { x: p.x, y: p.y, z: p.z } });
      }
      from.id = null;
    },
  };
}
