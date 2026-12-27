import * as THREE from 'three';

const DEG = Math.PI / 180;
const MARGIN = 12 * DEG;
const TURN = 6 * DEG; // turning less than this keeps the last answer; well inside the margin
const WIDEN = 4 * DEG;

/**
 * Which way the camera looks on the ground plan, with some slack, so lists of instances can
 * leave out what is behind it without being rebuilt every frame.
 * @param {number} slack metres the camera may move, any way, before the next `aim`
 */
export function createViewCone(slack) {
  const ahead = new THREE.Vector3();
  let yaw = Infinity;
  let half = 0; // half the width seen, in radians, without the margin
  let nextYaw = 0;
  let nextHalf = 0;
  let x = 0;
  let z = 0;
  let fx = 0;
  let fz = -1;
  let cos = -1; // of the half width with its margin
  let sin = 0;

  const look = (camera) => {
    ahead.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const flat = Math.hypot(ahead.x, ahead.z);
    const { elements } = camera.projectionMatrix;
    // Looking up or down widens the wedge of ground directions in view.
    const reach = flat - Math.abs(ahead.y) / elements[5];
    nextHalf = reach > 0.1 ? Math.atan(1 / elements[0] / reach) : Math.PI;
    nextYaw = Math.atan2(ahead.x, -ahead.z);
  };

  return {
    /** Has the camera turned enough that the lists need sorting again? */
    turned(camera) {
      look(camera);
      const turn = Math.abs(nextYaw - yaw) % (Math.PI * 2);
      return !(Math.min(turn, Math.PI * 2 - turn) < TURN && nextHalf < half + WIDEN);
    },
    aim(camera) {
      look(camera);
      yaw = nextYaw;
      half = nextHalf;
      ({ x, z } = camera.position);
      fx = Math.sin(yaw);
      fz = -Math.cos(yaw);
      const wide = Math.min(half + MARGIN, Math.PI);
      cos = Math.cos(wide);
      sin = Math.sin(wide);
    },
    /**
     * Can any of a circle on the ground plan come into view before the next `aim`?
     * @param {number} radius how far the thing reaches from its middle
     * @param {number} keep always true within this many metres: things that cast shadows into view
     */
    sees(px, pz, radius, keep) {
      const dx = px - x;
      const dz = pz - z;
      // Metres outside the nearer edge of the cone. Allowing `slack` there moves both edges out,
      // which covers a step sideways; a wider angle alone does not, close to the camera.
      const outside = Math.abs(dx * fz - dz * fx) * cos - (dx * fx + dz * fz) * sin;
      return outside <= slack + radius || dx * dx + dz * dz < (keep + radius) ** 2;
    },
  };
}
