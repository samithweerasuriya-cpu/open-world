import * as THREE from 'three';
import { BOARDING, INDOORS, PLAYER, STAMINA, THROWN } from '../config.js';
import { COLLISION, IDENTITY_ROTATION } from '../core/physics.js';
import { createTransform, damp, interpolateTransform, shiftTransform, snapTransform } from '../core/transform.js';
import { BODIES } from '../vehicles/car-models.js';
import { createBlobGeometry } from '../world/props.js';
import { BOARDING_HOLD, createBoarding } from './boarding.js';
import { createCharacter } from './character/character.js';
import { tipOf } from './character/pose.js';
import { createFall } from './fall.js';
import { createHealth } from './health.js';
import { createStamina } from './stamina.js';
import { MOTORBOAT } from '../boats/boat-spec.js';
import { createWalker } from './walker.js';

const CENTRE = PLAYER.halfHeight + PLAYER.radius; // capsule centre above the feet
const UP = new THREE.Vector3(0, 1, 0);

/** On-foot movement, and getting in and out of cars. */
export function createPlayerSystem(ctx) {
  const { physics, entities, plan, input, vehicles } = ctx;
  const { RAPIER, world } = physics;
  const transform = createTransform();
  const player = { vehicleId: null, grounded: false, velocity: new THREE.Vector3(), yaw: plan.spawn.player.yaw, placements: 0, aboard: false };
  const stamina = createStamina();
  const health = createHealth((hit) => ctx.events.emit('player_damaged', { playerId: id, ...hit }));
  const id = entities.create({ transform, player, health, stamina });

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(PLAYER.halfHeight, PLAYER.radius).setCollisionGroups(COLLISION.player).setFriction(0),
    body,
  );
  const walker = createWalker(physics, collider);

  const character = createCharacter();
  const { root } = character;
  ctx.scene.add(root);
  ctx.people.dress(character, ctx.people.player);
  const shade = new THREE.Mesh(createBlobGeometry(), ctx.world.materials.decals);
  shade.scale.setScalar(0.47);
  shade.layers.enable(INDOORS);
  ctx.scene.add(shade);
  const boarding = createBoarding();
  const fall = createFall();
  const feet = new THREE.Vector3();
  const motion = { speed: 0, grounded: true, rise: 0, seated: 0, crouch: 0, steer: 0, turn: 0, tired: 0, groundAt: null, limbs: null };
  const groundAt = (x, y, z) => physics.groundBelow(x, y + 0.45, z, 0.9);
  let lastVehicle = null; // still needed while climbing out
  const wish = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const capsule = new RAPIER.Capsule(PLAYER.halfHeight, PLAYER.radius * 0.95);
  const slim = new RAPIER.Capsule(PLAYER.halfHeight, PLAYER.radius * 0.7);
  let renderYaw = player.yaw;

  const teleport = (x, feetY, z) => {
    transform.current.position.set(x, feetY + CENTRE, z);
    snapTransform(transform);
    body.setTranslation(transform.current.position, true);
    body.setNextKinematicTranslation(transform.current.position);
    player.velocity.set(0, 0, 0);
    player.placements += 1;
    if (player.aboard) body.setEnabled(true);
    player.aboard = false;
    boarding.cancel(vehicles.visuals);
    fall.end();
  };

  const findExit = () => {
    const vehicle = entities.get(player.vehicleId, 'vehicle');
    const { position, rotation } = entities.get(player.vehicleId, 'transform').current;
    const { width, length } = BODIES[vehicle.type];
    const side = width / 2 + PLAYER.radius + 0.25;
    const end = length / 2 + PLAYER.radius + 0.3;
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
    const yaw = Math.atan2(-ahead.x, -ahead.z);
    for (const [x, z] of [[-side, 0], [side, 0], [0, end], [0, -end]]) {
      spot.set(x, 0, z).applyAxisAngle(UP, yaw).add(position);
      const ground = physics.groundBelow(spot.x, position.y + 0.8, spot.z, 6);
      if (ground === null) continue;
      spot.y = ground + CENTRE + 0.06;
      const blocked = world.intersectionWithShape(spot, IDENTITY_ROTATION, capsule, undefined, COLLISION.castBody);
      if (!blocked) return { x: spot.x, y: ground + 0.05, z: spot.z };
    }
    return { x: position.x, y: position.y + 1.3, z: position.z }; // boxed in: climb out on top
  };

  /** Room for a door to open and for somebody beside it. */
  const doorFree = (vehicle, { position, rotation }, side) => {
    const { width, hull, clearance, cabin } = BODIES[vehicle.type];
    spot.set(side * (width / 2 + BOARDING.away), CENTRE + 0.1 - hull / 2 - clearance, cabin.z0 + BOARDING.behindHinge).applyQuaternion(rotation).add(position);
    return !world.intersectionWithShape(spot, IDENTITY_ROTATION, slim, undefined, COLLISION.castBody);
  };

  const system = {
    id,
    state: player,
    transform,
    collider,
    character,
    /** Metres from the middle of the player down to the feet. */
    feet: CENTRE,
    /** Getting in or out of a car right now. */
    get boarding() {
      return boarding.active;
    },
    /** What the climbing in or out looks like now; its `opened` and `shut` count what the door does. */
    get climbing() {
      return boarding.view;
    },
    /** Behind the wheel, the climbing in done. */
    get seated() {
      return player.vehicleId !== null && (!boarding.active || boarding.view.seated === 1);
    },
    teleport,
    /** Knocked aside, off the feet for a moment. */
    shove(x, y, z) {
      player.velocity.x += x;
      player.velocity.y = Math.max(player.velocity.y, y);
      player.velocity.z += z;
      player.grounded = false;
    },
    /** Off a motorbike, over its bars or down its side, and on the ground for a moment. @param {{ x: number, z: number }} v m/s it had */
    thrown(v) {
      const { position, rotation } = entities.get(player.vehicleId, 'transform').current;
      const exit = findExit();
      spot.set(position.x, position.y + THROWN.above, position.z);
      const over = !world.intersectionWithShape(spot, IDENTITY_ROTATION, slim, undefined, COLLISION.castSolid, undefined, vehicles.bodyOf(player.vehicleId)) ? { x: spot.x, y: spot.y - CENTRE, z: spot.z } : exit;
      const bike = vehicles.bodyOf(player.vehicleId);
      const ahead = new THREE.Vector3(0, 0, -THROWN.tips).applyQuaternion(rotation);
      bike?.setAngvel({ x: ahead.x, y: 1, z: ahead.z }, true); // it falls on its side
      vehicles.exit(id);
      player.vehicleId = null;
      body.setEnabled(true);
      teleport(over.x, over.y, over.z);
      const pace = Math.hypot(v.x, v.z);
      const kept = Math.min(THROWN.fastest, pace * THROWN.share) / Math.max(pace, 0.1);
      player.velocity.set(v.x * kept, THROWN.up, v.z * kept);
      player.grounded = false;
      player.yaw = renderYaw = pace > 1 ? Math.atan2(-v.x, -v.z) : ctx.cameraRig.yaw;
      fall.begin();
    },
    /** Into the motorboat, which carries the player from then on, until a teleport. */
    board() {
      boarding.cancel(vehicles.visuals);
      fall.end();
      player.aboard = true;
      player.grounded = false;
      body.setEnabled(false);
    },
    /** Lying on the ground, or on the way there or up again. */
    get fallen() {
      return fall.active;
    },
    /** Turn on the spot, at once. */
    face(yaw) {
      player.yaw = renderYaw = yaw;
    },
    /** @param {number} hold seconds before the throttle answers */
    enterCar(vehicleId, hold = 0) {
      boarding.cancel(vehicles.visuals);
      if (hold) {
        feet.copy(transform.current.position).y -= CENTRE;
        boarding.setHips(character.body.hips);
        const { current } = entities.get(vehicleId, 'transform');
        const vehicle = entities.get(vehicleId, 'vehicle');
        boarding.enter(vehicle, current, feet, renderYaw, [-1, 1].map((side) => doorFree(vehicle, current, side)));
      }
      lastVehicle = vehicleId;
      player.vehicleId = vehicleId;
      body.setEnabled(false);
      vehicles.enter(vehicleId, id, hold);
    },
    exitCar() {
      const exit = findExit();
      const vehicleId = player.vehicleId;
      vehicles.exit(id);
      player.vehicleId = null;
      body.setEnabled(true);
      teleport(exit.x, exit.y, exit.z);
      player.yaw = renderYaw = ctx.cameraRig.yaw;
      const { current } = entities.get(vehicleId, 'transform');
      boarding.exit(entities.get(vehicleId, 'vehicle'), current, feet.set(exit.x, exit.y, exit.z), player.yaw);
    },

    fixedUpdate(dt) {
      shiftTransform(transform);
      if (fall.active) {
        const slows = player.grounded ? Math.exp(-THROWN.drag * dt) : 1;
        wish.set(player.velocity.x * slows, 0, player.velocity.z * slows);
        const { position } = transform.current;
        walker.step(player, position, wish, false, dt);
        body.setNextKinematicTranslation(position);
        fall.step(dt, player.grounded);
        input.rest();
        return;
      }
      if (input.wasPressed('interact')) {
        if (player.vehicleId !== null) system.exitCar();
        else if (ctx.boats?.interact()) input.rest();
        else {
          const nearby = ctx.garage?.inside ? null : vehicles.nearest(transform.current.position);
          if (nearby !== null) system.enterCar(nearby, BOARDING_HOLD);
          else ctx.garage?.act();
        }
      }
      if (player.vehicleId !== null || player.aboard) {
        stamina.update(false, dt);
        input.rest();
        return;
      }

      const yaw = ctx.cameraRig.yaw;
      const ahead = input.axis('back', 'forward');
      const side = input.axis('left', 'right');
      wish.set(side, 0, -ahead);
      const moving = wish.lengthSq() > 0;
      if (!moving) input.rest();
      const share = Math.min(1, wish.length()); // a stick can be pushed halfway
      const sprinting = moving && input.isHeld('sprint');
      const sprintSpeed = stamina.update(sprinting, dt);
      if (moving) {
        wish.normalize().applyAxisAngle(UP, yaw);
        player.yaw = Math.atan2(-wish.x, -wish.z);
        wish.multiplyScalar(ctx.boats?.state.swimming > 0 ? MOTORBOAT.swim.speed * share : sprinting ? sprintSpeed : PLAYER.walkSpeed * share);
      }
      const { position } = transform.current;
      if (walker.step(player, position, wish, input.wasPressed('jump'), dt)) stamina.use(STAMINA.jump);
      for (let i = walker.controller.numComputedCollisions() - 1; i >= 0; i--) {
        const touched = walker.controller.computedCollision(i)?.collider;
        if (touched) ctx.world.propBodies.push(touched.handle, wish);
      }
      const afloat = ctx.boats?.afloat(position.x, position.z);
      if (afloat != null) {
        position.y = afloat + CENTRE;
        player.velocity.y = 0;
        player.grounded = false;
      }
      body.setNextKinematicTranslation(position);
    },

    update(dt, alpha) {
      interpolateTransform(transform, alpha);
      const driving = player.vehicleId !== null;
      root.visible = !ctx.cameraRig.hidesPlayer;
      shade.visible = root.visible && !driving && !player.aboard && player.grounded;
      feet.copy(transform.render.position).y -= CENTRE;
      let turn = (player.yaw - renderYaw) % (Math.PI * 2);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      renderYaw += turn * damp(14, dt);

      motion.speed = driving ? 0 : Math.hypot(player.velocity.x, player.velocity.z);
      motion.grounded = driving || player.grounded;
      motion.rise = player.velocity.y;
      motion.turn = turn;
      motion.tired = 1 - Math.min(1, stamina.value / 0.6);
      motion.groundAt = driving || boarding.active ? null : groundAt;
      motion.seated = motion.crouch = motion.bend = motion.steer = 0;
      motion.limbs = null;
      motion.falls = fall.down;
      motion.fallsTo = -1;
      if (fall.active) motion.speed = 0;
      if (player.aboard) {
        const { render } = ctx.boats.transform;
        root.quaternion.copy(render.rotation);
        root.position.set(0, -character.body.hips, 0).applyQuaternion(render.rotation).add(feet.copy(transform.render.position));
        motion.seated = 1;
        motion.bend = BOARDING.atWheel;
        motion.speed = 0;
        motion.grounded = true;
        motion.groundAt = null;
        motion.limbs = ctx.boats.limbs;
      } else if (driving || boarding.active) {
        const vehicle = entities.get(lastVehicle, 'vehicle');
        const { render } = entities.get(lastVehicle, 'transform');
        interpolateTransform(entities.get(lastVehicle, 'transform'), alpha);
        const steer = -vehicle.wheels.current.steer * 1.6;
        if (boarding.active) boarding.update(dt, root, vehicle.type, render, vehicles.visuals, feet, renderYaw, steer);
        else {
          boarding.setHips(character.body.hips);
          boarding.sit(root, vehicle.type, render, steer);
        }
        motion.limbs = boarding.active || driving ? boarding.view.limbs : null;
        motion.seated = boarding.view.seated;
        motion.crouch = boarding.view.crouch;
        motion.bend = boarding.view.bend;
        motion.speed = Math.max(motion.speed, boarding.view.speed);
        motion.steer = vehicle.wheels.current.steer * 1.6;
      } else {
        root.position.copy(feet);
        const flat = tipOf(fall.down);
        root.rotation.set(-flat * 1.5, renderYaw, 0, 'YXZ');
        root.position.y += flat * 0.13;
      }
      shade.position.copy(root.position).y += 0.012;
      character.update(dt, motion, root.position.distanceTo(ctx.camera.position));
    },
  };

  teleport(plan.spawn.player.x, 0.2, plan.spawn.player.z);
  return system;
}
