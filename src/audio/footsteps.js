import { PLAYER } from '../config.js';
import { groundAt } from '../world/underfoot.js';
import { FEET } from './spec.js';

const share = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));
const named = (kind) => ({
  asphalt: `${kind}-asphalt`, pavement: `${kind}-pavement`, planks: `${kind}-planks`,
  grass: `${kind}-grass`, soil: `${kind}-soil`, sand: `${kind}-sand`,
});
const STEP = named('step');
const JUMP = named('jump');
const LAND = named('land');

/**
 * Steps, jumps and landings of the player. A foot comes down at phase 0 and 0.5 of the gait.
 * @param {(id: string, strength: number, at: object) => boolean} play
 */
export function createFootsteps({ player, plan }, play) {
  const { state, character, transform } = player;
  const feet = { x: 0, y: 0, z: 0 };
  let half = 0; // which half of the gait the last frame was in
  let placements = -1;
  let airborne = 0; // seconds
  let falling = 0; // m/s, the fastest on the way down
  let grounded = true;
  let quiet = 0; // seconds until the next step may sound

  return {
    /** Once per frame of play. */
    update(dt) {
      const now = Math.floor(character.phase * 2);
      const stepped = now !== half;
      half = now;
      quiet -= dt;
      const { velocity } = state;
      if (state.vehicleId !== null || state.aboard || player.boarding || state.placements !== placements) {
        placements = state.placements;
        airborne = falling = 0;
        grounded = true;
        return;
      }
      const { x, y, z } = transform.render.position;
      feet.x = x;
      feet.y = y - PLAYER.halfHeight - PLAYER.radius;
      feet.z = z;
      if (!state.grounded) {
        if (grounded && velocity.y > PLAYER.jumpSpeed / 2) play(JUMP[groundAt(plan, x, z, feet.y)], FEET.jump, feet);
        grounded = false;
        airborne += dt;
        falling = Math.max(falling, -velocity.y);
        return;
      }
      if (!grounded && airborne > FEET.air && falling > FEET.land.from) {
        play(LAND[groundAt(plan, x, z, feet.y)], FEET.land.least + (1 - FEET.land.least) * share(falling, FEET.land.from, FEET.land.to), feet);
        quiet = FEET.afterLanding;
      }
      grounded = true;
      airborne = falling = 0;
      if (!stepped || quiet > 0) return;
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed < FEET.slowest) return;
      play(STEP[groundAt(plan, x, z, feet.y)], FEET.walk + (FEET.sprint - FEET.walk) * share(speed, PLAYER.walkSpeed, PLAYER.sprintSpeed), feet);
    },
  };
}
