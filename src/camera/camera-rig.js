import * as THREE from 'three';
import { CAMERA, PLAYER, TOWING } from '../config.js';
import { COLLISION, IDENTITY_ROTATION } from '../core/physics.js';
import { damp } from '../core/transform.js';
import { BODIES } from '../vehicles/car-models.js';
import { HANDLING } from '../vehicles/handling.js';

const SLIDE = 0.55; // seconds
const BOAT = 'boat';
/** How much further back the camera stands for a view of `fov` degrees. */
export const standBack = (fov) => Math.tan((CAMERA.sized * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360);
const ease = (t) => (t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * First- and third-person cameras. Runs after interpolation, so it follows the smoothed
 * poses. The third-person camera sweeps a ball from its target and stops at the first hit.
 */
export function createCameraRig(ctx) {
  const { camera, input, physics, entities, player, vehicles } = ctx;
  const probe = new physics.RAPIER.Ball(CAMERA.probeRadius);
  const views = { foot: 'third', car: 'third' };
  const look = { x: 0, y: 0 };
  const target = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const lookRotation = new THREE.Quaternion();
  let distance = CAMERA.foot.distance * standBack(ctx.settings.values.fov);
  let towed = 0; // metres further back while a car is on the hook
  const notTowed = (collider) => collider.parent() !== vehicles.bodyOf(ctx.towing?.state.vehicleId);
  let mouseIdle = 10;
  let lastVehicle = null;
  let sinceSwitch = 10;
  let leftBody = null; // the car just left, ignored while the view slides off it
  const from = new THREE.Vector3();
  let lookYaw = 0; // first person in a car: relative to the car
  let lookPitch = 0;
  let height = 0; // of the target behind a car, which follows slowly with less motion
  let clearing = false; // third person: keep the line from camera to target free of poles

  const onFoot = () => player.state.vehicleId === null && !player.state.aboard;

  const rig = {
    yaw: ctx.plan.spawn.player.yaw,
    pitch: -0.12,
    hidesPlayer: false,
    get view() {
      return views[onFoot() ? 'foot' : 'car'];
    },
    /** Look straight ahead of something that was just put down facing `yaw`. */
    face(yaw) {
      rig.yaw = yaw;
      rig.pitch = CAMERA.car.pitch;
      lookYaw = 0;
      lookPitch = 0;
      mouseIdle = 10;
    },
    toggle() {
      const mode = onFoot() ? 'foot' : 'car';
      views[mode] = views[mode] === 'third' ? 'first' : 'third';
      lookYaw = 0;
      lookPitch = 0;
      distance = 0.5;
    },

    update(dt) {
      input.takeLook(look);
      clearing = false;
      const { sensitivity, invertY } = ctx.settings.values;
      const calm = Boolean(ctx.comfort?.calm);
      const dx = look.x * CAMERA.mouseSensitivity * sensitivity;
      const dy = look.y * CAMERA.mouseSensitivity * sensitivity * (invertY ? -1 : 1);
      mouseIdle = look.x || look.y ? 0 : mouseIdle + dt;
      const vehicleId = player.state.aboard ? BOAT : player.state.vehicleId;
      sinceSwitch += dt;
      if (vehicleId !== lastVehicle) {
        leftBody = vehicleId !== null ? null : lastVehicle === BOAT ? ctx.boats.body : vehicles.bodyOf(lastVehicle);
        lastVehicle = vehicleId;
        sinceSwitch = 0;
        from.copy(target);
        lookYaw = 0;
        lookPitch = 0;
        mouseIdle = 10;
      }
      const first = rig.view === 'first';
      const picked = ctx.settings.values.fov;
      let fov = first ? Math.max(picked, CAMERA.first) : picked;
      const back = standBack(picked);

      if (vehicleId === null) {
        rig.yaw = wrap(rig.yaw - dx);
        rig.pitch = THREE.MathUtils.clamp(rig.pitch - dy, -1.45, first ? 1.45 : 0.9);
        const p = player.transform.render.position;
        if (first) {
          camera.position.set(p.x, p.y + PLAYER.eyeHeight, p.z);
          camera.rotation.set(rig.pitch, rig.yaw, 0, 'YXZ');
          rig.hidesPlayer = true;
        } else {
          target.set(p.x, p.y + CAMERA.foot.height, p.z);
          follow(dt, CAMERA.foot.distance * back, CAMERA.foot.shoulder, null);
          rig.hidesPlayer = distance < CAMERA.hidePlayerBelow * back;
        }
        vehicles.setInteriorView(false);
      } else if (vehicleId === BOAT) onBoat(dt, first, dx, dy, back, calm);
      else {
        const { render } = entities.get(vehicleId, 'transform');
        const vehicle = entities.get(vehicleId, 'vehicle');
        heading.set(0, 0, -1).applyQuaternion(render.rotation);
        const carYaw = Math.atan2(-heading.x, -heading.z);
        // With less motion the view neither widens nor draws back with speed.
        const pace = calm ? 0 : Math.min(1, Math.abs(vehicle.speed) / (HANDLING[vehicle.type].topSpeed / 3.6));
        fov += pace * CAMERA.fast;
        if (first) {
          if (mouseIdle > CAMERA.car.recentreDelay && Math.abs(vehicle.speed) > 3) {
            lookYaw *= 1 - damp(4, dt);
            lookPitch *= 1 - damp(4, dt);
          }
          lookYaw = THREE.MathUtils.clamp(lookYaw - dx, -2.3, 2.3);
          lookPitch = THREE.MathUtils.clamp(lookPitch - dy, -0.9, 0.7);
          const [ex, ey, ez] = vehicles.eye(vehicleId);
          camera.position.set(ex, ey, ez).applyQuaternion(render.rotation).add(render.position);
          if (calm) camera.quaternion.setFromEuler(euler.set(0, carYaw, 0)); // the horizon stays level
          else if (BODIES[vehicle.type].bike) camera.quaternion.setFromEuler(euler.set(0, carYaw, 0)).slerp(render.rotation, CAMERA.bike.lean);
          else camera.quaternion.copy(render.rotation);
          camera.quaternion.multiply(lookRotation.setFromEuler(euler.set(lookPitch - (BODIES[vehicle.type].bike ? CAMERA.bike.down : 0), lookYaw, 0)));
          rig.yaw = wrap(carYaw + lookYaw);
          rig.pitch = CAMERA.car.pitch;
        } else {
          rig.yaw = wrap(rig.yaw - dx);
          rig.pitch = THREE.MathUtils.clamp(rig.pitch - dy, -1.3, 0.35);
          if (mouseIdle > CAMERA.car.recentreDelay && (vehicle.speed > 1.5 || sinceSwitch < 1.5)) {
            rig.yaw = wrap(rig.yaw + wrap(carYaw - rig.yaw) * damp(4.5, dt));
            rig.pitch += (CAMERA.car.pitch - rig.pitch) * damp(3, dt);
          }
          target.copy(render.position);
          target.y += CAMERA.car.height;
          if (calm && Math.abs(target.y - height) < 1.5 && sinceSwitch > SLIDE) target.y = height += (target.y - height) * damp(5, dt);
          else height = target.y;
          towed += ((ctx.towing?.state.vehicleId == null ? 0 : TOWING.camera) - towed) * damp(2, dt);
          follow(dt, (CAMERA.car.distance * (BODIES[vehicle.type].bike ? CAMERA.bike.near : 1) + pace * 1.2 + towed) * back, 0, vehicles.bodyOf(vehicleId));
        }
        rig.hidesPlayer = first;
        vehicles.setInteriorView(first);
      }
      if (Math.abs(camera.fov - fov) > 0.02) {
        camera.fov += (fov - camera.fov) * damp(5, dt);
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      ctx.world.fadePoles(dt, camera.position, clearing ? target : null);
    },
  };

  /** As behind a car, but the horizon stays level: the sea moves enough. */
  function onBoat(dt, first, dx, dy, back, calm) {
    const { transform: { render }, eye, speed, body } = ctx.boats;
    heading.set(0, 0, -1).applyQuaternion(render.rotation);
    const yaw = Math.atan2(-heading.x, -heading.z);
    if (first) {
      if (mouseIdle > CAMERA.car.recentreDelay && Math.abs(speed) > 2) {
        lookYaw *= 1 - damp(4, dt);
        lookPitch *= 1 - damp(4, dt);
      }
      lookYaw = THREE.MathUtils.clamp(lookYaw - dx, -2.6, 2.6);
      lookPitch = THREE.MathUtils.clamp(lookPitch - dy, -0.9, 0.7);
      camera.position.set(...eye).applyQuaternion(render.rotation).add(render.position);
      camera.quaternion.setFromEuler(euler.set(0, yaw, 0));
      if (!calm) camera.quaternion.slerp(render.rotation, 0.5);
      camera.quaternion.multiply(lookRotation.setFromEuler(euler.set(lookPitch, lookYaw, 0)));
      rig.yaw = wrap(yaw + lookYaw);
      rig.pitch = CAMERA.car.pitch;
    } else {
      rig.yaw = wrap(rig.yaw - dx);
      rig.pitch = THREE.MathUtils.clamp(rig.pitch - dy, -1.3, 0.2);
      if (mouseIdle > CAMERA.car.recentreDelay && (speed > 1.5 || sinceSwitch < 1.5)) {
        rig.yaw = wrap(rig.yaw + wrap(yaw - rig.yaw) * damp(3, dt));
        rig.pitch += (CAMERA.car.pitch - rig.pitch) * damp(3, dt);
      }
      target.copy(render.position);
      target.y += CAMERA.car.height;
      if (Math.abs(target.y - height) < 2) target.y = height += (target.y - height) * damp(calm ? 1.5 : 4, dt);
      else height = target.y;
      follow(dt, (CAMERA.car.distance + 1.4 + (calm ? 0 : Math.min(1, Math.abs(speed) / 18) * 1.4)) * back, 0, body);
    }
    rig.hidesPlayer = first;
    vehicles.setInteriorView(false);
  }

  function follow(dt, wanted, shoulder, body) {
    // Slide between walker and car instead of cutting; a teleport still cuts.
    const slide = ctx.comfort?.calm ? 0 : 1 - ease(sinceSwitch / SLIDE);
    if (slide > 0 && from.distanceToSquared(target) < 64) target.lerp(from, slide);
    const ignoreBody = body ?? (sinceSwitch < SLIDE ? leftBody : null);
    camera.rotation.set(rig.pitch, rig.yaw, 0, 'YXZ');
    offset.set(shoulder, 0, wanted).applyQuaternion(camera.quaternion);
    const length = offset.length();
    offset.divideScalar(length);
    const hit = physics.world.castShape(
      target, IDENTITY_ROTATION, offset, probe, 0, length, true, undefined, COLLISION.castCamera,
      player.collider, ignoreBody ?? undefined, ctx.towing?.state.vehicleId == null ? undefined : notTowed,
    );
    const free = hit ? Math.max(0, hit.time_of_impact - 0.02) : length;
    // Pull in at once, ease back out.
    distance = free < distance ? free : distance + (free - distance) * damp(6, dt);
    camera.position.copy(target).addScaledVector(offset, distance);
    clearing = true;
  }
  return rig;
}
