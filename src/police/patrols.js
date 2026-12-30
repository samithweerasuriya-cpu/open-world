import * as THREE from 'three';
import { POLICE } from '../config.js';
import { BODIES } from '../vehicles/car-models.js';
import { roofLights } from '../vehicles/car-livery.js';

const { lights: L } = POLICE;

/**
 * How bright each of the two roof lights is. They take turns, softly; with the calm setting both shine evenly.
 * @param {[number, number]} out @param {number} time seconds @param {boolean} calm
 */
export function roofGlow(out, time, calm) {
  if (calm) {
    out[0] = out[1] = L.steady;
    return out;
  }
  const at = (time / L.on) % 2; // 0 to 1 the first, 1 to 2 the second
  const edge = L.edge / L.on;
  const rise = Math.min(1, (at % 1) / edge);
  const first = at < 1 ? rise : 1 - rise;
  out[0] = first;
  out[1] = 1 - first;
  return out;
}

/** The cars of the police: a few among the traffic, their sirens and roof lights. The player can drive one; the horn then turns the siren on and off. */
export function createPatrols(ctx, { traffic }) {
  const { vehicles, input, entities } = ctx;
  const { x, y, z } = roofLights(BODIES.patrol);
  const cars = traffic.cars.filter((car) => car.vehicle.type === 'patrol');
  const glow = [0, 0];
  const at = new THREE.Vector3();
  let time = 0;
  const patrols = {
    cars,
    /** Those with an officer in them. */
    get out() {
      return cars.filter((car) => car.state !== 'away' && car.state !== 'taken');
    },
    fixedUpdate(dt) {
      time += dt;
      traffic.setPatrols(!ctx.police.enabled ? 0 : Math.max(ctx.phone ? 1 : POLICE.calm, ctx.chase?.wanted ?? 0), ctx.chase?.wanted ? ctx.chase.guess : null);
      const { drivenId } = vehicles;
      for (const car of cars) {
        const { vehicle } = car;
        if (car.id === drivenId) {
          if (input.wasPressed('horn')) vehicle.siren = !vehicle.siren;
        } else if (!car.hunt && car.state !== 'block') vehicle.siren = false;
      }
    },
    /** Every frame, with the lamps of the other cars. */
    update() {
      const { camera, world } = ctx;
      roofGlow(glow, time, Boolean(ctx.comfort?.calm));
      for (const car of cars) {
        if (!car.vehicle.siren || car.vehicle.slot.hidden) continue;
        const { render } = entities.get(car.id, 'transform');
        if (Math.abs(render.position.x - camera.position.x) > 260 || Math.abs(render.position.z - camera.position.z) > 260) continue;
        for (const side of [0, 1]) {
          if (glow[side] < 0.02) continue;
          at.set(side ? x : -x, y, z).applyQuaternion(render.rotation).add(render.position);
          const [r, g, b] = L.colors[side];
          world.lights.addCarGlow(at.x, at.y, at.z, r * glow[side], g * glow[side], b * glow[side], L.glow);
        }
      }
    },
  };
  return patrols;
}
