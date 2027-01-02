import * as THREE from 'three';
import { COLLISION } from '../core/physics.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform } from '../core/transform.js';
import { towPoint } from '../vehicles/towing.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { WORLD } from '../worlds/world.js';
import { CARGO } from './places.js';

const SIZE = { long: 6.1, high: 2.55, wide: 2.44 };
/** mass: kg. rope: metres of it, reach: how close the bar must be, snaps: metres beyond its length. near: metres within which they move, away: beyond which they go back. still: m/s below which one counts as set down. */
const RULES = { mass: 2100, friction: 0.5, rope: 0.7, reach: 2.3, snaps: 2, near: 170, away: 320, still: 0.25, stop: 1.2 };
const COLORS = [0x7a3a2c, 0x35566b, 0x6f7044];
const UP = new THREE.Vector3(0, 1, 0);

function buildBox(hex) {
  const g = new GeoBuilder();
  const { long, high, wide } = SIZE;
  const dark = new THREE.Color(hex).multiplyScalar(0.62).getHex();
  g.box(0, -high / 2, 0, long - 0.08, high, wide - 0.08, hex, { bottom: true });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 18; i++) g.box(-long / 2 + 0.34 + i * 0.32, -high / 2 + 0.16, s * (wide / 2 - 0.03), 0.16, high - 0.32, 0.06, hex, { topX: 0.16 });
    for (const y of [-high / 2, high / 2 - 0.15]) g.box(0, y, s * (wide / 2 - 0.05), long, 0.15, 0.12, dark, { bottom: true });
    for (const e of [-1, 1]) g.box(e * (long / 2 - 0.07), -high / 2, s * (wide / 2 - 0.07), 0.15, high, 0.15, dark, { bottom: true });
    for (const z of [-0.72, -0.3, 0.3, 0.72]) g.box(s * (long / 2 - 0.01), -high / 2 + 0.12, z, 0.05, high - 0.24, 0.05, 0x8d9393, { bottom: true });
  }
  return g;
}

/**
 * Three containers at the terminal that can be pushed, and pulled on a short rope by whatever has a boom or a bar. Each has a body of its
 * own; they stand still while nobody is near, and go back when the player is far away or the job begins.
 */
