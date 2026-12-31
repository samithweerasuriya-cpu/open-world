import * as THREE from 'three';
import { CITY_LIGHTS } from '../config.js';
import { shared } from '../world/shader-kit.js';
import { beamLeft, lampLeft } from './damage.js';

const { car: SPEC, beam } = CITY_LIGHTS;

/**
 * Which lamps of a car are on, from what its driver does.
 * @param {{ throttle: number, locked: boolean }} car @param {number} speed m/s, below zero backwards
 */
export function lampsOn(out, car, speed) {
  out.brake = car.locked || (car.throttle < 0 && speed > 0.8) || (car.throttle > 0 && speed < -0.5);
  out.reverse = !out.brake && car.throttle < 0 && speed < 0.3;
  return out;
}

/** Lamps of every car somebody drives: headlamps by themselves in the dark, brake and reversing lamps always. */
export function createCarLights(ctx) {
  const { vehicles, world, camera, entities } = ctx;
  const { uBeam, uBeamDir, uNight } = shared;
  const on = { brake: false, reverse: false };
  const ahead = new THREE.Vector3();
  const away = new THREE.Vector3();
  const at = new THREE.Vector3();

  const glow = (render, [x, y, z], side, { color, glow: metres }, strength) => {
    at.set(x * side, y, z).applyQuaternion(render.rotation).add(render.position);
    // A lamp is bright from straight ahead of it, and does not shine through its own car.
    away.subVectors(camera.position, at).normalize();
    const seen = Math.max(0, away.dot(ahead) * Math.sign(-z));
    const s = strength * Math.min(1, seen * 1.6);
    if (s > 0.01) world.lights.addCarGlow(at.x, at.y, at.z, color[0] * s, color[1] * s, color[2] * s, metres);
  };

  /** Traffic: brake lamps when it slows down or stands, and indicators. */
  const showTraffic = (car, dark, blink) => {
    const { render } = car.transform;
    if (car.state === 'away' || car.state === 'taken' || car.state === 'parked') return;
    if (Math.abs(render.position.x - camera.position.x) > 260 || Math.abs(render.position.z - camera.position.z) > 260) return;
    const { front, back } = vehicles.visuals.lampsOf(car.vehicle.type);
    const { damage } = car.vehicle;
    ahead.set(0, 0, -1).applyQuaternion(render.rotation);
    const brake = car.state === 'drive' && (car.push < -0.7 || Math.abs(car.v) < 0.3);
    for (const side of [-1, 1]) {
      const lamp = side < 0 ? 0 : 1;
      const turning = blink && (car.blink === side || car.state === 'stunned');
      const [head, tail] = [lampLeft(damage, 'front', lamp), lampLeft(damage, 'back', lamp)];
      if (dark) glow(render, front, side, SPEC.head, dark * head);
      if (turning) glow(render, front, side, SPEC.turn, head);
      if (turning) glow(render, back, side, SPEC.turn, tail);
      else if (brake) glow(render, back, side, SPEC.brake, tail);
      else if (dark) glow(render, back, side, SPEC.tail, dark * tail);
    }
    if (car.reverse > 0) glow(render, back, 1, SPEC.reverse, 1);
  };

  return {
    update() {
      const night = Math.min(1, uNight.value * 2);
      if (ctx.traffic) for (const other of ctx.traffic.active) showTraffic(other, night, (ctx.traffic.time * 1.45 + other.id * 0.37) % 1 < 0.52);
      uBeam.value.w = 0;
      const { vehicleId } = ctx.player.state;
      const car = vehicleId === null ? null : vehicles.carOf(vehicleId);
      if (!car) return;
      const { render } = entities.get(vehicleId, 'transform');
      const { front, back } = vehicles.visuals.lampsOf(car.id);
      const dark = Math.min(1, uNight.value * 2);
      ahead.set(0, 0, -1).applyQuaternion(render.rotation);
      const { speed, damage } = entities.get(vehicleId, 'vehicle');
      lampsOn(on, car, speed);
      for (const side of [-1, 1]) {
        const lamp = side < 0 ? 0 : 1;
        const tail = lampLeft(damage, 'back', lamp);
        if (dark) glow(render, front, side, SPEC.head, dark * lampLeft(damage, 'front', lamp));
        if (on.brake) glow(render, back, side, SPEC.brake, tail);
        else if (dark) glow(render, back, side, SPEC.tail, dark * tail);
      }
      if (on.reverse) glow(render, back, 1, SPEC.reverse, 1);
      const beams = dark * beamLeft(damage);
      if (!beams) return;
      at.set(0, front[1], front[2]).applyQuaternion(render.rotation).add(render.position);
      uBeam.value.set(at.x, at.y, at.z, beams);
      uBeamDir.value.copy(ahead);
      uBeamDir.value.y -= beam.down;
      uBeamDir.value.normalize();
    },
  };
}
