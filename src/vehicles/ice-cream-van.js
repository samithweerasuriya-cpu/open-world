import { CHIME } from '../config.js';
import { BODIES } from './car-models.js';

/** The chime of the ice cream van, on until it is pressed again. While the van stands, people near it come over and get something. */
export function createIceCreamVan(ctx) {
  const { vehicles, entities, input, events } = ctx;
  const served = new Map(); // person -> their life when they had theirs: each gets one
  const driven = () => (vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle'));
  let ringing = null; // the van whose chime is on
  let at = 0; // seconds into the tune
  let next = 0;
  let look = 0;
  const stop = () => {
    ringing = null;
    for (const person of ctx.walkers?.active ?? []) if (person.react === 'treat') person.reactUntil = 0;
  };
  /** @param {{ dirX: number, dirZ: number }} way of the van */
  const call = (x, z, way, type) => {
    const { width, length } = BODIES[type];
    // Only who walks on the pavement beside the van, not across the street.
    const reaches = (dx, dz) => {
      const side = (Math.sign(dz * way.dirX - dx * way.dirZ) || 1) * (width / 2 + CHIME.close);
      return ctx.walkers.isPavement(x - way.dirZ * side, z + way.dirX * side);
    };
    for (const person of ctx.walkers.active) {
      const [dx, dz] = [person.x - x, person.z - z];
      if (Math.hypot(dx, dz) > CHIME.reach) continue;
      if (person.react === 'treat') {
        const gap = Math.max(Math.abs(dx * way.dirX + dz * way.dirZ) - length / 2, Math.abs(dz * way.dirX - dx * way.dirZ) - width / 2);
        person.close = gap < 0.9;
        if (gap > CHIME.close) continue;
        person.treat = (person.treat ?? 0) + CHIME.look;
        if (person.treat < CHIME.takes) continue;
        served.set(person, person.life);
        person.reactUntil = 0;
        events.emit('treat_served', { pedestrianId: person.id, position: { x: person.x, y: person.y, z: person.z } });
      } else if (!person.react && served.get(person) !== person.life && person.act !== 'sit' && ctx.walkers.isPavement(person.x, person.z) && reaches(dx, dz)) {
        ctx.reactions.act(person, 'treat', x, z);
        Object.assign(person, { treat: 0, close: false });
      }
    }
  };
  return {
    get offered() {
      return Boolean(BODIES[driven()?.type]?.chime);
    },
    get ringing() {
      return ringing !== null;
    },
    fixedUpdate(dt) {
      if (this.offered && input.wasPressed('car_extra')) {
        if (ringing === null) {
          ringing = vehicles.drivenId;
          at = 0;
          next = 0;
        } else stop();
        ctx.hud.help(ringing === null ? 'The chime is off' : 'The chime is on. Stop beside people, and they come');
      }
      if (ringing === null) return;
      const vehicle = entities.get(ringing, 'vehicle');
      // It rings on when its driver gets out, but not far from them, and not without the van.
      const { position: p, rotation: q } = entities.get(ringing, 'transform').current;
      const near = ctx.focus.position;
      if (!vehicle?.car || (vehicles.drivenId !== null && vehicles.drivenId !== ringing) || Math.hypot(p.x - near.x, p.z - near.z) > CHIME.left) {
        stop();
        return;
      }
      at += dt;
      while (next < CHIME.tune.length && at >= CHIME.tune[next][0] * CHIME.beat) {
        ctx.audio?.play('chime', 1, p, 0, CHIME.notes[CHIME.tune[next][1]] / CHIME.notes.c);
        next += 1;
      }
      if (at > CHIME.every) {
        at = 0;
        next = 0;
      }
      look += dt;
      if (look < CHIME.look) return;
      look = 0;
      if (Math.abs(vehicle.speed) > CHIME.slow || !ctx.reactions) return;
      const flat = Math.hypot(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) || 1;
      call(p.x, p.z, { dirX: (-2 * (q.x * q.z + q.w * q.y)) / flat, dirZ: -(1 - 2 * (q.x * q.x + q.y * q.y)) / flat }, vehicle.type);
    },
    dispose: stop,
  };
}
