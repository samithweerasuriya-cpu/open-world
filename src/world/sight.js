import * as THREE from 'three';
import { cornersOf } from './footprint.js';

const MARGIN = 0.14; // radians beside the picture that still count as seen

/** The footprints of all houses, as lines of sight need them. */
export function housesOf(plan) {
  const houses = [];
  for (const chunk of plan.chunks.values()) {
    for (const b of chunk.buildings ?? []) {
      const tier = b.tiers[0];
      const points = cornersOf(b, tier);
      houses.push({
        points, top: tier.y + tier.h,
        x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)),
        z0: Math.min(...points.map((p) => p.z)), z1: Math.max(...points.map((p) => p.z)),
      });
    }
  }
  return houses;
}

/** Does the line between two points pass through a house that is higher than the line there? */
export function lineCovered(houses, x, y, z, px, py, pz) {
  const [dx, dz] = [px - x, pz - z];
  const [lx, hx, lz, hz] = [Math.min(x, px), Math.max(x, px), Math.min(z, pz), Math.max(z, pz)];
  for (const house of houses) {
    if (house.x1 < lx || house.x0 > hx || house.z1 < lz || house.z0 > hz) continue;
    let enter = 0;
    let leave = 1;
    const { points } = house;
    for (let i = 0; i < points.length && enter < leave; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const [nx, nz] = [b.z - a.z, a.x - b.x]; // outward, as corners turn right
      const from = (x - a.x) * nx + (z - a.z) * nz;
      const change = dx * nx + dz * nz;
      if (Math.abs(change) < 1e-9) {
        if (from > 0) leave = -1;
      } else if (change < 0) enter = Math.max(enter, -from / change);
      else leave = Math.min(leave, -from / change);
    }
    if (leave - enter < 1e-3) continue;
    if (y + (py - y) * enter < house.top && y + (py - y) * leave < house.top) return true;
  }
  return false;
}

/**
 * What the player cannot see: behind the camera, past the haze, or behind a house. Traffic and people come and go only there.
 * Works on the plan, so it needs no colliders and knows houses that are not built yet.
 */
export function createSight(plan) {
  const houses = housesOf(plan);
  const ahead = new THREE.Vector3();
  let [x, y, z, fx, fz, cos, far] = [0, 0, 0, 0, -1, 0, 400];

  const covered = (px, py, pz) => lineCovered(houses, x, y, z, px, py, pz);

  return {
    houses,
    covered,
    /** Where the player looks from now. @param {number} limit metres until haze hides everything */
    aim(camera, limit) {
      ({ x, y, z } = camera.position);
      ahead.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const flat = Math.hypot(ahead.x, ahead.z);
      [fx, fz] = flat > 0.01 ? [ahead.x / flat, ahead.z / flat] : [0, -1];
      const { elements } = camera.projectionMatrix;
      const reach = flat - Math.abs(ahead.y) / elements[5];
      cos = reach > 0.1 ? Math.cos(Math.min(Math.PI, Math.atan(1 / elements[0] / reach) + MARGIN)) : -1;
      far = limit;
    },
    /** @param {number} size metres the thing reaches from its middle @param {number} close never hidden behind the camera nearer than this: one turn of the head would show it */
    hidden(px, pz, size = 2.6, close = 32, most = far) {
      const [dx, dz] = [px - x, pz - z];
      const distance = Math.hypot(dx, dz);
      if (distance > most) return true;
      if (distance > close && dx * fx + dz * fz < cos * distance - size) return true;
      // Both ends of it, seen from here, and its roof.
      const [sx, sz] = distance > 0.1 ? [(-dz / distance) * size, (dx / distance) * size] : [0, 0];
      return distance > 8 && covered(px + sx, 1.6, pz + sz) && covered(px - sx, 1.6, pz - sz);
    },
  };
}
