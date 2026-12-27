import * as THREE from 'three';
import { FIXED_DT, PLAYER } from '../src/config.js';
import { COLLISION, createPhysics, IDENTITY_ROTATION } from '../src/core/physics.js';
import { createWalker } from '../src/player/walker.js';
import { buildChunkColliders } from '../src/world/chunk-builder.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { assert } from './run.js';

const CENTRE = PLAYER.halfHeight + PLAYER.radius;

/** A walking capsule on its own, in a world the caller fills. */
export function createWalk(physics) {
  const { RAPIER, world } = physics;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(PLAYER.halfHeight, PLAYER.radius).setCollisionGroups(COLLISION.player).setFriction(0), body);
  const walker = createWalker(physics, collider);
  const state = { velocity: new THREE.Vector3(), grounded: false };
  const position = new THREE.Vector3();
  const wish = new THREE.Vector3();
  return {
    state, position, walker,
    put(x, feetY, z) {
      position.set(x, feetY + CENTRE, z);
      state.velocity.set(0, 0, 0);
      state.grounded = false;
      body.setTranslation(position, true);
      body.setNextKinematicTranslation(position);
      world.step();
    },
    step(vx = 0, vz = 0, jump = false) {
      walker.step(state, position, wish.set(vx, 0, vz), jump, FIXED_DT);
      body.setNextKinematicTranslation(position);
      world.step();
    },
    get feet() {
      return position.y - CENTRE;
    },
  };
}

export default async function (test) {
  await test('sprinting on open ground never loses speed', async () => {
    const physics = await createPhysics();
    const plan = createCityPlan(1);
    for (const chunk of plan.chunks.values()) if (Math.abs(chunk.cx + 0.5) < 2 && Math.abs(chunk.cz + 0.5) < 2) buildChunkColliders(chunk, plan, physics);
    const walk = createWalk(physics);
    const probe = new physics.RAPIER.Capsule(PLAYER.halfHeight - 0.25, PLAYER.radius + 0.1);
    let runs = 0;
    for (const junction of plan.network.junctions.filter((j) => Math.abs(j.x) < 200 && Math.abs(j.z) < 200)) {
      for (let k = 0; k < 24; k++) {
        const angle = (k / 24) * Math.PI * 2 + 0.03;
        const x = Math.cos(angle);
        const z = Math.sin(angle);
        walk.put(junction.x, 0.05, junction.z);
        const from = { x: junction.x, y: CENTRE + 0.5, z: junction.z };
        if (physics.world.castShape(from, IDENTITY_ROTATION, { x, y: 0, z }, probe, 0, 22, true, undefined, COLLISION.castBody)) continue;
        runs += 1;
        for (let i = 0; i < 180; i++) {
          walk.step(x * PLAYER.sprintSpeed, z * PLAYER.sprintSpeed);
          const speed = Math.hypot(walk.state.velocity.x, walk.state.velocity.z);
          assert(i < 60 || speed > PLAYER.sprintSpeed * 0.9, `heading ${k} from ${junction.x},${junction.z}: ${speed.toFixed(1)} m/s after ${(i / 60).toFixed(1)} s`);
        }
        assert(walk.position.distanceTo(from) > 18, `heading ${k}: only ${walk.position.distanceTo(from).toFixed(1)} m`);
      }
    }
    assert(runs > 40, `only ${runs} open headings`);
  });

  await test('walking copes with standing still, slopes, kerbs, ledges, walls and jumps', async () => {
    const physics = await createPhysics();
    const { RAPIER, world } = physics;
    const box = (hx, hy, hz, x, y, z, tilt = 0) => world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(x, y, z).setRotation({ x: 0, y: 0, z: Math.sin(tilt / 2), w: Math.cos(tilt / 2) }).setCollisionGroups(COLLISION.world));
    box(100, 1, 100, 0, -1, 0);
    box(3, 0.075, 3, 8, 0.075, 0); // kerb
    box(3, 1, 3, 20, 1, 0); // a deck 2 m up
    box(1, 3, 10, 0, 3, -12); // wall
    box(20, 1, 3, 30, 0, 30, 0.35); // 20 degree slope through the ground
    const walk = createWalk(physics);
    const run = (steps, vx, vz, each) => {
      for (let i = 0; i < steps; i++) {
        walk.step(vx, vz);
        each?.(i);
      }
    };
    walk.put(0, 0.1, 0);
    run(20, 0, 0);
    run(120, 0, 0, () => assert(walk.state.grounded, 'lost the ground while standing'));
    assert(Math.abs(walk.feet) < 0.06, `standing at ${walk.feet}`);

    let top = 0;
    run(200, 5, 0, () => {
      assert(walk.state.grounded || walk.feet > 0.01, 'left the ground at a kerb');
      top = Math.max(top, walk.feet);
    });
    assert(top > 0.14 && walk.position.x > 11.5, `kerb: reached ${top.toFixed(2)} m up, x ${walk.position.x.toFixed(1)}`);

    walk.put(20, 2.05, 0);
    let falling = 0;
    run(150, 4, 0, () => { falling = Math.min(falling, walk.state.velocity.y); });
    assert(falling < -5 && walk.state.grounded && Math.abs(walk.feet) < 0.06, `ledge: fell at ${falling.toFixed(1)}, feet ${walk.feet.toFixed(2)}`);

    walk.put(-10, 0.05, -12);
    run(200, 6, 0);
    assert(walk.position.x < -1.3 && walk.state.velocity.x < 1, `wall: x ${walk.position.x.toFixed(2)}, speed ${walk.state.velocity.x.toFixed(1)}`);

    walk.put(30, 1.3, 30);
    let slow = 0;
    run(150, 5, 0, (i) => { if (i > 40 && walk.position.x < 45 && walk.state.velocity.x < 4.5) slow += 1; });
    assert(walk.feet > 3 && slow === 0, `uphill: ${walk.feet.toFixed(1)} m up, ${slow} slow steps`);
    let airborne = 0;
    run(110, -5, 0, () => { if (!walk.state.grounded) airborne += 1; });
    assert(airborne < 3, `downhill: ${airborne} steps in the air`);

    walk.put(-30, 0.05, 30);
    run(10, 0, 0);
    walk.step(0, 0, true);
    let height = 0;
    run(70, 0, 0, () => { height = Math.max(height, walk.feet); });
    assert(height > 1 && height < 1.4 && walk.state.grounded, `jump: ${height.toFixed(2)} m`);
  });
}
