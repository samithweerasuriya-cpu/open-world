import * as THREE from 'three';

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const to = new THREE.Vector3();
const side = new THREE.Vector3();
const knee = new THREE.Vector3();
const from = new THREE.Vector3();
const turn = new THREE.Quaternion();
const parent = new THREE.Quaternion();
const own = new THREE.Quaternion();
const before = new THREE.Quaternion();

/** Turn a bone so that what pointed along `now` points along `want`, both in world space and of length 1. */
function swing(bone, now, want) {
  turn.setFromUnitVectors(now, want);
  bone.parent.getWorldQuaternion(parent);
  bone.getWorldQuaternion(own);
  bone.quaternion.copy(parent.invert()).multiply(turn).multiply(own);
  bone.updateMatrixWorld(true);
}

/**
 * Bend an arm or a leg so that its end reaches a point; where it is too far, the limb points at it. The world
 * matrices of the three bones must be up to date, and are so afterwards.
 * @param {THREE.Bone} upper @param {THREE.Bone} lower @param {THREE.Bone} end
 * @param {THREE.Vector3} target in the world
 * @param {THREE.Vector3} pole where the elbow or knee should point, a direction in the world
 * @param {number} weight 0 leaves the pose as it is
 */
export function reach(upper, lower, end, target, pole, weight = 1) {
  if (weight <= 0.001) return;
  a.setFromMatrixPosition(upper.matrixWorld);
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(end.matrixWorld);
  to.copy(target);
  if (weight < 1) to.lerpVectors(c, target, weight);
  const first = a.distanceTo(b);
  const second = b.distanceTo(c);
  to.sub(a);
  const far = Math.max(Math.abs(first - second) + 0.01, Math.min(first + second - 0.002, to.length()));
  to.normalize();
  side.copy(pole).addScaledVector(to, -pole.dot(to));
  if (side.lengthSq() < 1e-6) side.set(0, 0, -1).addScaledVector(to, to.z);
  side.normalize();
  const along = (first * first + far * far - second * second) / (2 * first * far);
  knee.copy(to).multiplyScalar(along).addScaledVector(side, Math.sqrt(Math.max(0, 1 - along * along)));
  swing(upper, from.copy(b).sub(a).normalize(), knee);
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(end.matrixWorld);
  to.multiplyScalar(far).add(a).sub(b).normalize();
  swing(lower, from.copy(c).sub(b).normalize(), to);
}

/** Give a bone a turn in the world, partly or fully. */
export function turnTo(bone, rotation, weight = 1) {
  if (weight <= 0.001) return;
  bone.parent.getWorldQuaternion(parent);
  before.copy(parent.invert()).multiply(rotation);
  bone.quaternion.slerp(before, weight);
  bone.updateMatrixWorld(true);
}
