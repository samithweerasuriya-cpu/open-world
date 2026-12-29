import * as THREE from 'three';
import { reach, turnTo } from './reach.js';
import { BONES } from './rig.js';

export const PALM = 0.085; // metres from the wrist to the middle of the hand

const ARMS = [['upperArmL', 'foreArmL', 'handL'], ['upperArmR', 'foreArmR', 'handR']].map((arm) => arm.map((name) => BONES[name]));
const LEGS = [['thighL', 'shinL', 'footL'], ['thighR', 'shinR', 'footR']].map((leg) => leg.map((name) => BONES[name]));
const x = new THREE.Vector3();
const y = new THREE.Vector3();
const z = new THREE.Vector3();
const basis = new THREE.Matrix4();
const wrist = new THREE.Vector3();
const pole = new THREE.Vector3();
const whole = new THREE.Quaternion();

/** Where hands and feet should be, in the world: middle of the hand and how it is turned, ankles. */
export const createLimbs = () => ({
  hands: [0, 1].map(() => ({ weight: 0, at: new THREE.Vector3(), turn: new THREE.Quaternion() })),
  feet: [0, 1].map(() => ({ weight: 0, at: new THREE.Vector3() })),
});

/** The turn of a hand whose fingers and palm point that way. @param {number} k 0 left, 1 right */
export function grip(out, k, fingers, palm) {
  y.copy(fingers).normalize().negate();
  x.copy(palm).multiplyScalar(k ? -1 : 1);
  x.addScaledVector(y, -x.dot(y)).normalize();
  z.crossVectors(x, y);
  return out.setFromRotationMatrix(basis.makeBasis(x, y, z));
}

/** Bend arms and legs to their targets. @param {THREE.Object3D} root @param {THREE.Bone[]} bones */
export function holdLimbs(root, bones, { hands, feet }) {
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(whole);
  for (const k of [0, 1]) {
    const { weight, at } = feet[k];
    if (weight <= 0.001) continue;
    const [thigh, shin, foot] = LEGS[k];
    reach(bones[thigh], bones[shin], bones[foot], at, pole.set(k ? 0.12 : -0.12, 0.6, -1).applyQuaternion(whole), weight);
    turnTo(bones[foot], whole, weight);
  }
  for (const k of [0, 1]) {
    const { weight, at, turn } = hands[k];
    if (weight <= 0.001) continue;
    const [upper, lower, hand] = ARMS[k];
    wrist.set(0, PALM, 0).applyQuaternion(turn).add(at);
    reach(bones[upper], bones[lower], bones[hand], wrist, pole.set(k ? 0.5 : -0.5, -1, 0.3).applyQuaternion(whole), weight);
    turnTo(bones[hand], turn, weight);
  }
}
