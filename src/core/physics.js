import RAPIER from 'rapier';
import { FIXED_DT, GRAVITY } from '../config.js';

const GROUP = { WORLD: 1, VEHICLE: 2, PLAYER: 4, WALL: 8, POLE: 16, LOOSE: 32, PERSON: 64 };
const ALL = 0xffff;
const groups = (member, mask) => ((member << 16) | mask) >>> 0;

/**
 * Collision group masks. WALL is the invisible map edge and POLE a lamp post: solid, but ignored by
 * cameras. LOOSE is anything a car can knock over: wheels and cameras ignore it.
 */
export const COLLISION = {
  world: groups(GROUP.WORLD, ALL),
  pole: groups(GROUP.POLE, ALL),
  loose: groups(GROUP.LOOSE, ALL),
  looseLow: groups(GROUP.LOOSE, ALL & ~GROUP.PLAYER), // too flat to trip over
  looseUnder: groups(GROUP.LOOSE, GROUP.WORLD | GROUP.POLE | GROUP.LOOSE), // while a car passes over it
  wall: groups(GROUP.WALL, ALL),
  vehicle: groups(GROUP.VEHICLE, ALL),
  player: groups(GROUP.PLAYER, ALL),
  person: groups(GROUP.PERSON, GROUP.PLAYER), // people in the street: only the player on foot bumps into them
  castGround: groups(ALL, GROUP.WORLD),
  castSolid: groups(ALL, GROUP.WORLD | GROUP.VEHICLE | GROUP.POLE),
  castBody: groups(ALL, GROUP.WORLD | GROUP.VEHICLE | GROUP.POLE | GROUP.LOOSE), // room for a person
  castCamera: groups(ALL, GROUP.WORLD | GROUP.VEHICLE),
};

export const IDENTITY_ROTATION = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

export async function createPhysics() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  const eventQueue = new RAPIER.EventQueue(true);
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const forceHandlers = [];

  return {
    RAPIER,
    world,
    stepMs: 0,
    /** Handler gets (colliderHandle1, colliderHandle2, impulse) after a step. */
    onContactForce(handler) {
      forceHandlers.push(handler);
    },
    /** Where two colliders touch now. @returns {boolean} false when they do not */
    contactPoint(a, b, out) {
      const [one, two] = [world.getCollider(a), world.getCollider(b)];
      let found = false;
      if (one && two) world.contactPair(one, two, (manifold) => {
        if (found || manifold.numSolverContacts() === 0) return;
        const p = manifold.solverContactPoint(0);
        if (p) found = Boolean(out.set(p.x, p.y, p.z));
      });
      return found;
    },
    step() {
      const start = performance.now();
      world.step(eventQueue);
      eventQueue.drainContactForceEvents((event) => {
        const impulse = event.totalForceMagnitude() * FIXED_DT;
        for (const handler of forceHandlers) handler(event.collider1(), event.collider2(), impulse);
      });
      this.stepMs += (performance.now() - start - this.stepMs) * 0.05;
    },
    /** Metres to the first wall in a level direction of length 1, or null. */
    wallAhead(x, y, z, dirX, dirZ, far) {
      Object.assign(ray.origin, { x, y, z });
      Object.assign(ray.dir, { x: dirX, y: 0, z: dirZ });
      const hit = world.castRay(ray, far, true, undefined, COLLISION.castGround);
      Object.assign(ray.dir, { x: 0, y: -1, z: 0 });
      return hit ? hit.timeOfImpact ?? hit.toi : null;
    },
    /** Height of the static world under a point, or null. */
    groundBelow(x, y, z, maxDistance = 60) {
      ray.origin.x = x;
      ray.origin.y = y;
      ray.origin.z = z;
      const hit = world.castRay(ray, maxDistance, true, undefined, COLLISION.castGround);
      return hit ? y - hit.timeOfImpact : null;
    },
  };
}
