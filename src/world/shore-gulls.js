import * as THREE from 'three';
import { DECK_HEIGHT } from '../config.js';
import { createRng } from '../core/rng.js';
import { GeoBuilder } from './geo-builder.js';
import { quayOf } from './plan-waterfront.js';

/** Metres and seconds. shy: how near somebody may come, brave: how near a slow walker may; away: how long one stays off; climb, speed: m/s in the air. */
const GULLS = { count: 9, shy: 6.5, brave: 3.2, away: [14, 40], climb: 2.6, speed: 7, walk: 0.35, seen: 130 };
const [STAND, WALK, FLY, GONE] = [0, 1, 2, 3];

/** Standing bird, beak toward -z; wings folded or spread. */
function gull(spread) {
  const g = new GeoBuilder();
  const [WHITE, GREY, DARK, BEAK] = [0xe6e6e1, 0x8f979c, 0x2b2e30, 0xc99a35];
  const y = spread ? 0.1 : 0.24;
  const ring = (z, r, up) => Array.from({ length: 6 }, (_, k) => {
    const t = (k / 6) * Math.PI * 2;
    return [Math.cos(t) * r, y + up + Math.sin(t) * r * 0.95, z];
  });
  const rings = [ring(-0.2, 0.012, 0.13), ring(-0.165, 0.045, 0.13), ring(-0.1, 0.05, 0.1), ring(-0.02, 0.085, 0.01), ring(0.1, 0.07, 0), ring(0.24, 0.018, 0.02)];
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < 6; k++) g.quad(rings[i][k], rings[i][(k + 1) % 6], rings[i - 1][(k + 1) % 6], rings[i - 1][k], WHITE);
  g.box(0, y + 0.115, -0.225, 0.018, 0.02, 0.06, BEAK, { bottom: true });
  g.box(0, y + 0.0, 0.29, 0.07, 0.012, 0.13, WHITE, { bottom: true });
  if (spread) {
    for (const s of [-1, 1]) {
      const wing = [[0.05, 0.05, -0.08], [0.34, 0.12, -0.13], [0.34, 0.12, 0.05], [0.05, 0.05, 0.1]].map(([a, b, c]) => [a * s, y + b, c]);
      const tip = [[0.34, 0.12, -0.13], [0.66, 0.08, -0.02], [0.6, 0.08, 0.05], [0.34, 0.12, 0.05]].map(([a, b, c]) => [a * s, y + b, c]);
      for (const [face, hex] of [[wing, GREY], [tip, DARK]]) {
        g.quad(...face, hex);
        g.quad(...[...face].reverse(), hex === DARK ? DARK : WHITE);
      }
    }
  } else {
    for (const s of [-1, 1]) {
      g.box(s * 0.078, y + 0.0, 0.07, 0.025, 0.075, 0.27, GREY, { topX: 0.02, topZ: 0.2 });
      g.box(s * 0.05, y + 0.03, 0.25, 0.02, 0.02, 0.14, DARK);
      g.box(s * 0.03, 0, 0.0, 0.01, 0.18, 0.01, BEAK);
      g.box(s * 0.03, 0, -0.02, 0.04, 0.008, 0.06, BEAK);
    }
  }
  return g.build();
}

/**
 * Gulls on the boardwalk: they stand, walk a few steps, peck, and fly off when somebody comes close. To look at only.
 * Their moods come from Math.random: they are no part of the city that a seed describes.
 */
