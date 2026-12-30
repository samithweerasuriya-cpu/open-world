import * as THREE from 'three';
import { BODY } from '../../config.js';
import { damp } from '../../core/transform.js';
import { buildCharacterGeometry } from './body.js';
import { createCharacterMaterial } from './material.js';
import { airPose, applyPose, blend, crouchPose, drivePose, ease, fallPose, gaitPose, idlePose, POSE_SIZE, sitPose, strideLength } from './pose.js';
import { holdLimbs } from './limbs.js';
import { applyFrame, createFrame } from './motion.js';
import { reach, turnTo } from './reach.js';
import { BONES, createSkeleton, JOINT } from './rig.js';

const FAR_LOD = 14; // metres to the simpler mesh
const SHADOW_REACH = 22; // beyond this only the baked look remains
const HALF_RATE = 20; // beyond this the pose changes every second frame, then every third
const THIRD_RATE = 40;
const FEET = [['thighL', 'shinL', 'footL'], ['thighR', 'shinR', 'footR']].map((leg) => leg.map((name) => BONES[name]));
const ahead = new THREE.Vector3();
const spot = new THREE.Vector3();
const bottom = [new THREE.Vector3(), new THREE.Vector3()];
const targets = [new THREE.Vector3(), new THREE.Vector3()];
const flat = [new THREE.Quaternion(), new THREE.Quaternion()];
const angles = new THREE.Euler(0, 0, 0, 'YXZ');
const extra = new THREE.Quaternion();
const add = (bone, x, y, z) => bone.quaternion.multiply(extra.setFromEuler(angles.set(x, y, z)));
let created = 0;
const geometries = new Map();

/** Geometry depends only on shape, so a crowd shares a handful of meshes. */
function geometryFor(options) {
  const key = JSON.stringify(options);
  if (!geometries.has(key)) geometries.set(key, buildCharacterGeometry(options));
  return geometries.get(key);
}

export const DEFAULT_LOOK = {
  hair: 'short', build: 'broad', sleeves: 'long',
  colors: { skin: 0xb48a6e, hair: 0x2c211b, top: 0x454a4c, shirt: 0xa39d90, trousers: 0x384150, shoes: 0x3a342f, sole: 0xaaa598, hat: 0x5a3a34 },
};

/**
 * One animated person: a single skinned mesh in one draw call. The player uses it now;
 * pedestrians in v0.3 pass other looks. Feet at the root's origin, facing -z.
 * @param {typeof DEFAULT_LOOK} look
 */
