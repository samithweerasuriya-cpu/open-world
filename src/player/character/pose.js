import { ANKLE, BONES, JOINT, SHIN, THIGH } from './rig.js';

/**
 * Animation as plain numbers. Every state writes the same list of joint angles, so states
 * blend by mixing lists. Angles in radians; positive x swings a limb forward.
 */
const ARM = 10;
const LEG = 20;
export const POSE_SIZE = 30;
const P = { rise: 0, shift: 1, hipYaw: 2, hipRoll: 3, lean: 4, chestYaw: 5, chestRoll: 6, nod: 7, look: 8, tilt: 9 };
// arm: flex, spread, twist, elbow, wrist   leg: thigh, spread, knee, foot, turn
const HIP = JOINT.thighL[1];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
export const ease = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Distance covered by one full cycle of two steps, so feet do not slide. */
export const strideLength = (speed) => (speed < 3.2 ? mix(0.85, 1.55, speed / 3.2) : mix(1.55, 3, (speed - 3.2) / 3.8));

/** Bend a leg so the ankle reaches a point: ahead of the hip and above the ground. */
function reachLeg(out, i, ahead, height, footPitch, hipDrop) {
  const down = HIP + hipDrop - height;
  const r = clamp(Math.hypot(ahead, down), 0.3, THIGH + SHIN - 0.004);
  const knee = Math.PI - Math.acos(clamp((THIGH ** 2 + SHIN ** 2 - r * r) / (2 * THIGH * SHIN), -1, 1));
  const lift = Math.acos(clamp((THIGH ** 2 + r * r - SHIN ** 2) / (2 * THIGH * r), -1, 1));
  const thigh = Math.atan2(ahead, down) + lift;
  out[i] = thigh;
  out[i + 2] = -knee;
  out[i + 3] = footPitch - (thigh - knee);
}

export function idlePose(out, time) {
  out.fill(0);
  const breath = Math.sin(time * 1.7);
  const sway = Math.sin(time * 0.43);
  out[P.rise] = -0.012 + breath * 0.0015;
  out[P.shift] = sway * 0.012;
  out[P.hipRoll] = sway * 0.022;
  out[P.lean] = -0.015 + breath * 0.008;
  out[P.chestRoll] = -sway * 0.018;
  out[P.look] = Math.sin(time * 0.31) * 0.3 * ease(Math.sin(time * 0.17) * 2);
  out[P.nod] = 0.02 + breath * 0.006;
  for (const [s, k] of [[-1, 0], [1, 1]]) {
    const arm = ARM + k * 5;
    out[arm] = 0.02 + breath * 0.012 + s * 0.02;
    out[arm + 1] = 0.085 + breath * 0.006;
    out[arm + 2] = 0.12;
    out[arm + 3] = 0.2 + k * 0.06;
    out[arm + 4] = 0.05;
    const leg = LEG + k * 5;
    reachLeg(out, leg, k ? 0.05 : -0.035, ANKLE, 0, out[P.rise]);
    out[leg + 1] = 0.045 - s * sway * 0.02;
    out[leg + 4] = 0.12 + k * 0.08;
  }
}

/** Walking and running are one gait whose shape changes with speed. phase: 0..1 per cycle. */
export function gaitPose(out, phase, speed) {
  out.fill(0);
  const run = ease((speed - 3) / 3.2);
  const duty = mix(0.58, 0.34, run); // share of the cycle a foot is on the ground
  const travel = strideLength(speed) * duty;
  const lift = mix(0.075, 0.3, run);
  const bob = Math.cos(phase * Math.PI * 4);
  out[P.rise] = mix(-0.028 - 0.018 * bob, -0.055 - 0.04 * Math.cos(phase * Math.PI * 4 - 0.6), run);
  for (const k of [0, 1]) {
    const p = (phase + k * 0.5) % 1;
    const leg = LEG + k * 5;
    let ahead;
    let height = ANKLE;
    let pitch;
    if (p < duty) {
      const t = p / duty;
      ahead = travel * (0.5 - t);
      pitch = mix(mix(0.32, 0.1, run), 0, ease(t * 6)) - mix(0.55, 0.75, run) * ease((t - 0.62) / 0.38);
      height += 0.075 * ease((t - 0.62) / 0.38); // rolling onto the toes
    } else {
      const t = (p - duty) / (1 - duty);
      ahead = travel * (-0.5 + ease(t) * mix(1, 1.04, run));
      const kick = Math.sin(Math.PI * t ** 0.75);
      height += 0.075 * (1 - ease(t * 3)) + lift * kick + mix(0.03, 0.05, run) * Math.sin(Math.PI * t);
      pitch = mix(-mix(0.55, 0.95, run), mix(0.32, 0.1, run), ease(t * 1.15));
    }
    reachLeg(out, leg, ahead + mix(0.02, -0.06, run), height, pitch, out[P.rise]);
    out[leg + 1] = mix(0.012, -0.012, run);
    out[leg + 4] = 0.06;
  }
  const swing = Math.sin(phase * Math.PI * 2 + 0.35 + Math.PI / 2);
  out[P.hipYaw] = swing * mix(0.07, 0.13, run);
  out[P.hipRoll] = Math.sin(phase * Math.PI * 2) * mix(0.035, 0.05, run);
  out[P.shift] = Math.sin(phase * Math.PI * 2) * mix(0.014, 0.008, run);
  out[P.lean] = -mix(0.045, 0.2, run);
  out[P.chestYaw] = -swing * mix(0.13, 0.27, run);
  out[P.chestRoll] = -out[P.hipRoll] * 0.8;
  out[P.nod] = mix(0.02, 0.14, run);
  out[P.look] = -(out[P.hipYaw] + out[P.chestYaw]) * 0.9;
  for (const k of [0, 1]) {
    const arm = ARM + k * 5;
    const back = k ? swing : -swing; // opposite to its own leg
    out[arm] = back * mix(0.4, 0.82, run) + mix(0, 0.02, run);
    out[arm + 1] = mix(0.075, 0.13, run);
    out[arm + 2] = mix(0.15, 0.45, run);
    out[arm + 3] = mix(0.28 + 0.16 * back, 1.5 + 0.25 * back, run);
    out[arm + 4] = 0.06;
  }
}

