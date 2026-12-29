import * as THREE from 'three';
import { PLAYER } from '../config.js';
import { createPool } from '../core/pool.js';
import { createRng } from '../core/rng.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform, yawOf } from '../core/transform.js';
import { CAR_NAMES } from '../names.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { pointAlong } from '../roads/polyline.js';
import { BODIES } from './car-models.js';
import { createCarBody, driveCar, rideHeight, settledLength } from './car-physics.js';
import { createCarVisuals } from './car-visuals.js';
import { pickShare, WORLD } from '../worlds/world.js';

const TYPES = Object.keys(WORLD.vehicles);
const UP = new THREE.Vector3(0, 1, 0);
const SECOND_RESET_WINDOW = 3;
/** Seconds from dry grip back to a wet road, after a race. */
const WET_AGAIN = 4;

/**
 * How wet the road feels to the tyres, 0 to 1. Races are always driven dry, as best times must not depend on the weather;
 * afterwards the grip goes slowly, not under a car at full speed.
 * @param {number} felt the last value
 */
export function wetFelt(felt, wet, racing, dt) {
  return racing ? 0 : Math.min(wet, felt + dt / WET_AGAIN);
}

/**
 * All cars. A car is always drawn when in range, but only has a physics body while the
 * ground under it has colliders. Bodies come from a pool per type.
 */
