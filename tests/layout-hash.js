import { hashSeed } from '../src/core/rng.js';
import { buildChunkColliders } from '../src/world/chunk-builder.js';

/** One number for every collider in a city: shape, size and position. */
export function colliderHash(plan, props = true) {
  const parts = [];
  const describe = (shape) => (...size) => {
    const turn = [];
    const desc = { setRotation: (q) => (turn.push(+q.y.toFixed(4), +q.w.toFixed(4)), desc), setTranslation: (...at) => (parts.push([shape, ...size.map(sum), ...at.map((v) => +v.toFixed(4)), ...turn]), desc), setCollisionGroups: () => desc, setFriction: () => desc };
    if (shape === 'trimesh') parts.push([shape, ...size.map(sum)]);
    return desc;
  };
  const sum = (v) => (typeof v === 'number' ? +v.toFixed(4) : hashSeed(v.join()));
  const RAPIER = { ColliderDesc: { cuboid: describe('cuboid'), cylinder: describe('cylinder'), trimesh: describe('trimesh'), convexHull: (points) => { parts.push(['hull', sum(points)]); return describe('hull')(); } } };
  const physics = { RAPIER, world: { createCollider: () => null } };
  for (const chunk of plan.chunks.values()) buildChunkColliders(props ? chunk : { ...chunk, props: [] }, plan, physics);
  return hashSeed(JSON.stringify(parts));
}
