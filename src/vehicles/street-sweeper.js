import { SWEEPER } from '../config.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { BODIES } from './car-models.js';

/** The brushes of the street sweeper, on until they are pressed again: a clean wet track on the street. Every new piece of street counts once. */
export function createStreetSweeper(ctx) {
  const { plan, vehicles, entities, input, events, world } = ctx;
  const driven = () => (vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle'));
  let clean = null; // squares of street, those of earlier visits too while the deed is not done
  let fresh = []; // of the stretch that is not full yet
  const road = {};
  const last = { x: 0, z: 0 };
  let on = false;
  let hum = 0;
  let due = 0;
  return {
    get offered() {
      return Boolean(BODIES[driven()?.type]?.brushes);
    },
    get sweeping() {
      return on;
    },
    fixedUpdate(dt) {
      if (!this.offered) {
        on = false;
        return;
      }
      if (input.wasPressed('car_extra')) {
        on = !on;
        ctx.hud.help(on ? 'The brushes turn. They clean what you drive over' : 'The brushes are up');
      }
      if (!on) return;
      const vehicle = driven();
      const { position: p, rotation: q } = entities.get(vehicles.drivenId, 'transform').current;
      const { width, length, hull, clearance, brushes } = BODIES[vehicle.type];
      const [fx, fz] = [-2 * (q.x * q.z + q.w * q.y), -(1 - 2 * (q.x * q.x + q.y * q.y))];
      const ground = p.y - hull / 2 - clearance;
      hum -= dt;
      if (hum <= 0) {
        hum = SWEEPER.hum;
        ctx.audio?.play('steam', 0.35, p);
      }
      due += dt;
      if (due > SWEEPER.every) {
        due = 0;
        for (const side of [-1, 1]) {
          const [x, z] = [p.x + fx * -brushes[1] - fz * side * brushes[0], p.z + fz * -brushes[1] + fx * side * brushes[0]];
          world.particles.emit('spray', x, ground + 0.08, z, -fz * side * 0.7, 0.5, fx * side * 0.7, 0.5, 0.6, ground);
        }
      }
      if (Math.hypot(p.x - last.x, p.z - last.z) < SWEEPER.step || (vehicle.car?.grounded ?? 4) < 2) return;
      Object.assign(last, { x: p.x, z: p.z });
      const [x, z] = [p.x - fx * (length / 2 - 0.4), p.z - fz * (length / 2 - 0.4)];
      ctx.marks?.wet(x, ground, z, width / 2 + 0.15, 1);
      if (Math.abs(vehicle.speed) * 3.6 > SWEEPER.fast || nearestRoad(plan.network, x, z, road).beyond > 0) return;
      const square = `${Math.floor(x / SWEEPER.square)}-${Math.floor(z / SWEEPER.square)}`;
      clean ??= new Set(ctx.deeds?.stepsHere('sweeper'));
      if (clean.has(square)) return;
      clean.add(square);
      fresh.push(square);
      if (fresh.length < SWEEPER.stretch) return;
      events.emit('street_swept', { steps: fresh, position: { x, y: ground, z } });
      fresh = [];
    },
  };
}