export function createVehicleSystem(ctx) {
  const { scene, physics, entities, events, plan, world } = ctx;
  const cars = entities.all('vehicle');
  const byCollider = new Map();
  const pools = Object.fromEntries(TYPES.map((id) => [
    id,
    createPool(() => createCarBody(physics, id), (car) => {
      car.rigid.setEnabled(false);
      car.steer = 0;
    }),
  ]));

  const rng = createRng(plan.seed, 'cars');
  const spots = plan.spawn.cars.map((spot, i) => ({ ...spot, type: TYPES[i] }));
  for (const spot of plan.parking) {
    if (plan.spawn.cars.some((c) => Math.hypot(c.x - spot.x, c.z - spot.z) < 8)) continue;
    spots.push({ ...spot, type: pickShare(WORLD.vehicles, rng.next()) });
  }
  const counts = Object.fromEntries(TYPES.map((id) => [id, spots.filter((s) => s.type === id).length]));
  const visuals = createCarVisuals(scene, counts, world.materials.decals);

  for (const spot of spots) {
    const transform = createTransform();
    const vehicle = {
      type: spot.type, home: spot, car: null, stolen: false, speed: 0, flooded: false,
      slot: visuals.allocate(spot.type, rng.pick(BODIES[spot.type].colors)),
      wheels: {
        previous: { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 },
        current: { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 },
      },
      stale: true,
      placements: 0, // times the game has put it somewhere, so that is not taken for a crash
      driver: null, // controls from something other than the player
    };
    entities.create({ transform, vehicle });
    vehicle.wheels.current.drop.fill(settledLength(spot.type));
    vehicle.wheels.previous.drop.fill(settledLength(spot.type));
    transform.current.position.set(spot.x, rideHeight(spot.type) + (spot.y ?? 0), spot.z);
    transform.current.rotation.setFromAxisAngle(UP, yawOf(spot.dirX, spot.dirZ));
    snapTransform(transform);
  }

  let drivenId = null;
  let hideGlass = false;
  let time = 0;
  let lastReset = -10;
  let heldUntil = 0;
  let stillUntil = 0;
  let wetNow = ctx.weather?.wet ?? 0;
  const wheelView = { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 };
  const forward = new THREE.Vector3();
  const scratch = new THREE.Vector3();

  const transformOf = (id) => entities.get(id, 'transform');

  const activate = (id, vehicle) => {
    const car = pools[vehicle.type].acquire();
    const t = transformOf(id).current;
    vehicle.car = car;
    car.rigid.setEnabled(true);
    car.rigid.setTranslation(t.position, false);
    car.rigid.setRotation(t.rotation, false);
    car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, false);
    car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, false);
    if (id !== drivenId) car.rigid.sleep();
    for (const collider of car.colliders) byCollider.set(collider.handle, id);
  };
  const deactivate = (vehicle) => {
    for (const collider of vehicle.car.colliders) byCollider.delete(collider.handle);
    pools[vehicle.type].release(vehicle.car);
    vehicle.car = null;
    vehicle.speed = 0;
  };

  const touched = new THREE.Vector3();
  physics.onContactForce((a, b, impulse) => {
    const idA = byCollider.get(a);
    const idB = byCollider.get(b);
    for (const [id, other] of [[idA, idB], [idB, idA]]) {
      if (id === undefined || id !== drivenId) continue;
      const { x, y, z } = transformOf(id).current.position;
      events.emit('vehicle_collided', { vehicleId: id, otherId: other ?? null, impulse, position: { x, y, z }, point: physics.contactPoint(a, b, touched) ? { x: touched.x, y: touched.y, z: touched.z } : null });
    }
  });

  const system = {
    get drivenId() {
      return drivenId;
    },
    get activeCount() {
      let n = 0;
      for (const v of cars.values()) if (v.car) n += 1;
      return n;
    },
    created: () => TYPES.reduce((n, id) => n + pools[id].created, 0),
    visuals,
    label: (id) => CAR_NAMES[cars.get(id).type],
    eye: (id) => BODIES[cars.get(id).type].eye,
    /** What driving the last step was like, or null while the car has no body. */
    carOf: (id) => cars.get(id)?.car ?? null,
    bodyOf: (id) => cars.get(id)?.car?.rigid ?? null,

    /** Closest car whose body is within reach of a point. */
    nearest(point) {
      let best = null;
      for (const [id, vehicle] of cars) {
        if (!vehicle.car) continue;
        const { position, rotation } = transformOf(id).current;
        if (Math.abs(position.x - point.x) > 6 || Math.abs(position.z - point.z) > 6) continue;
        scratch.copy(point).sub(position).applyQuaternion(rotation.clone().invert());
        const body = BODIES[vehicle.type];
        const distance = Math.hypot(
          Math.max(0, Math.abs(scratch.x) - body.width / 2),
          Math.max(0, Math.abs(scratch.y) - 1.5),
          Math.max(0, Math.abs(scratch.z) - body.length / 2),
        );
        if (distance < PLAYER.enterReach && (!best || distance < best.distance)) best = { id, distance };
      }
      return best?.id ?? null;
    },

    /** @param {number} hold seconds the throttle stays off while the driver sits down */
    enter(id, driverId, hold = 0) {
      heldUntil = time + hold;
      const vehicle = cars.get(id);
      drivenId = id;
      vehicle.car.rigid.wakeUp();
      const { x, y, z } = transformOf(id).current.position;
      const payload = { vehicleId: id, driverId, position: { x, y, z } };
      events.emit('vehicle_entered', payload);
      if (!vehicle.stolen) {
        vehicle.stolen = true;
        events.emit('vehicle_stolen', payload);
      }
    },
    /** Keep the player's car on its brakes, for a race countdown. */
    holdStill(seconds) {
      stillUntil = time + seconds;
    },
    /** Give a car its body now. The ground under it must already be solid. */
    ensureBody(id) {
      const vehicle = cars.get(id);
      if (!vehicle.car) activate(id, vehicle);
    },
    exit(driverId) {
      const { x, y, z } = transformOf(drivenId).current.position;
      events.emit('vehicle_exited', { vehicleId: drivenId, driverId, position: { x, y, z } });
      cars.get(drivenId).stale = true;
      drivenId = null;
    },

    /** Put a car somewhere, upright and at rest. */
    placeCar(id, x, y, z, yaw) {
      const vehicle = cars.get(id);
      const t = transformOf(id);
      t.current.position.set(x, y, z);
      t.current.rotation.setFromAxisAngle(UP, yaw);
      snapTransform(t);
      vehicle.stale = true;
      vehicle.placements += 1;
      if (!vehicle.car) return;
      vehicle.car.rigid.setTranslation(t.current.position, true);
      vehicle.car.rigid.setRotation(t.current.rotation, true);
      vehicle.car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
      vehicle.car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
      vehicle.car.steer = 0;
    },
    /** Set a car down on the closest lane, clear of other cars. */
    returnToRoad(id) {
      const { x, z } = transformOf(id).current.position;
      const lane = nearestLanePoint(plan.network.graph, x, z);
      const isClear = (px, pz) => [...cars.keys()].every((other) => {
        const p = transformOf(other).current.position;
        return other === id || Math.hypot(p.x - px, p.z - pz) > 5.5;
      });
      let spot = pointAlong(lane.edge, lane.along);
      for (let step = 0; step < 20; step++) {
        const offset = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 4;
        const other = pointAlong(lane.edge, Math.max(0, Math.min(lane.edge.length, lane.along + offset)));
        if (isClear(other.x, other.z)) {
          spot = other;
          break;
        }
      }
      world.preload(spot.x, spot.z);
      system.placeCar(id, spot.x, rideHeight(cars.get(id).type) + 0.15, spot.z, yawOf(spot.dirX, spot.dirZ));
    },
    returnHome(id) {
      ctx.damage?.mend(id);
      const { type, home } = cars.get(id);
      system.placeCar(id, home.x, rideHeight(type) + (home.y ?? 0), home.z, yawOf(home.dirX, home.dirZ));
    },
    isFlipped(id) {
      return scratch.copy(UP).applyQuaternion(transformOf(id).current.rotation).y < 0.35;
    },
    /** R: upright where it is; again within three seconds: back to the nearest road. */
    reset(id) {
      if (time - lastReset < SECOND_RESET_WINDOW) {
        lastReset = -10;
        system.returnToRoad(id);
        ctx.damage?.mend(id);
        return 'road';
      }
      lastReset = time;
      const { position, rotation } = transformOf(id).current;
      forward.set(0, 0, -1).applyQuaternion(rotation);
      const vertical = Math.hypot(forward.x, forward.z) < 0.2;
      const yaw = vertical ? 0 : yawOf(forward.x, forward.z);
      const ground = physics.groundBelow(position.x, position.y + 1.2, position.z) ?? plan.terrain.height(position.x, position.z);
      system.placeCar(id, position.x, ground + rideHeight(cars.get(id).type) + 0.35, position.z, yaw);
      return 'upright';
    },
    /** Hand a car to other controls; null parks it again. */
    setDriver(id, controls) {
      const vehicle = cars.get(id);
      vehicle.driver = controls;
      if (controls) vehicle.car?.rigid.wakeUp();
    },
    setInteriorView(on) {
      if (hideGlass === on) return;
      hideGlass = on;
      if (drivenId !== null) cars.get(drivenId).stale = true;
    },

    fixedUpdate(dt) {
      time += dt;
      wetNow = wetFelt(wetNow, ctx.weather?.wet ?? 0, Boolean(ctx.race?.active || ctx.runs?.active), dt);
      for (const [id, vehicle] of cars) {
        const { x, z } = transformOf(id).current.position;
        const solid = world.isSolidAt(x, z);
        if (solid && !vehicle.car) activate(id, vehicle);
        else if (!solid && vehicle.car && id !== drivenId) deactivate(vehicle);
        const { car } = vehicle;
        if (!car) continue;
        if (id !== drivenId && car.rigid.isSleeping()) {
          vehicle.speed = 0;
          continue;
        }
        shiftTransform(transformOf(id));
        copyWheels(vehicle.wheels.current, vehicle.wheels.previous);
        vehicle.speed = driveCar(car, id === drivenId ? controlsFor(vehicle, x, z) : vehicle.driver);
      }
    },
    /** Read results back after the physics step. */
    afterStep() {
      for (const [id, vehicle] of cars) {
        const { car } = vehicle;
        if (!car || (id !== drivenId && car.rigid.isSleeping())) continue;
        const { position, rotation } = transformOf(id).current;
        position.copy(car.rigid.translation(position));
        const q = car.rigid.rotation(rotation);
        rotation.set(q.x, q.y, q.z, q.w);
        const { drop, spin } = vehicle.wheels.current;
        for (let i = 0; i < 4; i++) {
          drop[i] = car.controller.wheelSuspensionLength(i) ?? settledLength(vehicle.type);
          spin[i] = car.controller.wheelRotation(i) ?? 0;
        }
        vehicle.wheels.current.steer = car.steer;
        vehicle.stale = true;
      }
    },
    update(dt, alpha) {
      for (const [id, vehicle] of cars) {
        if (!vehicle.stale) continue;
        const t = transformOf(id);
        interpolateTransform(t, alpha);
        const { previous: a, current: b } = vehicle.wheels;
        for (let i = 0; i < 4; i++) {
          wheelView.drop[i] = a.drop[i] + (b.drop[i] - a.drop[i]) * alpha;
          wheelView.spin[i] = a.spin[i] + (b.spin[i] - a.spin[i]) * alpha;
        }
        wheelView.steer = a.steer + (b.steer - a.steer) * alpha;
        visuals.place(vehicle.slot, t.render, wheelView, hideGlass && id === drivenId);
        // Keep refreshing while moving; one last pass at rest leaves it exact.
        const moving = vehicle.car && (id === drivenId || !vehicle.car.rigid.isSleeping());
        if (!moving) {
          snapTransform(t);
          visuals.place(vehicle.slot, t.render, b, false);
          vehicle.stale = false;
        }
      }
    },
    /** Once the camera has moved: decide which cars to draw, and how. */
    draw: () => visuals.flush(ctx.camera),
  };

  const controls = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false, wet: 0 };
  function controlsFor(vehicle, x, z) {
    const still = time < stillUntil;
    controls.throttle = still || time < heldUntil ? 0 : ctx.input.axis('back', 'forward');
    controls.steer = ctx.input.axis('left', 'right');
    controls.handbrake = still || ctx.input.isHeld('jump');
    controls.offRoad = !plan.terrain.isPaved(x, z);
    controls.flooded = vehicle.flooded;
    controls.wet = wetNow;
    return controls;
  }
  return system;
}

function copyWheels(from, to) {
  for (let i = 0; i < 4; i++) {
    to.drop[i] = from.drop[i];
    to.spin[i] = from.spin[i];
  }
  to.steer = from.steer;
}
