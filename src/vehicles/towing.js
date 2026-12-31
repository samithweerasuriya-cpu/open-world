import * as THREE from 'three';
import { TOWING } from '../config.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { extend } from '../world/shader-kit.js';
import { BODIES } from './car-models.js';
import { rideHeight } from './car-physics.js';
import { HANDLING } from './handling.js';

const RINGS = 9; // along the cable
const SIDES = 5;

/** Where a hook goes into a car: the middle of its front (end -1) or back (end 1), in its own coordinates. */
export function hookPoint(type, end, out) {
  const { length, hull } = BODIES[type];
  return out.set(0, -hull * TOWING.low, end * (length / 2 - 0.05));
}

/** Where a car pulls from: the tip of its boom, or a bar at its back, which lifts nothing. Undefined for cars that cannot tow. */
export const towPoint = (type) => BODIES[type].boom ?? BODIES[type].hitch;

/** Cable left between a truck and a car whose end is lifted, or that is close behind a bar. */
export const shortestOf = (truck, type) => (BODIES[truck].hitch ? TOWING.bar : rideHeight(truck) + BODIES[truck].boom[0] - (rideHeight(type) - BODIES[type].hull * TOWING.low + TOWING.lift));

/** How far a cable hangs through in its middle. @param {number} far between its ends @param {number} length of it, both in metres */
export const sagOf = (far, length) => Math.min(TOWING.sag, Math.sqrt(Math.max(0, (3 / 8) * far * (length - far))));

/**
 * The winch of the tow truck. A cable from the tip of its boom takes the front or back of a car behind it. Wound in all the way,
 * that end hangs from the boom and the car follows like a trailer. One car at a time, and only while the player drives the truck.
 */