export function createCargo(ctx) {
  const { physics, scene, vehicles, entities, input, events, world } = ctx;
  const { RAPIER } = physics;
  const boxes = CARGO.boxes.map(([x, z, turned], i) => {
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAngularDamping(0.6).setEnabled(false));
    physics.world.createCollider(RAPIER.ColliderDesc.roundCuboid(SIZE.long / 2 - 0.06, SIZE.high / 2 - 0.06, SIZE.wide / 2 - 0.06, 0.06)
      .setMass(RULES.mass).setFriction(RULES.friction).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0).setCollisionGroups(COLLISION.vehicle), body);
    const mesh = new THREE.Mesh(buildBox(COLORS[i]).build(), world.materials.plain);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return { body, mesh, transform: createTransform(), home: { x, z, yaw: Math.PI / 2 + turned }, awake: false, counted: false };
  });
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1), new THREE.MeshLambertMaterial({ color: 0x1b1d1e }));
  cable.visible = false;
  scene.add(cable);
  const state = { /** @type {number | null} index of the one on the rope */ hooked: null, offered: null, truckId: null, end: 1 };
  const tip = new THREE.Vector3(), tipAt = new THREE.Vector3(), eye = new THREE.Vector3();
  let joint = null;
  let placed = 0;

  const putBack = (box) => {
    const { current } = box.transform;
    current.position.set(box.home.x, SIZE.high / 2 - 0.04, box.home.z);
    current.rotation.setFromAxisAngle(UP, box.home.yaw);
    snapTransform(box.transform);
    box.body.setTranslation(current.position, true);
    box.body.setRotation(current.rotation, true);
    box.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    box.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  };
  const eyeOf = (box, end, pose = box.transform.current) => eye.set(end * SIZE.long / 2, -SIZE.high / 2 + 0.45, 0).applyQuaternion(pose.rotation).add(pose.position);
  const tipOf = (truckId, pose) => {
    tip.set(0, ...towPoint(entities.get(truckId, 'vehicle').type));
    return tipAt.copy(tip).applyQuaternion(pose.rotation).add(pose.position);
  };
  const release = () => {
    if (joint) physics.world.removeImpulseJoint(joint, true);
    joint = null;
    state.hooked = state.truckId = null;
  };
  const putAllBack = () => {
    release();
    for (const box of boxes) {
      putBack(box);
      box.counted = false;
    }
  };
  putAllBack();

  /** The bar or boom of the driven truck, close to one end of a container. */
  function look(truckId) {
    let best = RULES.reach;
    state.offered = null;
    const at = tipOf(truckId, entities.get(truckId, 'transform').current);
    for (const [i, box] of boxes.entries()) for (const end of [-1, 1]) {
      const p = eyeOf(box, end);
      const far = Math.hypot(p.x - at.x, p.z - at.z);
      if (far < best && box.awake) [best, state.offered, state.end] = [far, i, end];
    }
  }
  const stop = events.on('run_started', ({ kind }) => kind === 'cargo' && putAllBack());

  const cargo = {
    state, boxes,
    /** How many stand inside the yellow frame, at rest and off the rope. */
    inBay() {
      const { bay } = CARGO;
      let count = 0;
      for (const [i, box] of boxes.entries()) {
        const { x, z } = box.transform.current.position;
        const v = box.body.linvel();
        if (i === state.hooked || Math.abs(x - bay.x) > bay.halfX - 1 || Math.abs(z - bay.z) > bay.halfZ - 1 || Math.hypot(v.x, v.z) > RULES.still) continue;
        count += 1;
        if (!box.counted) {
          box.counted = true;
          const { drivenId } = vehicles;
          if (drivenId !== null && entities.get(drivenId, 'vehicle').type === WORLD.harbour) events.emit('container_set', { position: { x, y: 0, z } });
        }
      }
      return count;
    },
    prompt() {
      if (input.source === 'touch') return '';
      if (state.hooked !== null) return Math.abs(entities.get(state.truckId, 'vehicle').speed) < RULES.stop ? `${input.label('hook')}  Let the container go` : '';
      return state.offered === null ? '' : `${input.label('hook')}  Hook up the container`;
    },
    /** After the tow truck has looked at the same key. */
    fixedUpdate() {
      const { x, z } = ctx.focus.position;
      const away = Math.hypot(x - CARGO.bay.x, z - CARGO.bay.z);
      if (away > RULES.away && boxes[0].moved) {
        putAllBack();
        boxes[0].moved = false;
      }
      for (const box of boxes) {
        const p = box.transform.current.position;
        const awake = away < RULES.near + 90 && world.isSolidAt(p.x, p.z);
        if (awake !== box.awake) box.body.setEnabled(box.awake = awake);
        if (p.y < -4) putBack(box); // over the quay
      }
      const { drivenId } = vehicles;
      if (state.hooked !== null) {
        const box = boxes[state.hooked];
        const truck = entities.get(state.truckId, 'vehicle');
        const gone = drivenId !== state.truckId || !box.awake || truck.placements !== placed || !vehicles.bodyOf(state.truckId);
        if (gone || input.wasPressed('hook') || tipOf(state.truckId, entities.get(state.truckId, 'transform').current).distanceTo(eyeOf(box, state.end)) > RULES.rope + 1.6 + RULES.snaps) release();
        return;
      }
      state.offered = null;
      if (drivenId === null || away > RULES.near) return;
      const vehicle = entities.get(drivenId, 'vehicle');
      if (!towPoint(vehicle.type) || ctx.towing.state.vehicleId !== null || ctx.towing.state.offered !== null || Math.abs(vehicle.speed) > RULES.stop) return;
      look(drivenId);
      if (state.offered === null || !input.wasPressed('hook')) return;
      const box = boxes[state.offered];
      state.hooked = state.offered;
      state.truckId = drivenId;
      placed = vehicle.placements;
      // From the bar straight down to the height of the eye, or the rope would lift.
      const length = Math.max(RULES.rope, tipAt.distanceTo(eyeOf(box, state.end)));
      joint = physics.world.createImpulseJoint(RAPIER.JointData.rope(length, { x: tip.x, y: tip.y, z: tip.z }, { x: state.end * SIZE.long / 2, y: -SIZE.high / 2 + 0.45, z: 0 }), vehicles.bodyOf(drivenId), box.body, true);
      boxes[0].moved = true;
      events.emit('container_hooked', { vehicleId: drivenId, position: { x: eye.x, y: eye.y, z: eye.z } });
    },
    afterStep() {
      for (const box of boxes) {
        shiftTransform(box.transform);
        if (!box.awake) continue;
        const { current } = box.transform;
        current.position.copy(box.body.translation());
        current.rotation.copy(box.body.rotation());
        if (Math.hypot(current.position.x - box.home.x, current.position.z - box.home.z) > 0.5) boxes[0].moved = true;
      }
    },
    update(alpha) {
      const { x, z } = ctx.camera.position;
      const seen = Math.hypot(x - CARGO.bay.x, z - CARGO.bay.z) < 420;
      for (const box of boxes) {
        box.mesh.visible = seen;
        if (!seen) continue;
        interpolateTransform(box.transform, alpha);
        box.mesh.position.copy(box.transform.render.position);
        box.mesh.quaternion.copy(box.transform.render.rotation);
      }
      cable.visible = state.hooked !== null;
      if (!cable.visible) return;
      const from = tipOf(state.truckId, entities.get(state.truckId, 'transform').render);
      const to = eyeOf(boxes[state.hooked], state.end, boxes[state.hooked].transform.render);
      cable.position.copy(from).lerp(to, 0.5);
      cable.scale.z = Math.max(0.1, from.distanceTo(to));
      cable.lookAt(to);
    },
    dispose: stop,
  };
  return cargo;
}
