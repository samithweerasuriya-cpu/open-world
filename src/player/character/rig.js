import * as THREE from 'three';

/** Joint positions of a 1.8 m figure standing at ease, feet at y = 0, facing -z. */
const JOINTS = [
  // name, parent, x, y, z
  ['hips', null, 0, 0.94, 0],
  ['spine', 'hips', 0, 1.08, 0.005],
  ['chest', 'spine', 0, 1.24, 0.01],
  ['neck', 'chest', 0, 1.51, 0.018],
  ['head', 'neck', 0, 1.6, 0.005],
  ...[-1, 1].flatMap((s) => {
    const k = s < 0 ? 'L' : 'R';
    return [
      [`upperArm${k}`, 'chest', s * 0.193, 1.455, 0.012],
      [`foreArm${k}`, `upperArm${k}`, s * 0.213, 1.175, 0.018],
      [`hand${k}`, `foreArm${k}`, s * 0.218, 0.925, 0.006],
      [`thigh${k}`, 'hips', s * 0.092, 0.91, 0],
      [`shin${k}`, `thigh${k}`, s * 0.098, 0.495, 0.002],
      [`foot${k}`, `shin${k}`, s * 0.1, 0.085, 0.018],
    ];
  }),
];

export const BONES = Object.fromEntries(JOINTS.map(([name], i) => [name, i]));
export const PARENT = Object.fromEntries(JOINTS.map(([name, parent]) => [name, parent]));
export const JOINT = Object.fromEntries(JOINTS.map(([name, , x, y, z]) => [name, [x, y, z]]));
export const THIGH = JOINT.thighL[1] - JOINT.shinL[1];
export const SHIN = JOINT.shinL[1] - JOINT.footL[1];
export const ANKLE = JOINT.footL[1];

const OWN = JOINTS.map(([, , x, y, z]) => [x, y, z]);
const inverses = new Map();

/**
 * A fresh set of bones; the inverse matrices are shared by everybody with the same joints.
 * @param {number[][]} joints of a person, in the order of BONES
 */
export function createSkeleton(joints = OWN) {
  if (!inverses.has(joints)) inverses.set(joints, joints.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z)));
  const bones = JOINTS.map(([name, parent], i) => {
    const bone = new THREE.Bone();
    bone.name = name;
    const from = parent ? joints[BONES[parent]] : [0, 0, 0];
    bone.position.set(joints[i][0] - from[0], joints[i][1] - from[1], joints[i][2] - from[2]);
    bone.rotation.order = 'YXZ';
    return bone;
  });
  JOINTS.forEach(([, parent], i) => parent && bones[BONES[parent]].add(bones[i]));
  return new THREE.Skeleton(bones, inverses.get(joints));
}
