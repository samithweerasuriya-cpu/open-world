import * as THREE from 'three';
import { GRAVITY, PLAYER } from '../config.js';
import { damp } from '../core/transform.js';

const SNAP = 0.3;
const flat = new THREE.Vector3();

/**
 * Walks a capsule through the physics world: slopes, kerbs, walls and jumps.
 * @param {{ RAPIER: any, world: any }} physics
 * @param {any} collider the capsule
 * @param {number} [groups] what is in its way, everything without it
 */
export function createWalker({ RAPIER, world }, collider, groups) {
  const controller = world.createCharacterController(0.03);
  controller.enableAutostep(0.35, 0.2, true); // also over fallen poles
  controller.enableSnapToGround(SNAP);
  controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((52 * Math.PI) / 180);
  const notSelf = (other) => other.handle !== collider.handle;
  let blockedSteps = 0;

  return {
    controller,
    /**
     * One physics step.
     * @param {{ velocity: THREE.Vector3, grounded: boolean }} state changed in place
     * @param {THREE.Vector3} position capsule centre, changed in place
     * @param {THREE.Vector3} wish velocity asked for, on the ground plan
     * @param {boolean} jump
     * @returns {boolean} whether a jump started
     */
    step(state, position, wish, jump, dt) {
      const v = state.velocity;
      flat.set(v.x, 0, v.z).lerp(wish, damp(state.grounded ? PLAYER.acceleration : PLAYER.airControl, dt));
      v.x = flat.x;
      v.z = flat.z;
      const jumping = state.grounded && jump;
      if (jumping) {
        v.y = PLAYER.jumpSpeed;
        controller.disableSnapToGround();
      } else {
        if (v.y <= 0) controller.enableSnapToGround(SNAP);
        // Never press down while grounded: the controller then sometimes returns no movement at
        // all on flat ground. Snapping keeps the feet down.
        v.y = state.grounded ? 0 : v.y - GRAVITY * dt;
      }

      controller.computeColliderMovement(collider, { x: v.x * dt, y: v.y * dt, z: v.z * dt }, undefined, groups, notSelf);
      const moved = controller.computedMovement();
      state.grounded = controller.computedGrounded() && v.y <= 0;
      if (v.y > 0 && moved.y < v.y * dt * 0.5) v.y = 0; // bumped the head
      // Keep only the speed we actually achieved, so walls stop us cleanly. A single blocked step
      // is a hiccup, not a wall.
      const blocked = Math.hypot(moved.x, moved.z) / dt < Math.hypot(v.x, v.z) * 0.5;
      blockedSteps = blocked ? blockedSteps + 1 : 0;
      if (blockedSteps >= PLAYER.blockedSteps) {
        v.x = moved.x / dt;
        v.z = moved.z / dt;
      }
      position.x += moved.x;
      position.y += moved.y;
      position.z += moved.z;
      return jumping;
    },
  };
}
