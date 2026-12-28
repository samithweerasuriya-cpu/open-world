import { BODIES } from '../vehicles/car-models.js';
import { HANDLING } from '../vehicles/handling.js';
import { footprint, PROP_BEHAVIOUR } from '../world/prop-behaviour.js';
import { chunkKey, chunkOf } from '../world/city-plan.js';
import { AUDIO, HITS, PROP_MATERIAL, PROP_THUMP } from './spec.js';

const NEAR = 6; // metres from the car's centre worth a closer look

/** @param {{ from: number, to: number, least: number }} range @returns {number} 0 below `from`, up to 1 */
export function strengthOf(speed, { from, to, least }) {
  if (!(speed >= from)) return 0;
  return least + (1 - least) * Math.min(1, (speed - from) / (to - from)) ** HITS.curve;
}

/**
 * The solid prop a car touches, or null. The physics only says that the car hit something that stands still.
 * @param {{ position: object, rotation: object }} pose of the car
 */
export function solidPropAt(plan, { position, rotation: q }, { width, length }) {
  const { x, z } = position;
  let fx = -2 * (q.x * q.z + q.w * q.y);
  let fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  const flat = Math.hypot(fx, fz) || 1;
  fx /= flat;
  fz /= flat;
  for (let cx = chunkOf(x - NEAR); cx <= chunkOf(x + NEAR); cx++) {
    for (let cz = chunkOf(z - NEAR); cz <= chunkOf(z + NEAR); cz++) {
      for (const prop of plan.chunks.get(chunkKey(cx, cz))?.props ?? []) {
        if (Math.abs(prop.x - x) > NEAR || Math.abs(prop.z - z) > NEAR || PROP_BEHAVIOUR[prop.type].kind !== 'solid') continue;
        for (const c of footprint(prop)) {
          const along = Math.abs((c.x - x) * fx + (c.z - z) * fz) - length / 2;
          const across = Math.abs((c.x - x) * -fz + (c.z - z) * fx) - width / 2;
          if (Math.hypot(Math.max(0, along), Math.max(0, across)) < c.r + HITS.reach) return prop;
        }
      }
    }
  }
  return null;
}

/**
 * Crashes and knocked-over things.
 * @param {(id: string, strength: number, at: object) => boolean} play
 */
export function createImpacts({ plan, entities }, play) {
  let time = 0;
  let touched = -Infinity; // when the car last reported a contact
  let held = 0; // strength of the hit that began it

  return {
    update(dt) {
      time += dt;
    },
    /** Comes every physics step while the force lasts. */
    collided({ vehicleId, otherId, impulse, position }) {
      const { type } = entities.get(vehicleId, 'vehicle');
      const strength = strengthOf(impulse / HANDLING[type].mass, HITS.car);
      if (strength === 0) return;
      const again = time - touched < HITS.apart;
      touched = time;
      if (again && strength < held + AUDIO.louder) return;
      held = strength;
      play(strength < HITS.crash ? 'hit-car-bump' : 'hit-car-crash', strength, position);
      if (otherId !== null) return;
      const prop = solidPropAt(plan, entities.get(vehicleId, 'transform').current, BODIES[type]);
      if (prop) play(`hit-${PROP_MATERIAL[prop.type]}`, strength, position);
    },
    propHit({ type, vehicleId, strength: speed, position }) {
      const strength = strengthOf(speed, HITS.prop);
      if (strength === 0) return;
      play(`hit-${PROP_MATERIAL[type]}`, strength, position);
      if (vehicleId !== null && PROP_THUMP[type]) play('hit-car-bump', strength * PROP_THUMP[type], position);
    },
    propLanded({ type, strength: speed, position }) {
      const strength = strengthOf(speed, HITS.land);
      if (strength > 0) play(`hit-${PROP_MATERIAL[type]}`, strength, position);
    },
  };
}
