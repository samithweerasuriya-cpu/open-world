import * as THREE from 'three';
import { GRAVITY } from '../config.js';
import { MOTORBOAT } from './boat-spec.js';

const { mass, draught, float: FLOAT, drive, turn, trim, points } = MOTORBOAT;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * What water does to a boat, one fixed step at a time: it is carried at five points by the height of the waves under each, runs out
 * slowly, slides in bends, lifts its bow as it gets faster and comes back upright from any angle. Forces go to a Rapier body whose
 * middle is the middle of the hull.
 */
export function createHull() {
  const at = new THREE.Vector3();
  const spin = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  const force = new THREE.Vector3();
  const torque = new THREE.Vector3();
  const state = { speed: 0, slide: 0, wet: 0, plane: 0, slap: 0, aground: false, rudder: 0, throttle: 0 };
  const was = points.map(() => 0); // how deep each point was

  return {
    state,
    reset() {
      Object.assign(state, { speed: 0, slide: 0, wet: 0, plane: 0, slap: 0, aground: false, rudder: 0, throttle: 0 });
      was.fill(draught);
    },
    /**
     * @param {object} body @param {{ throttle: number, steer: number }} wish -1 to 1, steer to the left is positive
     * @param {(x: number, z: number) => number} surface height of the water @param {(x: number, z: number) => number} bed height of the ground
     */
    step(body, wish, surface, bed, dt) {
      const p = body.translation();
      const v = body.linvel();
      const w = body.angvel();
      turned.copy(body.rotation());
      ahead.set(0, 0, -1).applyQuaternion(turned);
      right.set(1, 0, 0).applyQuaternion(turned);
      up.copy(UP).applyQuaternion(turned);
      state.throttle += Math.max(-dt * 2.2, Math.min(dt * 2.2, wish.throttle - state.throttle));
      state.rudder += Math.max(-dt * 3.2, Math.min(dt * 3.2, wish.steer - state.rudder));
      const flat = Math.hypot(ahead.x, ahead.z) || 1;
      const [fx, fz] = [ahead.x / flat, ahead.z / flat];
      state.speed = v.x * fx + v.z * fz;
      state.slide = v.x * -fz + v.z * fx; // to the right
      const fast = Math.abs(state.speed);
      const plane = Math.max(0, Math.min(1, (state.speed - trim.from) / (trim.full - trim.from)));
      state.plane = plane;

      let wet = 0;
      let slap = 0;
      const lift = (mass * GRAVITY) / points.length / (draught * (1 - 0.35 * plane)); // it rides higher as it planes
      points.forEach(([x, y, z], i) => {
        at.set(x, y, z).applyQuaternion(turned);
        const [px, py, pz] = [p.x + at.x, p.y + at.y, p.z + at.z];
        const deep = Math.max(0, Math.min(FLOAT.most, surface(px, pz) - py));
        const fall = v.y + w.z * at.x - w.x * at.z; // m/s of this point, upwards
        if (deep > 0) {
          wet += 1;
          force.set(0, Math.max(0, lift * deep - fall * FLOAT.damp * mass), 0);
          body.applyImpulseAtPoint(force.multiplyScalar(dt), { x: px, y: py, z: pz }, true);
          if (was[i] === 0 && fall < -1) slap = Math.max(slap, -fall);
        }
        was[i] = deep;
      });
      state.wet = wet / points.length;
      state.slap = slap;
      state.aground = bed(p.x, p.z) > p.y - MOTORBOAT.hull / 2 - 0.08;
      if (wet === 0) return state;

      // Forwards and sideways. In the air nothing holds or drives it.
      const push = state.throttle > 0 ? state.throttle * drive.ahead : state.throttle * drive.back;
      const drag = drive.drag[0] * state.speed + drive.drag[1] * state.speed * fast + (state.aground ? drive.aground * state.speed : 0);
      const along = (push - drag) * state.wet;
      const hold = (turn.hold + (1 - plane) * turn.slow) * (state.aground ? 2 : 1);
      const across = -state.slide * hold * state.wet;
      force.set(fx * along - fz * across, 0, fz * along + fx * across).multiplyScalar(mass * dt);
      body.applyImpulse(force, true);

      // The rudder needs water flowing past it: speed, or the motor's own stream.
      const flow = Math.max(-0.7, Math.min(1, state.speed / (fast + turn.ease) + 0.35 * state.throttle));
      const yaw = state.rudder * turn.rate * flow * (1 - 0.25 * plane);
      const { pitch: ix, yaw: iy, roll: iz } = MOTORBOAT.inertia;
      torque.set(0, (yaw - w.y) * turn.answers * iy * state.wet, 0);
      // It leans into the bend and lifts its bow, most just before it planes.
      const hump = Math.exp(-(((state.speed - trim.hump) / trim.width) ** 2));
      const nose = trim.bow * hump * Math.max(0.35, state.throttle) + trim.planing * plane;
      const bank = Math.max(-trim.bankMost, Math.min(trim.bankMost, w.y * fast * trim.bank));
      const rollNow = Math.atan2(-right.y, up.y); // right side down is above 0
      const pitchRate = w.x * right.x + w.y * right.y + w.z * right.z;
      const rollRate = w.x * ahead.x + w.y * ahead.y + w.z * ahead.z;
      const over = up.y < 0.5 ? rollNow * trim.rights : 0; // never stays on its side
      const byPitch = (nose * trim.push - pitchRate * trim.damp) * ix;
      const byRoll = (-bank * trim.push - over - rollRate * trim.damp) * iz;
      torque.addScaledVector(right, byPitch * state.wet).addScaledVector(ahead, byRoll);
      body.applyTorqueImpulse(spin.copy(torque).multiplyScalar(dt), true);
      return state;
    },
  };
}
