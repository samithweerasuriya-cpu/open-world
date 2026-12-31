import * as THREE from 'three';
import { CAMERA, PHOTO } from '../config.js';
import { COLLISION, IDENTITY_ROTATION } from '../core/physics.js';
import { damp } from '../core/transform.js';
import { CITY_NAME } from '../names.js';
import { standBack } from './camera-rig.js';

const pad = (value) => String(value).padStart(2, '0');

/** @param {Date} date of the real world */
export function pictureName(date) {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${CITY_NAME.toLowerCase().replaceAll(' ', '-')}-${day}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.png`;
}

/**
 * Photo mode: the game stands still, and the camera flies close to the player, never through walls or the ground.
 * `ctx.openPhoto` and `ctx.closePhoto` decide when; this only moves the camera and saves the picture.
 */
export function createPhotoMode(ctx) {
  const { camera, input, physics, plan, player, vehicles } = ctx;
  const bar = document.getElementById('photo');
  const ball = new physics.RAPIER.Ball(PHOTO.room);
  const middle = new THREE.Vector3();
  const speed = new THREE.Vector3();
  const wanted = new THREE.Vector3();
  const step = new THREE.Vector3();
  const look = { x: 0, y: 0 };
  let yaw = 0;
  let pitch = 0;
  let body = null; // the car the player sits in: the camera may start inside it

  /** One direction at a time, so that the camera slides along a wall. */
  const slide = (axis, amount) => {
    if (Math.abs(amount) < 1e-5) return;
    step.set(0, 0, 0)[axis] = Math.sign(amount);
    const hit = physics.world.castShape(
      camera.position, IDENTITY_ROTATION, step, ball, 0, Math.abs(amount), false, undefined, COLLISION.castCamera, player.collider, body ?? undefined,
    );
    const free = hit ? Math.max(0, hit.time_of_impact - 0.02) : Math.abs(amount);
    camera.position[axis] += Math.sign(amount) * free;
  };

  // Dragging turns the camera, so the mouse is free for the buttons. Touch and the gamepad have their own ways.
  ctx.canvas.addEventListener('pointermove', (event) => {
    if (photo.open && event.pointerType === 'mouse' && event.buttons & 1) input.look(event.movementX, event.movementY);
  });

  const HELP = {
    keys: () => `Drag to look. ${['forward', 'left', 'back', 'right'].map(input.label).join(' ')}, ${input.label('jump')} and ${input.label('lower')} to move. ${input.label('photo')} saves the picture, Esc goes back.`,
    pad: () => 'Sticks and triggers move the camera. A saves the picture, B goes back.',
    touch: () => 'Left thumb moves, right thumb looks.',
  };
  const help = document.getElementById('photo-help');
  input.onSource((source) => (help.textContent = HELP[source]()));

  const photo = {
    open: false,
    show() {
      photo.open = true;
      bar.hidden = false;
      help.textContent = HELP[input.source]();
      const { vehicleId } = player.state;
      body = vehicleId === null ? null : vehicles.bodyOf(vehicleId);
      middle.copy(ctx.focus.renderPosition);
      middle.y += 1;
      const inside = ctx.cameraRig.view === 'first';
      ctx.cameraRig.hidesPlayer = false;
      vehicles.setInteriorView(false);
      yaw = ctx.cameraRig.yaw;
      pitch = ctx.cameraRig.pitch;
      if (inside) { // from the player's own eyes: start behind instead
        const back = (body ? CAMERA.car.distance : CAMERA.foot.distance) * standBack(ctx.settings.values.fov);
        camera.position.copy(middle);
        slide('y', 0.8);
        slide('x', Math.sin(yaw) * back);
        slide('z', Math.cos(yaw) * back);
      }
      speed.set(0, 0, 0);
      input.takeLook(look);
    },
    hide() {
      photo.open = false;
      bar.hidden = true;
    },
    update(dt) {
      input.takeLook(look);
      const { sensitivity, invertY } = ctx.settings.values;
      yaw -= look.x * CAMERA.mouseSensitivity * sensitivity;
      pitch = Math.min(1.5, Math.max(-1.5, pitch - look.y * CAMERA.mouseSensitivity * sensitivity * (invertY ? -1 : 1)));
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      wanted.set(input.axis('left', 'right'), 0, input.axis('forward', 'back'));
      if (wanted.lengthSq() > 1) wanted.normalize();
      wanted.applyQuaternion(camera.quaternion);
      wanted.y += input.axis('lower', 'jump');
      speed.lerp(wanted.multiplyScalar(PHOTO.speed), damp(9, dt));
      wanted.copy(camera.position).addScaledVector(speed, dt).sub(middle).clampLength(0, PHOTO.reach).add(middle);
      const ground = (ctx.garage?.inside ? ctx.garage.floor : Math.max(0, plan.terrain.height(wanted.x, wanted.z))) + PHOTO.room;
      wanted.y = Math.max(wanted.y, ground);
      wanted.sub(camera.position);
      slide('x', wanted.x);
      slide('z', wanted.z);
      slide('y', wanted.y);
      const { fov } = ctx.settings.values;
      if (Math.abs(camera.fov - fov) > 0.02) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      ctx.world.fadePoles(dt, camera.position, null);
    },
    /** Without the bar: that is not part of the canvas. */
    save() {
      const task = ctx.finds.photographed();
      const lost = task ? ctx.finds.found.warning() : '';
      ctx.draw(); // read in the same moment, or the browser has already cleared it
      ctx.canvas.toBlob((blob) => {
        if (!blob) return ctx.hud.toast('The picture could not be saved.');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = pictureName(new Date());
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        return ctx.hud.toast(task ? `Picture saved. A photo task is done: ${task}${lost && `. ${lost}`}` : 'Picture saved to your downloads', lost ? 6 : task ? 4 : undefined);
      }, 'image/png');
    },
  };
  return photo;
}