export function createCharacter(look = DEFAULT_LOOK) {
  const { hair, build, sleeves, colors } = { ...DEFAULT_LOOK, ...look };
  const near = geometryFor({ detail: 1, hair, build, sleeves });
  const far = geometryFor({ detail: 0, hair, build, sleeves });
  const root = new THREE.Group();
  const figure = { geometries: [near, far, far], material: createCharacterMaterial({ ...DEFAULT_LOOK.colors, ...colors }), joints: undefined, hips: JOINT.hips[1], motion: null };
  const mesh = new THREE.SkinnedMesh(near, figure.material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Fixed bounds: computing them from the skin every frame would be wasted work.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
  root.add(mesh);
  let body = figure;
  let skeleton = null;
  const put = (next) => {
    if (skeleton) {
      skeleton.bones[0].removeFromParent();
      skeleton.dispose();
    }
    body = next;
    skeleton = createSkeleton(next.joints);
    mesh.geometry = next.geometries[0];
    mesh.material = next.material;
    mesh.add(skeleton.bones[0]);
    mesh.bind(skeleton, new THREE.Matrix4());
  };
  put(figure);

  const pose = new Float32Array(POSE_SIZE);
  const other = new Float32Array(POSE_SIZE);
  const frame = createFrame();
  const second = createFrame();
  let tick = created++; // staggered, so skipped frames spread over a crowd
  let time = (tick * 1.7) % 9;
  let owed = 0;
  let phase = 0;
  let pace = 0;
  let air = 0;
  let landing = 0;
  let wasAirborne = false;
  let lean = 0;
  let bank = 0;
  let gaze = 0;
  let tiredness = 0;
  let fidget = null; // a small movement of somebody who waits
  let fidgetAt = 0;
  let nextFidget = time + BODY.fidget[0];
  const lifted = [0, 0];
  // Each foot: what holds it back, and where its heel and ball were by the clip alone a frame ago.
  const held = [0, 1].map(() => ({ x: 0, z: 0, ends: [new THREE.Vector3(), new THREE.Vector3()], known: false }));
  let sunk = 0;

  const waitingFrame = (dt) => {
    const { clips, sample, mix } = body.motion;
    const idle = clips[`${body.sex}.idle`];
    sample(frame, idle, time / idle.seconds);
    if (tiredness > 0.01) {
      const breathe = clips[`${body.sex}.breathe`];
      mix(frame, sample(second, breathe, (time * 1.5) / breathe.seconds), tiredness);
    }
    if (!fidget && time > nextFidget) {
      fidget = clips[`${body.sex}.${(tick + Math.floor(time)) % 2 ? 'look' : 'shift'}`];
      fidgetAt = 0;
    }
    if (!fidget) return;
    fidgetAt += dt;
    const left = fidget.seconds - fidgetAt;
    mix(frame, sample(second, fidget, fidgetAt / fidget.seconds), ease(Math.min(fidgetAt, left) / 0.5));
    if (left > 0) return;
    fidget = null;
    nextFidget = time + BODY.fidget[0] + ((tick * 7.3 + time * 3.1) % (BODY.fidget[1] - BODY.fidget[0]));
  };

  /** The hips go over one leg and drop on the other side; the feet stay where they are. */
  const shiftWeight = (side, shift, tilt, twist) => {
    const { bones } = skeleton;
    root.updateMatrixWorld(true);
    ahead.set(0, 0, -1).transformDirection(root.matrixWorld);
    for (const k of [0, 1]) {
      targets[k].setFromMatrixPosition(bones[FEET[k][2]].matrixWorld);
      bones[FEET[k][2]].getWorldQuaternion(flat[k]);
    }
    bones[0].position.x += side * shift;
    bones[0].position.y -= Math.abs(side) * 0.012;
    add(bones[0], 0, side * twist, side * tilt);
    add(bones[BONES.spine], 0, -side * twist * 0.5, -side * tilt * 1.3);
    bones[0].updateMatrixWorld(true);
    for (const k of [0, 1]) {
      const [thigh, shin, foot] = FEET[k];
      reach(bones[thigh], bones[shin], bones[foot], targets[k], ahead);
      turnTo(bones[foot], flat[k]);
    }
  };

  /** Feet stand on what is under them: a kerb, a step, a slope. */
  const plant = (dt, groundAt, weight) => {
    const { bones } = skeleton;
    const { hold } = BODY;
    root.updateMatrixWorld(true);
    ahead.set(0, 0, -1).transformDirection(root.matrixWorld);
    const ankle = body.joints[BONES.footL][1] * root.scale.y;
    for (const k of [0, 1]) {
      const foot = bones[FEET[k][2]];
      spot.setFromMatrixPosition(foot.matrixWorld);
      const ground = weight > 0 && groundAt ? groundAt(spot.x, root.position.y, spot.z) : null;
      const by = ground === null ? 0 : Math.max(-BODY.step, Math.min(BODY.step, ground - root.position.y));
      lifted[k] += (by * weight - lifted[k]) * damp(18, dt);

      // The lower end of the foot carries: whatever that end would slide is taken back.
      const own = held[k];
      let end = 0;
      let low = Infinity;
      for (const i of [0, 1]) {
        bottom[i].set(0, -ankle / root.scale.y, i ? -hold.ball : hold.heel).applyMatrix4(foot.matrixWorld);
        if (bottom[i].y < low) [low, end] = [bottom[i].y, i];
      }
      const [slidX, slidZ] = [own.ends[end].x - bottom[end].x, own.ends[end].z - bottom[end].z];
      if (own.known && weight > 0.9 && pace > 0.15 && low < root.position.y + hold.near && Math.hypot(slidX, slidZ) < (hold.swing * pace + 0.2) * dt) {
        own.x += slidX;
        own.z += slidZ;
        const far = Math.hypot(own.x, own.z);
        if (far > hold.most) {
          own.x *= hold.most / far;
          own.z *= hold.most / far;
        }
      } else {
        const keep = 1 - damp(hold.letGo, dt);
        own.x *= keep;
        own.z *= keep;
      }
      own.known = true;
      for (const i of [0, 1]) own.ends[i].copy(bottom[i]);
    }
    sunk += (Math.min(0, lifted[0], lifted[1]) - sunk) * damp(18, dt);
    const drag = held.reduce((most, own) => Math.max(most, Math.abs(own.x) + Math.abs(own.z)), 0);
    if (Math.abs(lifted[0]) + Math.abs(lifted[1]) + drag < 0.004) return;
    for (const k of [0, 1]) {
      targets[k].setFromMatrixPosition(bones[FEET[k][2]].matrixWorld);
      targets[k].x += held[k].x;
      targets[k].z += held[k].z;
      targets[k].y += lifted[k];
    }
    for (const k of [0, 1]) bones[FEET[k][2]].getWorldQuaternion(flat[k]);
    bones[0].position.y += sunk;
    bones[0].updateMatrixWorld(true);
    for (const k of [0, 1]) {
      const [thigh, shin, foot] = FEET[k];
      reach(bones[thigh], bones[shin], bones[foot], targets[k], ahead);
      turnTo(bones[foot], flat[k]);
    }
  };

  return {
    root,
    mesh,
    get skeleton() {
      return skeleton;
    },
    /** Who this is: joints, height of the hips, clips. */
    get body() {
      return body;
    },
    get phase() {
      return phase;
    },
    /** Metres of a full stride at a speed. */
    strideAt: (speed) => (body.motion ? body.motion.stride(body.sex, speed, body.leg) : strideLength(speed)),
    /** Take the body of a person from people.js, or with null the one made in code. */
    wear(person) {
      put(person ?? figure);
    },
    /**
     * @param {number} dt seconds
     * @param {{ speed: number, grounded: boolean, rise: number, seated: number, crouch: number, steer: number, turn?: number, limbs?: object, tired?: number, bend?: number,
     *   groundAt?: (x: number, y: number, z: number) => number | null }} state
     *   seated and crouch are blend weights 0..1; rise is vertical speed; turn is how far the body still has to turn, tired is 0..1, bend how far the back is bent to reach something low,
     *   groundAt gives the height under a foot, limbs holds hands and feet somewhere, see limbs.js
     *   falls is 0 upright to 1 on the ground, fallsTo 1 on the back or -1 on the front
     *   seat is the height of a bench or chair, 0 in a car; atTable 1 puts the hands on a table
     * @param {number} distance metres to the camera
     */
    update(dt, { speed = 0, grounded = true, rise = 0, seated = 0, crouch = 0, steer = 0, turn = 0, tired = 0, bend = 0, groundAt = null, limbs = null, seat = 0, atTable = 0, falls = 0, fallsTo = 1 }, distance = 0) {
      mesh.geometry = body.geometries[distance > BODY.meshes[1] ? 2 : distance > (body.motion ? BODY.meshes[0] : FAR_LOD) ? 1 : 0];
      mesh.castShadow = distance < SHADOW_REACH;
      owed += dt;
      const every = distance > THIRD_RATE ? 3 : distance > HALF_RATE ? 2 : 1;
      if (tick++ % every) return;
      dt = owed;
      owed = 0;
      time += dt;
      const before = pace;
      pace += (speed - pace) * damp(12, dt);
      phase = (phase + (pace * dt) / this.strideAt(pace)) % 1;
      air += ((grounded ? 0 : 1) - air) * damp(grounded ? 16 : 11, dt);
      if (grounded && wasAirborne) landing = 1;
      wasAirborne = !grounded;
      landing *= 1 - damp(8, dt);
      tiredness += (tired - tiredness) * damp(1.5, dt);
      const moving = ease(pace / 0.9);
      const bent = Math.max(ease(crouch), landing * 0.5);
      const recorded = body.motion ? (1 - Math.min(1, air)) * (1 - bent) * (1 - ease(seated)) * (1 - ease(falls * 7)) : 0;

      if (recorded < 0.999) {
        idlePose(pose, time);
        if (moving > 0.001) {
          gaitPose(other, phase, pace);
          blend(pose, other, moving);
        }
        if (air > 0.004) {
          airPose(other, rise / 4);
          blend(pose, other, air);
        }
        if (landing > 0.02 || crouch > 0) {
          crouchPose(other);
          blend(pose, other, bent);
        }
        if (falls > 0) {
          fallPose(other, falls, fallsTo);
          blend(pose, other, ease(falls * 7));
        }
        if (seated > 0) {
          if (seat) sitPose(other, seat, atTable, time);
          else drivePose(other, steer);
          blend(pose, other, ease(seated));
        }
        applyPose(skeleton.bones, pose, body.hips);
      }
      if (recorded > 0.001) {
        if (moving < 0.999) waitingFrame(dt);
        else {
          fidget = null;
          nextFidget = time + BODY.fidget[0];
        }
        if (moving > 0.001) {
          const { motion, sex } = body;
          if (moving > 0.999) motion.gait(frame, sex, pace, phase);
          else motion.mix(frame, motion.gait(second, sex, pace, phase), moving);
        }
        applyFrame(skeleton.bones, frame, recorded, body.leg, body.hips);
        // Speeding up, turning and looking, on top of the clip.
        lean += (Math.max(-6, Math.min(6, (pace - before) / Math.max(dt, 1e-4))) * -BODY.push - lean) * damp(6, dt);
        bank += (Math.max(-1, Math.min(1, turn)) * BODY.bank * Math.min(1, pace / 6) - bank) * damp(7, dt);
        gaze += (Math.max(-BODY.look, Math.min(BODY.look, turn)) - gaze) * damp(12, dt);
        add(skeleton.bones[BONES.spine], lean * recorded, 0, bank * recorded);
        add(skeleton.bones[BONES.chest], tiredness * Math.sin(time * 5.2) * 0.025 * recorded, gaze * 0.25 * recorded, 0);
        add(skeleton.bones[BONES.neck], 0, gaze * 0.3 * recorded, 0);
        add(skeleton.bones[BONES.head], 0, gaze * 0.45 * recorded, -bank * 0.7 * recorded);
        if (moving < 0.999) {
          // Waiting at ease: arms near the body, a soft elbow, the weight on one leg and now and then on the other.
          const calm = (1 - moving) * recorded * (1 - tiredness);
          const { arm, elbow, shift, tilt, turn: twist } = BODY.ease;
          const side = Math.max(-1, Math.min(1, Math.sin(time * 0.21 + 1) * 3)) * calm;
          const { bones } = skeleton;
          add(bones[BONES.upperArmL], 0.03 * calm, 0, arm * calm);
          add(bones[BONES.upperArmR], -0.02 * calm, 0, -arm * calm);
          add(bones[BONES.foreArmL], elbow * calm, 0, 0);
          add(bones[BONES.foreArmR], elbow * 0.7 * calm, 0, 0);
          if (distance < BODY.plant) shiftWeight(side, shift, tilt, twist);
        }
        if (distance < BODY.plant) plant(dt, groundAt, recorded);
        else held[0].known = held[1].known = false;
      }
      if (bend > 0) {
        const { bones } = skeleton;
        bones[0].position.y -= BODY.bend.sink * bend;
        add(bones[BONES.spine], -BODY.bend.back * 0.6 * bend, 0, 0);
        add(bones[BONES.chest], -BODY.bend.back * 0.4 * bend, 0, 0);
        add(bones[BONES.neck], BODY.bend.back * 0.5 * bend, 0, 0);
      }
      if (limbs) holdLimbs(root, skeleton.bones, limbs);
    },
    dispose() {
      root.removeFromParent();
      figure.material.dispose();
      skeleton.dispose();
    },
  };
}
