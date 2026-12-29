import * as THREE from 'three';
import { CITY_LIGHTS } from '../config.js';
import { shared } from '../world/shader-kit.js';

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

/** Lamps of the car being driven: headlamps by themselves in the dark, brake and reversing lamps always. */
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

  return {
    update() {
      uBeam.value.w = 0;
      const { vehicleId } = ctx.player.state;
      const car = vehicleId === null ? null : vehicles.carOf(vehicleId);
      if (!car) return;
      const { render } = entities.get(vehicleId, 'transform');
      const { front, back } = vehicles.visuals.lampsOf(car.id);
      const dark = Math.min(1, uNight.value * 2);
      ahead.set(0, 0, -1).applyQuaternion(render.rotation);
      lampsOn(on, car, entities.get(vehicleId, 'vehicle').speed);
      for (const side of [-1, 1]) {
        if (dark) glow(render, front, side, SPEC.head, dark);
        if (on.brake) glow(render, back, side, SPEC.brake, 1);
        else if (dark) glow(render, back, side, SPEC.tail, dark);
      }
      if (on.reverse) glow(render, back, 1, SPEC.reverse, 1);
      if (!dark) return;
      at.set(0, front[1], front[2]).applyQuaternion(render.rotation).add(render.position);
      uBeam.value.set(at.x, at.y, at.z, dark);
      uBeamDir.value.copy(ahead);
      uBeamDir.value.y -= beam.down;
      uBeamDir.value.normalize();
    },
  };
}