/** On a bench or a chair whose seat is `height` metres up. hands: where they lie, 0 in the lap, 1 on a table. */
export function sitPose(out, height, hands = 0, time = 0) {
  out.fill(0);
  const breath = Math.sin(time * 1.6);
  out[P.rise] = height + 0.1 - HIP;
  out[P.lean] = 0.1 - hands * 0.22 + breath * 0.008;
  out[P.nod] = 0.06 + hands * 0.05;
  out[P.look] = Math.sin(time * 0.37) * 0.35 * ease(Math.sin(time * 0.19) * 2);
  for (const [s, k] of [[-1, 0], [1, 1]]) {
    const leg = LEG + k * 5;
    reachLeg(out, leg, k ? 0.4 : 0.46, ANKLE, 0, out[P.rise]);
    out[leg + 1] = 0.1;
    const arm = ARM + k * 5;
    out[arm] = mix(0.42, 0.72, hands) + s * 0.03;
    out[arm + 1] = 0.05;
    out[arm + 2] = 0.42;
    out[arm + 3] = mix(1.0, 1.05, hands);
  }
}

/**
 * Knocked over: the knees give way, the hips drop, then the body lies. The root tips over meanwhile, see `tipOf`.
 * @param {number} at 0 upright .. 1 flat @param {number} way 1 on the back, -1 on the front
 */
export function fallPose(out, at, way) {
  out.fill(0);
  const back = way > 0;
  const give = Math.sin(Math.PI * clamp(at * 1.05, 0, 1)) ** 0.8;
  const lies = ease((at - 0.55) / 0.45);
  out[P.rise] = -(back ? 0.46 : 0.36) * give;
  out[P.lean] = (back ? -0.95 : -0.5) * give + (back ? 0.06 : 0.12) * lies;
  out[P.nod] = back ? -0.55 * give - 0.1 * lies : 0.5 * give + 0.22 * lies;
  out[P.look] = 0.5 * lies;
  out[P.chestYaw] = 0.3 * give + 0.08 * lies;
  out[P.hipRoll] = 0.12 * give;
  for (const [s, k] of [[-1, 0], [1, 1]]) {
    const leg = LEG + k * 5;
    // On the back one knee stays up; on the front the legs are nearly straight, or the knees would be in the ground.
    const high = back ? mix(ANKLE, k ? 0.34 : 0.13, lies) : ANKLE + 0.02;
    reachLeg(out, leg, (back ? 0.16 : -0.14) * give * (1 - lies) + s * 0.07 * give, high, mix(0, back && k ? 0 : -0.75, lies), out[P.rise]);
    out[leg + 1] = 0.05 + 0.12 * give + 0.1 * lies;
    out[leg + 4] = 0.1 + 0.3 * lies;
    const arm = ARM + k * 5;
    // Backwards the hands go behind to catch the fall, forwards in front.
    out[arm] = (back ? -0.75 : 1) * give + (back ? 0.1 : -0.25) * lies;
    out[arm + 1] = 0.12 + 0.45 * give + (k ? 0.85 : 0.5) * lies;
    out[arm + 2] = 0.2;
    out[arm + 3] = 0.25 + 0.5 * give + (back ? 0.35 : 0) * lies;
  }
}
/** How far the whole body has tipped over: the knees go first. */
export const tipOf = (at) => ease((at - 0.22) / 0.78);

