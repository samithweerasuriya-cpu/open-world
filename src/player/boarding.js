import * as THREE from 'three';
import { BOARDING } from '../config.js';
import { BODIES, barPoint, cabinFloor, doorPoint, wheelPoint } from '../vehicles/car-models.js';
import { ease } from './character/pose.js';
import { createLimbs, grip } from './character/limbs.js';
import { JOINT } from './character/rig.js';

const { enter: ENTER, exit: EXIT } = BOARDING;
const EYE_ABOVE_HIPS = 0.735;
const UP = new THREE.Vector3(0, 1, 0);

export const BOARDING_HOLD = 0.9; // seconds before the throttle answers

const span = ([a, b], t) => ease((t - a) / (b - a));
const share = ([a, b], t) => Math.max(0, Math.min(1, (t - a) / (b - a)));

/**
 * Getting in and out, as pictures only: driving and walking switch at once, and the character catches up. Works
 * in the car's own frame, so a rolling car is fine too. Hands and feet have targets: `view.limbs`.
 */
export function createBoarding() {
  const seat = new THREE.Vector3();
  const beside = new THREE.Vector3();
  const start = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  const carYaw = new THREE.Quaternion();
  const inverse = new THREE.Quaternion();
  const ahead = new THREE.Vector3();
  const fingers = new THREE.Vector3();
  const palm = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const path = Array.from({ length: 4 }, () => new THREE.Vector3());
  let points = 0; // of the path to the door
  let long = 0; // metres of it
  let kind = null;
  let time = 0;
  let side = -1;
  let startYaw = 0;
  let slot = null;
  let type = 'saloon';
  let door = true; // false: no room to open one
  let hipsAt = JOINT.hips[1];
  let low = 1; // how far down the handle is

  // opened, shut: how often the door has begun to open and has fallen shut, for whoever wants to hear it.
  const view = { seated: 0, crouch: 0, bend: 0, speed: 0, door: 0, opened: 0, shut: 0, side: -1, limbs: createLimbs() };
  const { hands, feet } = view.limbs;

  const measure = (id) => {
    type = id;
    const { eye, width, hull, clearance, cabin } = BODIES[id];
    seat.set(eye[0], eye[1] - EYE_ABOVE_HIPS - hipsAt, eye[2] + 0.02);
    beside.set(side * (width / 2 + BOARDING.away), -hull / 2 - clearance, cabin.z0 + BOARDING.behindHinge);
    const [upright, bent] = BOARDING.handle;
    low = Math.max(0, (upright - (doorPoint(spot, type, side, 0, 'handle').y - beside.y)) / (upright - bent));
  };
  const moveDoor = (visuals, open) => {
    if (open > 0 && view.door === 0) view.opened += 1;
    if (open === 0 && view.door > 0) view.shut += 1;
    view.door = open;
    visuals.setDoor(slot, side, open);
  };

  /** Points are in the car's frame until `place`. Fingers and palm say how the hand is held. */
  const hand = (k, weight) => {
    const it = hands[k];
    it.weight = weight;
    if (weight <= 0.001) return it;
    grip(it.turn, k, fingers, palm);
    return it;
  };
  const onWheel = (k, steer, weight) => {
    if (BODIES[type].bike) {
      barPoint(hands[k].at, type, k, -steer / BOARDING.bars);
      fingers.set(k ? -0.1 : 0.1, -0.15, -1);
      palm.set(0, -1, 0.15);
      return void hand(k, weight);
    }
    wheelPoint(hands[k].at, type, (k ? -0.45 : Math.PI + 0.45) + steer * BOARDING.handTurn);
    fingers.set(k ? -0.35 : 0.35, 0.85, -0.4);
    palm.set(0, -0.43, -0.9);
    hand(k, weight);
  };
  const onDoor = (k, open, inside, weight) => {
    doorPoint(hands[k].at, type, side, open, inside ? 'pull' : 'handle');
    fingers.set(-side * 0.35, 0.1, -0.9);
    palm.set(inside ? side : -side, 0, -0.3);
    hand(k, weight);
  };
  const foot = (k, from, to, t, lift) => {
    feet[k].weight = 1;
    feet[k].at.lerpVectors(from, to, ease(t)).y += lift * Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  };
  const pedal = (out, k) => (BODIES[type].bike ? out.set((k ? 1 : -1) * BODIES[type].bike.pegs[0], BODIES[type].bike.pegs[1], BODIES[type].bike.pegs[2]) : out.set(BODIES[type].eye[0] + (k ? 0.11 : -0.11), cabinFloor(type), BODIES[type].eye[2] - BOARDING.pedals + (k ? 0 : 0.03)));
  const ground = (out, k, p) => out.set(p.x + (k ? 0.11 : -0.11), p.y + JOINT.footL[1], p.z + (k ? -0.04 : 0.05));
  const none = () => {
    for (const it of [...hands, ...feet]) it.weight = 0;
  };
  /** From the car's frame into the world. */
  const place = (pose) => {
    for (const list of [hands, feet]) {
      for (const it of list) {
        if (it.weight <= 0.001) continue;
        it.at.applyQuaternion(pose.rotation).add(pose.position);
        if (it.turn) it.turn.premultiply(pose.rotation);
      }
    }
  };
  const from = [new THREE.Vector3(), new THREE.Vector3()];
  const to = [new THREE.Vector3(), new THREE.Vector3()];

  /** Round the nearer end of the car when the door is on its other side. */
  const planPath = () => {
    const { width, length } = BODIES[type];
    points = 0;
    path[points++].copy(start);
    const out = width / 2 + 0.5;
    if (start.x * side < width / 2 - 0.05) {
      const end = (Math.sign(start.z) || 1) * (length / 2 + 0.5);
      if (Math.abs(start.z) < length / 2) path[points++].set(-side * out, beside.y, end);
      path[points++].set(side * out, beside.y, end);
    }
    path[points++].copy(beside);
    long = 0;
    for (let i = 1; i < points; i++) long += path[i].distanceTo(path[i - 1]);
  };
  /** @returns {number} yaw of the way there, in the car's frame */
  const walkTo = (out, t) => {
    let left = long * t;
    for (let i = 1; i < points; i++) {
      const step = path[i].distanceTo(path[i - 1]);
      if (left <= step || i === points - 1) {
        out.lerpVectors(path[i - 1], path[i], step > 0 ? Math.min(1, left / step) : 1);
        return Math.atan2(-(path[i].x - path[i - 1].x), -(path[i].z - path[i - 1].z));
      }
      left -= step;
    }
    return 0;
  };
  const walkTime = () => Math.max(0.12, Math.min(BOARDING.longestWalk, long / BOARDING.walkSpeed));

  const begin = (next, vehicle, pose, position, yaw, room) => {
    kind = next;
    time = 0;
    slot = vehicle.slot;
    startYaw = yaw;
    view.seated = next === 'enter' ? 0 : 1;
    none();
    start.copy(position).sub(pose.position).applyQuaternion(inverse.copy(pose.rotation).invert());
    side = next === 'exit' && Math.abs(start.x) < 0.5 ? -1 : start.x < 0 ? -1 : 1;
    door = next === 'enter' ? room[0] || room[1] : Math.abs(start.x) > 0.5 && Math.abs(start.z) < 1.6;
    if (next === 'enter' && door && !room[side < 0 ? 0 : 1]) side = -side;
    view.side = side;
    measure(vehicle.type ?? type);
    if (BODIES[type].bike) door = false; // a leg over the seat is all
    if (next === 'enter') planPath();
  };

  return {
    view,
    get active() {
      return kind !== null;
    },
    /** Height of the hips of whoever climbs. */
    setHips(height) {
      hipsAt = height;
    },
    /**
     * @param {THREE.Vector3} feet where the character stands, or will stand
     * @param {boolean[]} [room] whether the left and the right door can open
     */
    enter: (vehicle, pose, position, yaw, room = [true, true]) => begin('enter', vehicle, pose, position, yaw, room),
    exit: (vehicle, pose, position, yaw) => begin('exit', vehicle, pose, position, yaw),
    cancel(visuals) {
      if (kind) visuals.setDoor(slot, side, 0);
      kind = null;
      view.door = 0; // broken off: no door falls shut
      none();
    },
    /** Sit still in the car. steer: -1..1 */
    sit(root, id, pose, steer = 0) {
      measure(id);
      root.position.copy(seat).applyQuaternion(pose.rotation).add(pose.position);
      root.quaternion.copy(pose.rotation);
      view.seated = 1;
      view.crouch = 0;
      view.bend = BODIES[id].bike ? BOARDING.onBike : BOARDING.atWheel;
      view.speed = 0;
      for (const k of [0, 1]) {
        onWheel(k, steer, 1);
        feet[k].weight = 1;
        pedal(feet[k].at, k);
      }
      place(pose);
    },
    /** Advance and place the character. pose is the car's; position and yaw are the walker's. */
    update(dt, root, id, pose, visuals, position, yaw, steer = 0) {
      time += dt;
      measure(id);
      none();
      view.bend = 0;
      ahead.set(0, 0, -1).applyQuaternion(pose.rotation);
      const heading = Math.atan2(-ahead.x, -ahead.z);
      carYaw.setFromAxisAngle(UP, heading);
      const p = root.position;
      const near = side < 0 ? 1 : 0; // the hand on the car's side
      const outer = 1 - near;
      if (kind === 'enter') {
        const walking = walkTime();
        const t = time - walking;
        const sit = share(ENTER.sit, t);
        const way = walkTo(p, ease(Math.min(1, time / walking)));
        view.speed = t < 0 ? long / walking : 0;
        const lower = ease(sit / 0.7);
        const inward = ease((sit - 0.18) / 0.82);
        if (sit > 0) p.set(beside.x + (seat.x - beside.x) * inward, beside.y + (seat.y - beside.y) * lower, beside.z + (seat.z - beside.z) * ease(sit / 0.8));
        view.seated = ease((sit - 0.15) / 0.75);
        view.crouch = Math.sin(Math.PI * Math.min(1, sit * 1.15)) * (sit < 0.87 ? 1 : 0);
        const open = door ? span(ENTER.doorOpen, t) * (1 - span(ENTER.doorClose, t)) : 0;
        moveDoor(visuals, open);
        if (door) {
          const pulling = span(ENTER.hold, t) * (1 - span(ENTER.letGo, t));
          view.bend = low * span(ENTER.bend, t) * (1 - span(ENTER.straighten, t));
          const closing = span(ENTER.grab, t) * (1 - span(ENTER.wheel, t));
          onWheel(near, steer, span(ENTER.wheel, t) || (pulling > 0 ? pulling : 0));
          if (pulling > 0) onDoor(near, open, false, pulling);
          if (closing > 0 && span(ENTER.wheel, t) === 0) onDoor(outer, open, true, closing);
          else onWheel(outer, steer, span(ENTER.wheel, t));
        } else for (const k of [0, 1]) onWheel(k, steer, span(ENTER.wheel, t));
        view.bend = Math.max(view.bend, BOARDING.atWheel * span(ENTER.wheel, t));
        if (view.bend > 0 && sit === 0 && t >= 0) {
          for (const k of [0, 1]) {
            feet[k].weight = Math.min(1, view.bend);
            ground(feet[k].at, k, beside);
          }
        }
        if (sit > 0) {
          for (const k of [0, 1]) {
            foot(k, ground(from[k], k, beside), pedal(to[k], k), share(k === near ? BOARDING.firstFoot : BOARDING.lastFoot, sit), BOARDING.stepOver);
          }
        }
        place(pose);
        p.applyQuaternion(pose.rotation).add(pose.position);
        const turned = heading + (t < 0 ? way : 0) + side * BOARDING.towards * span([-0.15, 0.1], t) * (1 - ease(sit / 0.8));
        facing.setFromAxisAngle(UP, startYaw).slerp(inverse.setFromAxisAngle(UP, turned), ease(time / 0.25));
        root.quaternion.copy(facing).slerp(pose.rotation, ease(sit));
        if (t >= ENTER.length) this.cancel(visuals);
        return;
      }
      const stand = share(EXIT.stand, time);
      const leave = span(EXIT.leave, time);
      const out = ease(stand / 0.82);
      p.set(seat.x + (beside.x - seat.x) * out, seat.y + (beside.y - seat.y) * ease((stand - 0.3) / 0.7), seat.z + (beside.z - seat.z) * ease((stand - 0.2) / 0.8));
      const open = door ? span(EXIT.doorOpen, time) * (1 - span(EXIT.doorClose, time)) : 0;
      moveDoor(visuals, open);
      onWheel(near, steer, 1 - span([0.1, 0.4], time));
      if (door) {
        const pushing = 1 - span([EXIT.stand[0] + 0.1, EXIT.stand[0] + 0.35], time);
        if (pushing > 0) onDoor(outer, open, true, pushing * span([0, 0.12], time));
        // Whoever walks off lets the door fall shut.
        doorPoint(spot, type, side, open, 'handle').applyQuaternion(pose.rotation).add(pose.position);
        const closing = span(EXIT.grab, time) * (1 - span(EXIT.letGo, time)) * ease((BOARDING.reach - Math.hypot(spot.x - root.position.x, spot.z - root.position.z)) / 0.2);
        if (closing > 0) onDoor(near, open, false, closing);
        view.bend = low * closing;
      }
      view.bend = Math.max(view.bend, BOARDING.atWheel * (1 - span([0.1, 0.4], time)));
      if (stand < 1) {
        for (const k of [0, 1]) {
          foot(k, pedal(from[k], k), ground(to[k], k, beside), share(k === outer ? BOARDING.firstFoot : BOARDING.lastFoot, stand), BOARDING.stepOver);
        }
      }
      place(pose);
      p.applyQuaternion(pose.rotation).add(pose.position).lerp(position, leave);
      view.speed = 1.6 * Math.sin(Math.PI * leave);
      view.seated = 1 - ease((stand - 0.1) / 0.75);
      view.crouch = Math.sin(Math.PI * Math.max(0, (stand - 0.13) / 0.87));
      facing.copy(pose.rotation).slerp(inverse.setFromAxisAngle(UP, heading - side * BOARDING.towards * 0.5), ease(stand));
      root.quaternion.copy(facing).slerp(carYaw.setFromAxisAngle(UP, yaw), leave);
      if (time >= EXIT.length) this.cancel(visuals);
    },
  };
}
