import * as THREE from 'three';
import { damp } from '../../core/transform.js';
import { buildCharacterGeometry } from './body.js';
import { createCharacterMaterial } from './material.js';
import { airPose, applyPose, blend, crouchPose, drivePose, ease, gaitPose, idlePose, POSE_SIZE, strideLength } from './pose.js';
import { createSkeleton } from './rig.js';

const FAR_LOD = 14; // metres to the simpler mesh
const SHADOW_REACH = 22; // beyond this only the baked look remains
const HALF_RATE = 20; // beyond this the pose changes every second frame, then every third
const THIRD_RATE = 40;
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
 * pedestrians in v0.2 pass other looks. Feet at the root's origin, facing -z.
 * @param {typeof DEFAULT_LOOK} look
 */
export function createCharacter(look = DEFAULT_LOOK) {
  const { hair, build, sleeves, colors } = { ...DEFAULT_LOOK, ...look };
  const near = geometryFor({ detail: 1, hair, build, sleeves });
  const far = geometryFor({ detail: 0, hair, build, sleeves });
  const root = new THREE.Group();
  const skeleton = createSkeleton();
  const mesh = new THREE.SkinnedMesh(near, createCharacterMaterial({ ...DEFAULT_LOOK.colors, ...colors }));
  mesh.add(skeleton.bones[0]);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Fixed bounds: computing them from the skin every frame would be wasted work.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
  root.add(mesh);

  const pose = new Float32Array(POSE_SIZE);
  const other = new Float32Array(POSE_SIZE);
  let tick = created++; // staggered, so skipped frames spread over a crowd
  let time = (tick * 1.7) % 9;
  let owed = 0;
  let phase = 0;
  let pace = 0;
  let air = 0;
  let landing = 0;
  let wasAirborne = false;

  return {
    root,
    mesh,
    get phase() {
      return phase;
    },
    /**
     * @param {number} dt seconds
     * @param {{ speed: number, grounded: boolean, rise: number, seated: number, crouch: number, steer: number }} state
     *   seated and crouch are blend weights 0..1; rise is vertical speed
     * @param {number} distance metres to the camera
     */
    update(dt, { speed = 0, grounded = true, rise = 0, seated = 0, crouch = 0, steer = 0 }, distance = 0) {
      mesh.geometry = distance > FAR_LOD ? far : near;
      mesh.castShadow = distance < SHADOW_REACH;
      owed += dt;
      const every = distance > THIRD_RATE ? 3 : distance > HALF_RATE ? 2 : 1;
      if (tick++ % every) return;
      dt = owed;
      owed = 0;
      time += dt;
      pace += (speed - pace) * damp(12, dt);
      phase = (phase + (pace * dt) / strideLength(pace)) % 1;
      air += ((grounded ? 0 : 1) - air) * damp(grounded ? 16 : 11, dt);
      if (grounded && wasAirborne) landing = 1;
      wasAirborne = !grounded;
      landing *= 1 - damp(8, dt);

      idlePose(pose, time);
      const moving = ease(pace / 0.9);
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
        blend(pose, other, Math.max(ease(crouch), landing * 0.5));
      }
      if (seated > 0) {
        drivePose(other, steer);
        blend(pose, other, ease(seated));
      }
      applyPose(skeleton.bones, pose);
    },
    dispose() {
      root.removeFromParent();
      mesh.material.dispose();
      skeleton.dispose();
    },
  };
}
