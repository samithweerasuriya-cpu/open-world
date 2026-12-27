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
export const JOINT = Object.fromEntries(JOINTS.map(([name, , x, y, z]) => [name, [x, y, z]]));
export const THIGH = JOINT.thighL[1] - JOINT.shinL[1];
export const SHIN = JOINT.shinL[1] - JOINT.footL[1];
export const ANKLE = JOINT.footL[1];

const inverses = JOINTS.map(([, , x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z));

/** A fresh set of bones; the inverse matrices are shared by every character. */
export function createSkeleton() {
  const bones = JOINTS.map(([name, parent, x, y, z]) => {
    const bone = new THREE.Bone();
    bone.name = name;
    const from = parent ? JOINT[parent] : [0, 0, 0];
    bone.position.set(x - from[0], y - from[1], z - from[2]);
    bone.rotation.order = 'YXZ';
    return bone;
  });
  JOINTS.forEach(([, parent], i) => parent && bones[BONES[parent]].add(bones[i]));
  return new THREE.Skeleton(bones, inverses);
}
