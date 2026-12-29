import * as THREE from 'three';
import { MENU_CAMERA } from '../config.js';
import { directionFrom, pointAlong } from '../roads/polyline.js';

/** The view behind the start menu: slowly along the street nearest to the player, above the lamps. */
export function createMenuCamera(ctx) {
  const { camera, plan } = ctx;
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  let time = 0;

  return {
    /** Picks the street. Call when the menu opens. */
    place() {
      const { segments } = plan.network;
      const { x, z } = ctx.focus.position;
      let nearest = Infinity;
      for (const segment of segments) {
        // The street must run straight, or the camera would leave it for the houses.
        const { points, length } = segment;
        const [a, b] = [points[0], points[points.length - 1]];
        const [out, back] = [directionFrom(points, true), directionFrom(points, false)];
        const straight = out.x * back.x + out.z * back.z < -0.985;
        const middle = pointAlong(segment, length / 2);
        const distance = Math.hypot(middle.x - x, middle.z - z) + (straight ? 0 : 1000) + (length < 60 ? 500 : 0);
        if (distance >= nearest) continue;
        nearest = distance;
        from.set(a.x, MENU_CAMERA.height, a.z);
        to.set(b.x, MENU_CAMERA.height, b.z);
      }
      // Look toward the tall middle of the city.
      if (from.lengthSq() < to.lengthSq()) {
        camera.position.copy(from);
        from.copy(to);
        to.copy(camera.position);
      }
      time = 0;
    },
    /** @param {number} dt @param {boolean} still on low nothing moves */
    update(dt, still) {
      if (!still) time += dt;
      const { travel, period, swing, pitch } = MENU_CAMERA;
      const phase = (time / period) * Math.PI * 2;
      camera.position.lerpVectors(from, to, 0.5 - travel * Math.cos(phase));
      camera.rotation.set(pitch, Math.atan2(from.x - to.x, from.z - to.z) + swing * Math.sin(phase * 0.5), 0, 'YXZ');
      camera.updateMatrixWorld();
    },
  };
}
