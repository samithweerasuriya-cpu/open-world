import * as THREE from 'three';
import { LEFT_CAR, SEA_LEVEL } from '../config.js';
import { GeoBuilder } from '../world/geo-builder.js';

const SIDES = 28;

/** Open ring of light, brightest at the ground. Unlit, so it reads the same at night or in rain. */
function ringGeometry(height) {
  const g = new GeoBuilder({ alpha: true });
  const bands = [[0, 0.75], [0.12, 0.42], [1, 0]];
  for (let b = 0; b + 1 < bands.length; b++) {
    const [[y0, a0], [y1, a1]] = [bands[b], bands[b + 1]];
    for (let i = 0; i < SIDES; i++) {
      const at = (k, y) => [Math.cos((k / SIDES) * Math.PI * 2), y * height, Math.sin((k / SIDES) * Math.PI * 2)];
      g.quad(at(i + 1, y0), at(i, y0), at(i, y1), at(i + 1, y1), 0xffffff);
      // Corner order a b c, a c d: fade each corner by its height.
      const n = g.color.length - 24;
      [a0, a0, a1, a0, a1, a1].forEach((alpha, k) => (g.color.data[n + k * 4 + 3] = alpha));
    }
  }
  return g.build();
}

/** The current and next checkpoint, the race start and the waypoint. Four meshes, moved about. */
export function createMarkers(ctx) {
  const { race, runs, navigation, plan } = ctx;
  const make = (hex, height, opacity = 1) => {
    const mesh = new THREE.Mesh(ringGeometry(height), new THREE.MeshBasicMaterial({
      color: hex, vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    mesh.renderOrder = 4;
    mesh.visible = false;
    ctx.scene.add(mesh);
    return mesh;
  };
  const current = make(0xf0b04a, 7);
  const next = make(0xf0b04a, 3.5, 0.35);
  const waypoint = make(0x6fb4ea, 14);
  const ownCar = make(0xf2efe6, 6, 0.6);
  const put = (mesh, spot, radius) => {
    mesh.visible = Boolean(spot);
    if (!spot) return;
    const ground = plan.terrain.road?.(spot.x, spot.z) ?? plan.terrain.height(spot.x, spot.z);
    mesh.position.set(spot.x, ground < SEA_LEVEL ? SEA_LEVEL - 0.3 : Math.max(0.03, ground), spot.z); // on open water it stands in the waves
    mesh.scale.set(radius, 1, radius);
  };
  const starts = [];
  const showStarts = (items, height, radius, count) => {
    const { x, z } = ctx.focus.position;
    for (const id in items) {
      const { start } = items[id];
      if (Math.hypot(x - start.x, z - start.z) > ctx.quality.viewDistance) continue;
      const ring = starts[count] ??= make(0x5fc2b0, 1);
      put(ring, start, radius);
      ring.scale.y = height;
      count++;
    }
    return count;
  };
  let time = 0;
  return {
    update(dt) {
      time += dt;
      const { checkpoints } = race.course;
      if (runs.target) put(current, runs.target, runs.targetRadius);
      else put(current, race.target, (race.target?.radius ?? 1) - 1.2);
      put(next, race.active ? checkpoints[race.index + 1] : null, (checkpoints[race.index + 1]?.radius ?? 1) - 1.2);
      const car = ctx.leftCar.position;
      put(ownCar, car && Math.hypot(car.x - ctx.focus.position.x, car.z - ctx.focus.position.z) > LEFT_CAR.ring ? car : null, 3); // beside it the ring would be in the way
      put(waypoint, navigation.waypoint, 2.2);
      const shown = race.active || runs.active ? 0 : showStarts(runs.plans, 2.4, 2.6, showStarts(race.courses, 3, 3.2, 0));
      for (let i = shown; i < starts.length; i++) starts[i].visible = false;
      current.material.opacity = 0.85 + 0.15 * Math.sin(time * 4);
    },
  };
}
