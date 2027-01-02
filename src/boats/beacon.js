import * as THREE from 'three';
import { boatId } from '../activities/finds.js';
import { SEA_LEVEL } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createRng } from '../core/rng.js';
import { GeoBuilder } from '../world/geo-builder.js';

/** An old channel marker on piles far out in the bay. Only somebody with a boat gets there, and something lies on its step. */
const MARKER = { x: -1010, z: -250, stray: 30, step: 0.35 };
const placeOf = (seed) => {
  const rng = createRng(seed, 'channel-marker');
  return { x: Math.round(MARKER.x + rng.range(-MARKER.stray, MARKER.stray)), z: Math.round(MARKER.z + rng.range(-MARKER.stray, MARKER.stray)) };
};

/** The tin boat on it, picked up from the motorboat beside it. */
export function seaFind(seed) {
  const { x, z } = placeOf(seed);
  const at = { x, y: MARKER.step, z: z + 1.5, yaw: 0.4, take: 4.5 };
  return { ...at, id: boatId(seed, at.x, at.z) };
}

export function createBeacon(ctx) {
  const { x, z } = placeOf(ctx.plan.seed);
  const g = new GeoBuilder();
  const TIMBER = 0x4f463c;
  for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) g.box(x + dx, -10, z + dz, 0.34, 12.6, 0.34, TIMBER);
  g.box(x, MARKER.step - 0.16, z, 3.9, 0.16, 3.9, 0x6a6053);
  g.box(x, 2.5, z, 2.7, 0.18, 2.7, 0x6a6053);
  g.box(x, 2.68, z, 1.5, 2.2, 1.5, 0x8d3f2f, { topX: 0.9, topZ: 0.9, top: 0x3c3f40 });
  g.prism(x, 4.88, z, 0.3, 0.3, 0.5, 8, 0xc99a3a, { top: 0x3c3f40 });
  const mesh = new THREE.Mesh(g.build(), ctx.world.materials.plain);
  mesh.castShadow = mesh.receiveShadow = true;
  ctx.scene.add(mesh);
  const { RAPIER, world } = ctx.physics;
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.95, 5, 1.95).setTranslation(x, SEA_LEVEL - 4, z).setCollisionGroups(COLLISION.world));
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.2, 3, 1.2).setTranslation(x, 2, z).setCollisionGroups(COLLISION.world));
  return mesh;
}