export function createShoreGulls(ctx) {
  const { scene, plan, world } = ctx;
  const quay = quayOf(plan.network.cityRect);
  const edge = plan.network.cityRect.x0 - 13;
  const rng = createRng(plan.seed, 'shore-gulls');
  const meshes = [false, true].map((spread) => {
    const mesh = new THREE.InstancedMesh(gull(spread), world.materials.plain, GULLS.count);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.receiveShadow = !spread;
    scene.add(mesh);
    return mesh;
  });
  const birds = Array.from({ length: GULLS.count }, () => {
    const [x, z] = [edge + rng.range(0.9, 4.2), rng.range(quay.z0 + 8, quay.z1 - 14)];
    return { x, z, y: DECK_HEIGHT, homeX: x, homeZ: z, yaw: rng.range(0, 6.28), mode: STAND, left: rng.range(1, 6), peck: 0, turn: 0, beat: rng.range(0, 6) };
  });
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const position = new THREE.Vector3();
  const size = new THREE.Vector3(1, 1, 1);
  const next = (low, high) => low + Math.random() * (high - low);

  const flyOff = (bird, from) => {
    bird.mode = FLY;
    bird.left = next(5, 8);
    // Out over the water, away from whoever came.
    bird.yaw = Math.atan2(1, (from.z - bird.z) * 0.12) + next(-0.4, 0.4);
    bird.turn = next(-0.25, 0.25);
  };

  return {
    birds,
    update(dt) {
      const seen = ctx.camera.position;
      if (Math.abs(seen.z - (quay.z0 + quay.z1) / 2) > GULLS.seen || seen.x > edge + GULLS.seen) {
        for (const mesh of meshes) mesh.visible = false;
        return;
      }
      const who = ctx.player.transform.render.position;
      const fast = ctx.player.state.vehicleId !== null || ctx.input.isHeld('sprint');
      const counts = [0, 0];
      for (const bird of birds) {
        bird.left -= dt;
        if (bird.mode <= WALK) {
          const near = Math.hypot(who.x - bird.x, who.z - bird.z);
          if (near < (fast ? GULLS.shy : GULLS.brave)) flyOff(bird, who);
        }
        if (bird.mode === STAND) {
          bird.peck = Math.max(0, bird.peck - dt);
          if (bird.left < 0) {
            if (Math.random() < 0.4) bird.peck = 0.7;
            else bird.mode = WALK;
            bird.turn = next(-1.2, 1.2);
            bird.left = next(1, 5);
          }
        } else if (bird.mode === WALK) {
          bird.yaw += bird.turn * dt;
          // Back towards its own place when it strays, and never through the railing.
          if (Math.hypot(bird.x - bird.homeX, bird.z - bird.homeZ) > 2) bird.yaw = Math.atan2(bird.x - bird.homeX, bird.z - bird.homeZ);
          bird.x = Math.max(edge + 0.7, bird.x - Math.sin(bird.yaw) * GULLS.walk * dt);
          bird.z -= Math.cos(bird.yaw) * GULLS.walk * dt;
          if (bird.left < 0) [bird.mode, bird.left] = [STAND, next(2, 8)];
        } else if (bird.mode === FLY) {
          bird.yaw += bird.turn * dt;
          bird.x -= Math.sin(bird.yaw) * GULLS.speed * dt;
          bird.z -= Math.cos(bird.yaw) * GULLS.speed * dt;
          bird.y += GULLS.climb * dt;
          bird.beat += dt * 17;
          if (bird.left < 0) [bird.mode, bird.left] = [GONE, next(...GULLS.away)];
        } else if (bird.left < 0 && Math.hypot(who.x - bird.homeX, who.z - bird.homeZ) > GULLS.shy * 3) {
          Object.assign(bird, { mode: STAND, left: next(2, 6), x: bird.homeX, y: DECK_HEIGHT, z: bird.homeZ });
        }
        if (bird.mode === GONE) continue;
        const flying = bird.mode === FLY;
        euler.set(bird.peck > 0 ? -0.7 * Math.sin((bird.peck / 0.7) * Math.PI) : flying ? 0.15 : 0, bird.yaw, 0);
        size.set(1, flying ? 1 + 1.6 * Math.sin(bird.beat) : 1, 1); // wings beat by stretching the bird up and down
        matrix.compose(position.set(bird.x, bird.y, bird.z), rotation.setFromEuler(euler), size);
        const kind = flying ? 1 : 0;
        meshes[kind].setMatrixAt(counts[kind]++, matrix);
      }
      meshes.forEach((mesh, i) => {
        mesh.count = counts[i];
        mesh.visible = counts[i] > 0;
        mesh.instanceMatrix.needsUpdate = true;
      });
    },
  };
}
