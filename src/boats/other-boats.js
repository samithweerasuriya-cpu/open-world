import * as THREE from 'three';
import { SEA_LEVEL } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createRng } from '../core/rng.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform } from '../core/transform.js';
import { buildLaunch } from './boat-shape.js';
import { OTHER_BOATS as O } from './boat-spec.js';
import { createWake } from './wake.js';

/**
 * A few working boats that go round and round on closed lines in the bay. They follow the waves, slow down and wait when something is
 * in front of them, and push aside nothing but the player's boat. Nobody can take one.
 */
export function createOtherBoats(ctx, sea, surface) {
  const { RAPIER, world } = ctx.physics;
  const rng = createRng(ctx.plan.seed, 'other-boats');
  const turned = new THREE.Euler(0, 0, 0, 'YXZ');
  const boats = O.lines.map(({ x, z, wide, long, size, speed, paint, low }, i) => {
    const mesh = new THREE.Mesh(buildLaunch(paint, low).build(), ctx.world.materials.plain);
    mesh.scale.setScalar(size);
    mesh.castShadow = mesh.receiveShadow = true;
    ctx.scene.add(mesh);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.95 * size, 0.6 * size, 2.5 * size).setTranslation(0, 0.1 * size, 0).setFriction(0.1).setRestitution(0.2).setCollisionGroups(COLLISION.vehicle), body);
    return { x, z, wide, long, size, speed, mesh, body, transform: createTransform(), turn: rng.range(0, Math.PI * 2), pace: speed, way: i % 2 ? 1 : -1, wake: createWake(ctx.scene, sea), fresh: true };
  });
  const pose = (b) => {
    const { position, rotation } = b.transform.current;
    position.x = b.x + Math.cos(b.turn) * b.wide;
    position.z = b.z + Math.sin(b.turn) * b.long;
    const dx = -Math.sin(b.turn) * b.wide * b.way;
    const dz = Math.cos(b.turn) * b.long * b.way;
    b.round = Math.hypot(dx, dz);
    [b.ax, b.az] = [dx / b.round, dz / b.round];
    const l = 2 * b.size;
    const [bow, stern] = [surface(position.x + b.ax * l, position.z + b.az * l), surface(position.x - b.ax * l, position.z - b.az * l)];
    const [left, right] = [surface(position.x + b.az * b.size, position.z - b.ax * b.size), surface(position.x - b.az * b.size, position.z + b.ax * b.size)];
    position.y = (bow + stern) / 2 + 0.16 * b.size;
    rotation.setFromEuler(turned.set(Math.atan2(bow - stern, 2 * l) * 0.8, Math.atan2(-b.ax, -b.az), Math.atan2(right - left, 2 * b.size) * 0.5));
  };
  return {
    boats,
    /** Metres to the nearest of them. */
    nearest: (x, z) => boats.reduce((least, { transform: { current: { position: p } } }) => Math.min(least, Math.hypot(p.x - x, p.z - z)), Infinity),
    /** @param {{ x: number, z: number }[]} others what they wait for */
    fixedUpdate(dt, others) {
      for (const b of boats) {
        shiftTransform(b.transform);
        const { position: p } = b.transform.current;
        let wanted = b.speed;
        for (const o of others) {
          const [dx, dz] = [o.x - p.x, o.z - p.z];
          const ahead = dx * b.ax + dz * b.az;
          const beside = Math.abs(dx * b.az - dz * b.ax);
          if (ahead > 0 && ahead < O.sees && beside < 3 + 1.5 * b.size) wanted = Math.min(wanted, Math.max(0, (ahead - 3 * b.size - 4) * 0.4));
        }
        b.pace += Math.max(-O.brakes * dt, Math.min(O.gathers * dt, wanted - b.pace));
        b.turn += ((b.pace * dt) / (b.round || Math.max(b.wide, b.long))) * b.way;
        pose(b);
        if (b.fresh) {
          snapTransform(b.transform);
          b.body.setTranslation(p, true);
          b.fresh = false;
        }
        b.body.setNextKinematicTranslation(p);
        b.body.setNextKinematicRotation(b.transform.current.rotation);
      }
    },
    update(alpha, camera) {
      for (const b of boats) {
        interpolateTransform(b.transform, alpha);
        const { position, rotation } = b.transform.render;
        b.mesh.position.copy(position);
        b.mesh.quaternion.copy(rotation);
        const far = Math.hypot(position.x - camera.x, position.z - camera.z);
        b.mesh.visible = far < O.seen && !b.fresh;
        if (far < O.seen && !b.fresh) b.wake.update(sea.time, position.x - b.ax * 2.4 * b.size, position.z - b.az * 2.4 * b.size, b.ax, b.az, Math.min(1, b.pace / 6) * 0.8);
        else b.wake.mesh.visible = false;
      }
    },
  };
}