export function createTowing(ctx) {
  const { physics, vehicles, entities, events, world, scene, plan } = ctx;
  const { RAPIER } = physics;
  const state = {
    /** @type {number | null} */ truckId: null,
    /** @type {number | null} the car on the hook */ vehicleId: null,
    end: 0, // -1 front, 1 back
    length: 0, // of the cable
    lifted: false, // that end hangs from the boom
    winding: 0, // -1 in, 1 out, 0 as the winch stands
    /** @type {number | null} the car that could be hooked now */ offered: null,
  };
  let shortest = 0; // cable with this car lifted
  let joint = null;
  let offeredEnd = 0;
  let sinceLook = 0;
  let placed = 0; // both cars' `placements` when they were hooked
  const drag = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false, wet: 0, slow: 0 };
  const tip = new THREE.Vector3(); // of the boom, in the truck's coordinates
  const tipAt = new THREE.Vector3();
  const local = new THREE.Vector3(); // the hook, in the car's coordinates
  const hookAt = new THREE.Vector3();
  const hold = new THREE.Vector3(); // where the lifted end is held, in the truck's coordinates
  const spot = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const turn = new THREE.Quaternion();

  const vehicleOf = (id) => entities.get(id, 'vehicle');
  const poseOf = (id) => entities.get(id, 'transform').current;
  const toWorld = (point, { position, rotation }, out) => out.copy(point).applyQuaternion(rotation).add(position);
  const placements = () => vehicleOf(state.truckId).placements + vehicleOf(state.vehicleId).placements;

  const join = (data) => {
    if (joint) physics.world.removeImpulseJoint(joint, true);
    joint = physics.world.createImpulseJoint(data, vehicles.bodyOf(state.truckId), vehicles.bodyOf(state.vehicleId), true);
  };
  const rope = () => join(RAPIER.JointData.rope(state.length, tip, local));

  /** The car end behind the truck that the hook reaches, if any. */
  const look = (truckId) => {
    state.offered = null;
    let best = TOWING.reach;
    const truck = poseOf(truckId);
    tip.set(0, ...towPoint(vehicleOf(truckId).type));
    toWorld(tip, truck, tipAt);
    ahead.set(0, 0, -1).applyQuaternion(truck.rotation);
    for (const [id, vehicle] of entities.all('vehicle')) {
      if (id === truckId || !vehicle.car || vehicle.occupied || Math.abs(vehicle.speed) > TOWING.still) continue;
      const pose = poseOf(id);
      if (Math.abs(pose.position.x - tipAt.x) > 10 || Math.abs(pose.position.z - tipAt.z) > 10) continue;
      for (const end of [-1, 1]) {
        toWorld(hookPoint(vehicle.type, end, spot), pose, spot).sub(tipAt);
        const far = Math.hypot(spot.x, spot.z);
        const behind = -(spot.x * ahead.x + spot.z * ahead.z);
        if (far >= best || behind < -0.4 || behind < far * TOWING.behind - 0.8 || Math.abs(spot.y) > 4) continue;
        best = far;
        state.offered = id;
        offeredEnd = end;
      }
    }
  };

  const towing = {
    state,
    get truck() {
      return state.truckId ?? (vehicles.drivenId !== null && towPoint(vehicleOf(vehicles.drivenId).type) ? vehicles.drivenId : null);
    },
    /** @returns {boolean} whether there was a car to hook */
    hook(truckId) {
      if (state.vehicleId !== null) return false;
      look(truckId);
      const id = state.offered;
      if (id === null) return false;
      ctx.traffic?.release(id); // it is no longer the traffic's to drive away
      Object.assign(state, { truckId, vehicleId: id, end: offeredEnd, lifted: false, winding: 0, offered: null });
      hookPoint(vehicleOf(id).type, state.end, local);
      toWorld(local, poseOf(id), hookAt);
      shortest = shortestOf(vehicleOf(truckId).type, vehicleOf(id).type);
      state.length = Math.max(shortest, tipAt.distanceTo(hookAt) + 0.1);
      placed = placements();
      vehicles.setDriver(id, drag);
      vehicles.bodyOf(id).wakeUp();
      rope();
      events.emit('car_hooked', { truckId, vehicleId: id, position: { x: hookAt.x, y: hookAt.y, z: hookAt.z } });
      return true;
    },
    /** @param {'player' | 'snapped' | 'gone'} reason */
    release(reason = 'player') {
      const { vehicleId, truckId } = state;
      if (vehicleId === null) return;
      physics.world.removeImpulseJoint(joint, true);
      joint = null;
      Object.assign(state, { truckId: null, vehicleId: null, lifted: false, winding: 0 });
      if (vehicleOf(vehicleId).driver === drag) vehicles.setDriver(vehicleId, null);
      const { x, y, z } = hookAt;
      events.emit('car_unhooked', { truckId, vehicleId, reason, position: { x, y, z } });
    },
    /** What the prompt says, or ''. */
    prompt() {
      const { input } = ctx;
      const truckId = towing.truck;
      if (truckId === null || vehicles.drivenId !== truckId || Math.abs(vehicleOf(truckId).speed) > TOWING.still) return '';
      const touch = input.source === 'touch';
      if (state.vehicleId === null) return state.offered === null ? '' : `${touch ? '' : `${input.label('hook')}  `}Hook up ${vehicles.label(state.offered)}`;
      if (touch) return '';
      const wind = state.lifted ? `${input.label('winch_out')}  Lower` : `${input.label('winch_in')}, ${input.label('winch_out')}  Winch in, out`;
      return `${input.label('hook')}  Unhook    ${wind}`;
    },
    /** Before the cars move: a joint must be gone before either of them loses its body. */
    fixedUpdate(dt) {
      const driven = vehicles.drivenId;
      if (state.vehicleId === null) {
        const truckId = towing.truck;
        if (truckId === null || Math.abs(vehicleOf(truckId).speed) > TOWING.still) {
          state.offered = null;
          return;
        }
        sinceLook += dt;
        if (sinceLook > TOWING.look) {
          sinceLook = 0;
          look(truckId);
        }
        if (ctx.input.wasPressed('hook')) towing.hook(truckId);
        return;
      }
      const { truckId, vehicleId } = state;
      const [truck, car] = [poseOf(truckId), poseOf(vehicleId)];
      if (!vehicles.bodyOf(truckId) || !vehicles.bodyOf(vehicleId) || !world.isSolidAt(car.position.x, car.position.z) || (driven !== truckId && !world.isSolidAt(truck.position.x, truck.position.z))) {
        const hung = state.lifted;
        towing.release('gone');
        if (hung) vehicles.setDown(vehicleId); // or it would wait there with its end in the air
        return;
      }
      if (placements() !== placed || driven === vehicleId) return void towing.release('gone');
      if (driven === truckId && ctx.input.wasPressed('hook')) return void towing.release();

      toWorld(tip, truck, tipAt);
      toWorld(local, car, hookAt);
      const far = tipAt.distanceTo(hookAt);
      if (!state.lifted && far > state.length + TOWING.snaps) return void towing.release('snapped');
      const wish = driven === truckId ? Number(ctx.input.isHeld('winch_out')) - Number(ctx.input.isHeld('winch_in')) : 0;
      state.winding = 0;
      if (state.lifted) {
        // From where the winch had it to straight under the tip.
        spot.set(tip.x, tip.y - (BODIES[vehicleOf(truckId).type].hitch ? 0 : shortest), tip.z).sub(hold);
        const step = TOWING.speed * dt;
        if (spot.length() > 0.001) {
          hold.addScaledVector(spot, Math.min(1, step / spot.length()));
          joint.setAnchor1(hold);
        }
        if (wish > 0) {
          state.lifted = false;
          state.length = shortest + 0.12;
          state.winding = 1;
          rope();
        }
      } else if (wish) {
        // A winch that cannot pull any harder stands still.
        const next = wish < 0 ? Math.max(state.length - TOWING.speed * dt, far - TOWING.strain) : state.length + TOWING.speed * dt;
        const length = Math.max(shortest, Math.min(TOWING.longest, next));
        if (Math.abs(length - state.length) > 1e-5) {
          if (wish < 0 === length < state.length) state.winding = wish;
          state.length = length;
          rope();
        }
        if (wish < 0 && length <= shortest && far < shortest + 0.12) {
          state.lifted = true;
          hold.copy(hookAt).sub(truck.position).applyQuaternion(turn.copy(truck.rotation).invert());
          join(RAPIER.JointData.spherical(hold, local));
        }
      }

      // The car rolls, with its front wheels turned where the cable pulls it. It stands on its brakes while nothing pulls.
      const { type, speed } = vehicleOf(vehicleId);
      const h = HANDLING[type];
      const pulled = state.winding < 0 || state.lifted || Math.abs(vehicleOf(truckId).speed) > 0.2;
      drag.slow = pulled ? TOWING.drag : TOWING.standing;
      drag.offRoad = !plan.terrain.isPaved(car.position.x, car.position.z);
      drag.steer = 0;
      if (!state.lifted && state.end < 0 && far > 1.8) {
        spot.copy(tipAt).sub(hookAt).applyQuaternion(turn.copy(car.rotation).invert());
        const angle = Math.atan2(spot.x, -spot.z) * THREE.MathUtils.RAD2DEG;
        if (Math.abs(speed) > 0.1 && Math.abs(angle) < 100) drag.steer = THREE.MathUtils.clamp(angle / h.steerLow, -1, 1);
      }
    },
    update: () => {},
    draw: () => {},
  };

  // Cable and hook. Without a car the hook hangs from the boom.
  const cable = new THREE.CylinderGeometry(1, 1, 1, SIDES, RINGS - 1, true);
  const points = cable.getAttribute('position');
  const round = Float32Array.from(points.array); // x, z: around it; y: from 0.5 at the boom to -0.5 at the hook
  points.setUsage(THREE.DynamicDrawUsage);
  cable.setAttribute('color', new THREE.BufferAttribute(new Float32Array(points.count * 3).fill(0.09), 3));
  cable.boundingSphere = new THREE.Sphere(new THREE.Vector3(), TOWING.longest + 2);
  const material = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'car-door' });
  const line = new THREE.Mesh(cable, material);
  const hook = new THREE.Mesh(buildHook(), material);
  line.visible = hook.visible = false;
  hook.castShadow = true;
  scene.add(line, hook);
  const [truckOfCity] = [...entities.all('vehicle')].find(([, { type }]) => BODIES[type].boom) ?? [null];
  const start = new THREE.Vector3();
  const stop = new THREE.Vector3();
  let blink = 0;

  /** Each frame, once the cars are where they are drawn. */
  towing.update = (dt) => {
    blink = (blink + dt) % TOWING.blink;
    const id = state.truckId ?? truckOfCity;
    if (id === null) return;
    const { render } = entities.get(id, 'transform');
    const near = render.position.distanceToSquared(ctx.camera.position) < TOWING.seen ** 2;
    line.visible = hook.visible = near;
    if (!near) return;
    tip.set(0, ...towPoint(vehicleOf(id).type));
    toWorld(tip, render, start);
    const hooked = state.vehicleId !== null;
    if (hooked) toWorld(local, entities.get(state.vehicleId, 'transform').render, stop);
    else stop.copy(start).setY(start.y - TOWING.idle);
    const far = start.distanceTo(stop);
    const sag = hooked && !state.lifted ? sagOf(far, state.length) : 0;
    const [dx, dy, dz] = [stop.x - start.x, stop.y - start.y, stop.z - start.z];
    for (let i = 0; i < points.count; i++) {
      const along = 0.5 - round[i * 3 + 1];
      points.setXYZ(i, dx * along + round[i * 3] * TOWING.thick, dy * along - sag * 4 * along * (1 - along) + (hooked ? round[i * 3] * TOWING.thick : 0), dz * along + round[i * 3 + 2] * TOWING.thick);
    }
    points.needsUpdate = true;
    line.position.copy(start);
    line.updateMatrixWorld();
    hook.position.copy(stop);
    hook.rotation.set(0, Math.atan2(dx, dz), 0);
    hook.updateMatrixWorld();
  };
  /** Amber lamps on the roof while a car is on the hook, seen from all sides. */
  towing.draw = () => {
    if (state.vehicleId === null || !BODIES[vehicleOf(state.truckId).type].boom) return;
    const { render } = entities.get(state.truckId, 'transform');
    const { hull, cabin } = BODIES[vehicleOf(state.truckId).type];
    const side = blink < TOWING.blink / 2 ? -1 : 1;
    toWorld(spot.set(side * 0.36, hull / 2 + cabin.height + 0.17, (cabin.t0 + cabin.t1) / 2), render, spot);
    world.lights.addCarGlow(spot.x, spot.y, spot.z, 1.3, 0.62, 0.1, 0.8);
  };
  return towing;
}

function buildHook() {
  const g = new GeoBuilder();
  const [STEEL, RED] = [0x6d7376, 0x8c2f26];
  g.box(0, -0.06, 0, 0.09, 0.13, 0.09, RED, { bottom: true });
  g.box(0, -0.2, 0.03, 0.045, 0.15, 0.045, STEEL, { bottom: true });
  g.box(0, -0.24, -0.02, 0.045, 0.045, 0.14, STEEL, { bottom: true });
  g.box(0, -0.2, -0.07, 0.045, 0.08, 0.04, STEEL, { bottom: true });
  return g.build();
}