/** rising: 1 going up, -1 coming down. */
export function airPose(out, rising) {
  out.fill(0);
  const up = (clamp(rising, -1, 1) + 1) / 2;
  out[P.lean] = -0.1;
  out[P.nod] = mix(-0.12, 0.08, up);
  for (const k of [0, 1]) {
    const leg = LEG + k * 5;
    out[leg] = k ? mix(0.35, 0.95, up) : mix(0.12, -0.2, up);
    out[leg + 2] = k ? -mix(0.5, 1.35, up) : -mix(0.25, 0.6, up);
    out[leg + 3] = mix(-0.1, -0.55, up);
    out[leg + 1] = 0.05;
    const arm = ARM + k * 5;
    out[arm] = k ? mix(0.15, -0.5, up) : mix(0.35, 0.95, up);
    out[arm + 1] = mix(0.55, 0.28, up);
    out[arm + 3] = mix(0.5, 1.05, up);
  }
}

/** At the wheel. steer: -1..1 turns the hands. */
export function drivePose(out, steer) {
  out.fill(0);
  out[P.lean] = 0.2;
  out[P.nod] = -0.16;
  out[P.look] = -steer * 0.25;
  for (const [s, k] of [[-1, 0], [1, 1]]) {
    const leg = LEG + k * 5;
    out[leg] = 1.36 - k * 0.05;
    out[leg + 1] = 0.1;
    out[leg + 2] = -0.92 + k * 0.1;
    out[leg + 3] = -0.18;
    const arm = ARM + k * 5;
    out[arm] = 0.95 + s * steer * 0.22;
    out[arm + 1] = 0.02;
    out[arm + 2] = 0.32;
    out[arm + 3] = 0.62 - s * steer * 0.15;
  }
}

/** Ducking into or out of a door. */
export function crouchPose(out) {
  out.fill(0);
  out[P.rise] = -0.2;
  out[P.lean] = -0.52;
  out[P.nod] = 0.25;
  for (const k of [0, 1]) {
    reachLeg(out, LEG + k * 5, k ? 0.2 : -0.08, ANKLE, 0, -0.2);
    out[LEG + k * 5 + 1] = 0.05;
    const arm = ARM + k * 5;
    out[arm] = 0.75;
    out[arm + 1] = 0.3;
    out[arm + 3] = 0.8;
  }
}

export function blend(out, other, amount) {
  if (amount <= 0) return;
  for (let i = 0; i < POSE_SIZE; i++) out[i] += (other[i] - out[i]) * amount;
}

/** Turn the list of angles into bone rotations. hipsAt: height of the hips of this person. */
export function applyPose(bones, pose, hipsAt = JOINT.hips[1]) {
  const hips = bones[BONES.hips];
  hips.position.set(pose[P.shift], hipsAt + (pose[P.rise] * hipsAt) / JOINT.hips[1], JOINT.hips[2]);
  hips.rotation.set(pose[P.lean] * 0.15, pose[P.hipYaw], pose[P.hipRoll]);
  bones[BONES.spine].rotation.set(pose[P.lean] * 0.4, pose[P.chestYaw] * 0.4 - pose[P.hipYaw] * 0.5, pose[P.chestRoll] * 0.5 - pose[P.hipRoll] * 0.5);
  bones[BONES.chest].rotation.set(pose[P.lean] * 0.45, pose[P.chestYaw] * 0.6 - pose[P.hipYaw] * 0.5, pose[P.chestRoll] * 0.5 - pose[P.hipRoll] * 0.5);
  bones[BONES.neck].rotation.set(pose[P.nod] * 0.4, pose[P.look] * 0.4, pose[P.tilt] * 0.5);
  bones[BONES.head].rotation.set(pose[P.nod] * 0.6, pose[P.look] * 0.6, pose[P.tilt] * 0.5);
  for (const [s, k] of [['L', 0], ['R', 1]]) {
    const side = k ? 1 : -1;
    const a = ARM + k * 5;
    bones[BONES[`upperArm${s}`]].rotation.set(pose[a], side * pose[a + 2], side * pose[a + 1]);
    bones[BONES[`foreArm${s}`]].rotation.set(pose[a + 3], 0, 0);
    bones[BONES[`hand${s}`]].rotation.set(pose[a + 4], 0, 0);
    const l = LEG + k * 5;
    // The pelvis tips and turns; the legs answer so the feet stay put.
    bones[BONES[`thigh${s}`]].rotation.set(pose[l] - pose[P.lean] * 0.15, -side * pose[l + 4] - pose[P.hipYaw], side * pose[l + 1] - pose[P.hipRoll]);
    bones[BONES[`shin${s}`]].rotation.set(pose[l + 2], 0, 0);
    bones[BONES[`foot${s}`]].rotation.set(pose[l + 3], 0, 0);
  }
}
