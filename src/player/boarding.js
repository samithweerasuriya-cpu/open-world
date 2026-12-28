import * as THREE from 'three';
import { BODIES } from '../vehicles/car-models.js';
import { ease } from './character/pose.js';
import { JOINT } from './character/rig.js';

const ENTER = { length: 1.2, walk: 0.36, doorOpen: [0.14, 0.42], sit: [0.36, 0.92], doorClose: [0.88, 1.15] };
const EXIT = { length: 1, doorOpen: [0, 0.24], stand: [0.14, 0.62], leave: [0.5, 0.95], doorClose: [0.62, 0.95] };
const EYE_ABOVE_HIPS = 0.735;
const UP = new THREE.Vector3(0, 1, 0);

export const BOARDING_HOLD = 0.9; // seconds before the throttle answers

const span = ([a, b], t) => ease((t - a) / (b - a));

/**
 * Getting in and out, as pictures only: driving and walking switch at once, and the
 * character catches up. Works in the car's own frame, so a rolling car is fine too.
 */
export function createBoarding() {
  const start = new THREE.Vector3();
  const seat = new THREE.Vector3();
  const beside = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  const carYaw = new THREE.Quaternion();
  const inverse = new THREE.Quaternion();
  const ahead = new THREE.Vector3();
  let kind = null;
  let time = 0;
  let side = -1;
  let startYaw = 0;
  let slot = null;

  const measure = (type) => {
    const { eye, width, hull, clearance } = BODIES[type];
    seat.set(eye[0], eye[1] - EYE_ABOVE_HIPS - JOINT.hips[1], eye[2] + 0.02);
    beside.set(side * (width / 2 + 0.42), -hull / 2 - clearance, eye[2] - 0.05);
  };
  // opened, shut: how often the door has begun to open and has fallen shut, for whoever wants to hear it.
  const view = { seated: 0, crouch: 0, speed: 0, door: 0, opened: 0, shut: 0 };
  const moveDoor = (visuals, open) => {
    if (open > 0 && view.door === 0) view.opened += 1;
    if (open === 0 && view.door > 0) view.shut += 1;
    view.door = open;
    visuals.setDoor(slot, side, open);
  };
  const begin = (next, vehicle, pose, position, yaw) => {
    kind = next;
    time = 0;
    slot = vehicle.slot;
    startYaw = yaw;
    view.seated = next === 'enter' ? 0 : 1;
    start.copy(position).sub(pose.position).applyQuaternion(inverse.copy(pose.rotation).invert());
    side = next === 'exit' && Math.abs(start.x) < 0.5 ? -1 : start.x < 0 ? -1 : 1;
  };

  return {
    view,
    get active() {
      return kind !== null;
    },
    /** @param {THREE.Vector3} feet where the character stands, or will stand */
    enter: (vehicle, pose, feet, yaw) => begin('enter', vehicle, pose, feet, yaw),
    exit: (vehicle, pose, feet, yaw) => begin('exit', vehicle, pose, feet, yaw),
    cancel(visuals) {
      if (kind) visuals.setDoor(slot, side, 0);
      kind = null;
      view.door = 0; // broken off: no door falls shut
    },
    /** Sit still in the car. */
    sit(root, type, pose) {
      measure(type);
      root.position.copy(seat).applyQuaternion(pose.rotation).add(pose.position);
      root.quaternion.copy(pose.rotation);
      view.seated = 1;
      view.crouch = 0;
      view.speed = 0;
    },
    /** Advance and place the character. pose is the car's; feet and yaw are the walker's. */
    update(dt, root, type, pose, visuals, feet, yaw) {
      time += dt;
      measure(type);
      ahead.set(0, 0, -1).applyQuaternion(pose.rotation);
      carYaw.setFromAxisAngle(UP, Math.atan2(-ahead.x, -ahead.z));
      const p = root.position;
      if (kind === 'enter') {
        const walk = ease(time / ENTER.walk);
        const sit = span(ENTER.sit, time);
        p.lerpVectors(start, beside, walk).lerp(seat, sit);
        view.speed = 2.4 * (1 - walk) * Math.min(1, start.distanceTo(beside));
        view.seated = span([ENTER.sit[0] + 0.12, ENTER.sit[1]], time);
        view.crouch = Math.sin(Math.PI * sit) * 0.9;
        moveDoor(visuals, span(ENTER.doorOpen, time) * (1 - span(ENTER.doorClose, time)));
        p.applyQuaternion(pose.rotation).add(pose.position);
        facing.setFromAxisAngle(UP, startYaw).slerp(carYaw, walk);
        root.quaternion.copy(facing).slerp(pose.rotation, sit);
        if (time >= ENTER.length) this.cancel(visuals);
        return;
      }
      const stand = span(EXIT.stand, time);
      const leave = span(EXIT.leave, time);
      p.lerpVectors(seat, beside, stand).applyQuaternion(pose.rotation).add(pose.position).lerp(feet, leave);
      view.speed = 1.6 * Math.sin(Math.PI * leave);
      view.seated = 1 - span([EXIT.stand[0], EXIT.stand[1] - 0.14], time);
      view.crouch = Math.sin(Math.PI * stand) * 0.9;
      moveDoor(visuals, span(EXIT.doorOpen, time) * (1 - span(EXIT.doorClose, time)));
      facing.copy(pose.rotation).slerp(carYaw, stand);
      root.quaternion.copy(facing).slerp(carYaw.setFromAxisAngle(UP, yaw), leave);
      if (time >= EXIT.length) this.cancel(visuals);
    },
  };
}
