import * as THREE from 'three';
import { CHUNK_SIZE, OWNING, PLAYER, POLICE, SAFETY, TRAFFIC } from '../config.js';
import { createPool } from '../core/pool.js';
import { createRng } from '../core/rng.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform, yawOf } from '../core/transform.js';
import { CAR_NAMES } from '../names.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { pointAlong } from '../roads/polyline.js';
import { BODIES } from './car-models.js';
import { createEngine } from './engine.js';
import { createCarBody, driveCar, restoreCarBody, rideHeight, setRide, settledLength } from './car-physics.js';
import { coverCar } from './canvas-cover.js';
import { createCarVisuals } from './car-visuals.js';
import { wearOf } from './damage.js';
import { HANDLING } from './handling.js';
import { distanceToEdge } from '../world/polygon.js';
import { pickShare, WORLD } from '../worlds/world.js';

const TYPES = [...Object.keys(WORLD.vehicles), WORLD.workhorse, WORLD.patrol, ...Object.keys(WORLD.rare), ...WORLD.specials, WORLD.bike.type];
const UP = new THREE.Vector3(0, 1, 0);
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

/** A level place in the wasteland, away from walls and roads. @returns {{ x: number, y: number, z: number, dirX: number, dirZ: number } | null} */
export function wildSpot(plan, rng) {
  if (!plan.network?.outerRects?.length) return null; // the small cities of the tests
  const { cityRect, outerRects } = plan.network;
  const { terrain } = plan;
  const things = [...plan.chunks.values()].flatMap(({ structures, props }) => [...structures.map((s) => ({ x: s.x, z: s.z, room: Math.max(s.sx, s.sz ?? 0) + 3 })), ...props.map(({ x, z }) => ({ x, z, room: 3.4 }))]);
  const far = Math.max(...outerRects.map((r) => r.x0));
  for (let tries = 0; tries < 600; tries++) {
    const x = rng.range(cityRect.x1 + 24, far - 14);
    const z = rng.range(cityRect.z0 + 40, cityRect.z1 - 40);
    const y = terrain.height(x, z);
    const slope = Math.max(...[[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dz]) => Math.abs(terrain.height(x + dx, z + dz) - y)));
    if (slope > 0.22 || terrain.isPaved(x, z) || things.some((t) => Math.abs(t.x - x) < t.room && Math.abs(t.z - z) < t.room)) continue;
    return { x, y: y + 0.12, z, dirX: 0, dirZ: rng.chance(0.5) ? 1 : -1 };
  }
  return null;
}

/**
 * All cars. A car is always drawn when in range, but only has a physics body while the
 * ground under it has colliders. Bodies come from a pool per type.
 */
export function createVehicleSystem(ctx) {
  const { scene, physics, entities, events, plan, world } = ctx;
  const cars = entities.all('vehicle');
  // Keep the original physics order across unloads. Reinserting a parked car
  // at the end of a Map can change contact resolution on a later lap.
  const orderedIds = [];
  const byCollider = new Map();
  const pools = Object.fromEntries(TYPES.map((id) => [
    id,
    createPool(() => createCarBody(physics, id), (car) => {
      car.rigid.setEnabled(false);
      restoreCarBody(car);
    }),
  ]));

  const rng = createRng(plan.seed, 'cars');
  const spots = plan.spawn.cars.map((spot, i) => ({ ...spot, type: TYPES[i] }));
  for (const spot of plan.parking) {
    if (plan.spawn.cars.some((c) => Math.hypot(c.x - spot.x, c.z - spot.z) < 8)) continue;
    spots.push({ ...spot, type: pickShare(WORLD.vehicles, rng.next()) });
  }
  // The kerb place nearest to the start holds the tow truck in place of another car, but not one along the race: it is wider.
  const [first] = plan.spawn.cars;
  const away = (spot) => Math.hypot(spot.x - first.x, spot.z - first.z);
  const kerb = spots.slice(plan.spawn.cars.length).filter((spot) => spot.y === undefined && !(ctx.course && distanceToEdge(ctx.course.points, spot.x, spot.z) < 16));
  if (kerb.length) kerb.reduce((best, spot) => (away(spot) < away(best) ? spot : best)).type = WORLD.workhorse;
  // Cars for the traffic, kept out of sight until it needs them. Their own random stream: parked cars stay as they were.
  const extra = createRng(plan.seed, 'traffic-cars');
  const spare = Array.from({ length: TRAFFIC.most }, (_, i) => ({ x: 0, z: 5000 + i * 10, dirX: 0, dirZ: 1, type: pickShare(WORLD.vehicles, extra.next()), spare: true }));
  // Those of the police come last, so that every other car keeps its number.
  for (let i = 0; i < POLICE.cars; i++) spare.push({ x: 0, z: 5000 + (TRAFFIC.most + i) * 10, dirX: 0, dirZ: 1, type: WORLD.patrol, spare: true });
  // Rare cars take the place of others, by a stream of their own: every other car stays as it was. Not where a car starts or the Haul Job fetches one.
  const rare = createRng(plan.seed, 'rare-cars');
  const kept = new Set((ctx.haulCars ?? []).map(({ x, z }) => `${x},${z}`));
  for (const spot of [...spots.slice(plan.spawn.cars.length), ...spare]) {
    const roll = rare.next();
    if (!Object.hasOwn(WORLD.vehicles, spot.type) || kept.has(`${spot.x},${spot.z}`)) continue;
    let sum = 0;
    const type = Object.keys(WORLD.rare).find((id) => roll < (sum += WORLD.rare[id]));
    if (type) spot.type = type;
  }
  // The specials: one of each, at the kerb but far from the start and from each other, where no race passes; not beside another long one.
  const alone = createRng(plan.seed, 'specials');
  for (const type of WORLD.specials) {
    if (BODIES[type].cage || BODIES[type].open || type === WORLD.harbour) continue; // see below
    const free = kerb.filter((spot) => Object.hasOwn(WORLD.vehicles, spot.type) && !kept.has(`${spot.x},${spot.z}`) && away(spot) > 220
      && !spots.some((other) => WORLD.specials.includes(other.type) && Math.hypot(other.x - spot.x, other.z - spot.z) < 150));
    const roll = alone.next();
    if (free.length) free[Math.floor(roll * free.length)].type = type;
  }
  // Motorbikes in place of a few more parked cars, by a stream of their own as well.
  const twoWheels = createRng(plan.seed, 'bikes');
  for (let i = 0; i < WORLD.bike.count; i++) {
    const free = kerb.filter((spot) => Object.hasOwn(WORLD.vehicles, spot.type) && !kept.has(`${spot.x},${spot.z}`));
    const roll = twoWheels.next();
    if (free.length) free[Math.floor(roll * free.length)].type = WORLD.bike.type;
  }
  spots.push(...spare);
  // The one in the wasteland takes nobody's place, and comes last: every other car keeps its number.
  for (const type of WORLD.specials.filter((id) => BODIES[id].cage)) {
    const wild = wildSpot(plan, createRng(plan.seed, `wild-${type}`));
    if (wild) spots.push({ ...wild, type });
  }
  if (ctx.east) {
    spots.push({ x: 578, z: -310, dirX: 1, dirZ: 0, type: 'roadster', covered: true });
    const rural = createRng(plan.seed, 'farm-cars');
    for (const [x, z] of [[597, -338], [598, -330], [1312, -422], [1323, -422], [697, ctx.east.z + 38], [971, 542]]) {
      spots.push({ x, z, dirX: 0, dirZ: 1, type: pickShare(WORLD.vehicles, rural.next()) });
    }
  }
  if (ctx.harbour) spots.push({ ...ctx.harbour, type: WORLD.harbour });
  const counts = Object.fromEntries(TYPES.map((id) => [id, spots.filter((s) => s.type === id).length + (id === WORLD.patrol ? 0 : OWNING.save.cars)]));
  const visuals = createCarVisuals(scene, counts, world.materials.decals);

  const spareIds = [];
  const tipped = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  const add = (spot, color, id = entities.create()) => {
    const transform = createTransform();
    const vehicle = {
      needsRepair: Boolean(spot.covered), type: spot.type, home: spot, car: null, stolen: false, speed: 0, flooded: false,
      slot: visuals.allocate(spot.type, color, id - 1),
      wheels: {
        previous: { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 },
        current: { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 },
      },
      stale: true,
      unsettled: false, // not at rest: set down a little above a road, or on a flat tyre that is whole again
      placements: 0, // times the game has put it somewhere, so that is not taken for a crash
      driver: null, // controls from something other than the player
      guided: false, // moved along its way by the traffic, without a body
      occupied: false, // somebody of the traffic sits at the wheel
      siren: false, // of a police car: sounds, and its roof lights turn
      ride: 0, // -1 low, 1 high, of a car whose height can be set
      away: false, // a special of the city, while the player owns one
      owned: null, // key in the ledger of a car that belongs to the player
    };
    entities.add(id, 'transform', transform);
    entities.add(id, 'vehicle', vehicle);
    let at = orderedIds.length;
    while (at && orderedIds[at - 1] > id) at--;
    orderedIds.splice(at, 0, id);
    if (spot.spare) {
      vehicle.guided = true;
      visuals.setHidden(vehicle.slot, true);
    }
    vehicle.wheels.current.drop.fill(settledLength(spot.type));
    vehicle.wheels.previous.drop.fill(settledLength(spot.type));
    transform.current.position.set(spot.x, rideHeight(spot.type) + (spot.y ?? 0), spot.z);
    transform.current.rotation.setFromAxisAngle(UP, yawOf(spot.dirX, spot.dirZ));
    if (HANDLING[spot.type].lean) transform.current.rotation.multiply(tipped.setFromAxisAngle(forward.set(0, 0, -1), -HANDLING[spot.type].lean.stand)); // on its stand
    snapTransform(transform);
    return id;
  };
  const specials = [];
  // Reserve numbers and colours in city order. Only occupied cells need live components.
  const parked = new Map();
  const live = new Map();
  const cell = (v) => Math.floor(v / CHUNK_SIZE);
  const key = (x, z) => x * 4096 + z;
  for (const [i, spot] of spots.entries()) {
    const color = rng.pick(BODIES[spot.type].colors);
    if (ctx.focus?.position && i >= plan.spawn.cars.length && !spot.spare && spot.type !== WORLD.workhorse
        && !WORLD.specials.includes(spot.type) && !kept.has(spot.x + ',' + spot.z)) {
      const k = key(cell(spot.x), cell(spot.z));
      if (!parked.has(k)) parked.set(k, []);
      parked.get(k).push({ spot, color, id: entities.create() });
      continue;
    }
    const id = add(spot, color);
    if (spot.spare) spareIds.push(id);
    if (WORLD.specials.includes(spot.type)) specials.push(id);
  }

  const barn = specials.find((id) => cars.get(id).needsRepair);
  const cover = barn && coverCar(ctx, barn);
  let drivenId = null;
  let lastCar = null;
  let lastX = Infinity, lastZ = Infinity, lastRange = 0;
  const protectedCar = (id) => id === drivenId || id === lastCar || id === ctx.towing?.state.vehicleId
    || id === ctx.towing?.state.truckId || id === ctx.leftCar?.vehicleId || id === ctx.race?.vehicleId
    || id === ctx.runs?.vehicleId || id === ctx.runs?.carId;
  function loadParked(entry) {
    const { id, spot, color, pose } = entry;
    if (live.has(id)) return id;
    add(spot, color, id);
    if (pose) {
      const t = transformOf(id);
      t.current.position.set(pose.x, pose.y, pose.z);
      t.current.rotation.copy(pose.rotation);
      snapTransform(t);
      cars.get(id).stolen = pose.stolen;
      if (entry.wear) ctx.damage.restore(id, entry.wear);
    }
    live.set(id, entry);
    return id;
  }
  function stream() {
    if (!ctx.focus) return;
    const { x, z } = ctx.focus.position;
    const reach = Math.max(300, ctx.quality?.viewDistance ?? 380) + 48;
    if (Math.abs(x - lastX) + Math.abs(z - lastZ) < 24 && lastRange === reach) return;
    lastX = x;
    lastZ = z;
    lastRange = reach;
    for (const [id, entry] of live) {
      const v = cars.get(id);
      if (v.car || v.driver || v.owned || protectedCar(id)) continue;
      const p = transformOf(id).current.position;
      if (Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) < reach + 64) continue;
      const spot = entry.pose ?? entry.spot;
      if (cell(spot.x) !== cell(p.x) || cell(spot.z) !== cell(p.z)) {
        const list = parked.get(key(cell(spot.x), cell(spot.z)));
        list.splice(list.indexOf(entry), 1);
        const k = key(cell(p.x), cell(p.z));
        if (!parked.has(k)) parked.set(k, []);
        parked.get(k).push(entry);
      }
      entry.pose = { x: p.x, y: p.y, z: p.z, rotation: transformOf(id).current.rotation.clone(), stolen: v.stolen };
      entry.color = v.slot.color.getHex();
      events.emit('vehicle_unloaded', { vehicleId: id });
      entry.wear = wearOf(v.damage);
      if (v.damage) ctx.damage.mend(id);
      visuals.release(v.slot);
      entities.remove(id, 'transform');
      entities.remove(id, 'vehicle');
      orderedIds.splice(orderedIds.indexOf(id), 1);
      live.delete(id);
    }
    for (let a = cell(x - reach); a <= cell(x + reach); a++) for (let b = cell(z - reach); b <= cell(z + reach); b++) {
      const list = parked.get(key(a, b));
      if (!list) continue;
      for (const entry of list) {
        const p = entry.pose ?? entry.spot;
        if (!live.has(entry.id) && Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) <= reach) loadParked(entry);
      }
    }
  }
  const engines = Object.fromEntries(TYPES.map((id) => [id, createEngine(id)])); // only the player's car needs one
  let hideGlass = false;
  let time = 0;
  let lastReset = -10;
  let heldUntil = 0;
  let stillUntil = 0;
  let wetNow = ctx.weather?.wet ?? 0;
  const wheelView = { drop: [0, 0, 0, 0], spin: [0, 0, 0, 0], steer: 0 };
  const scratch = new THREE.Vector3();

  const transformOf = (id) => entities.get(id, 'transform');

  stream();
  const activate = (id, vehicle) => {
    const car = pools[vehicle.type].acquire();
    const t = transformOf(id).current;
    vehicle.car = car;
    setRide(car, vehicle.ride);
    car.rigid.setEnabled(true);
    car.rigid.setTranslation(t.position, false);
    car.rigid.setRotation(t.rotation, false);
    car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, false);
    car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, false);
    if (vehicle.unsettled) car.rigid.wakeUp();
    else if (id !== drivenId) car.rigid.sleep();
    vehicle.unsettled = false;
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
    protectedCar,
    /** A challenge can ask for a rare type from a street that isn't loaded yet. */
    forChallenge(type) {
      for (const [id, v] of cars) if (v.type === type && !v.away && !v.slot.hidden && !v.home.spare) return id;
      for (const list of parked.values()) for (const entry of list) if (entry.spot.type === type) return loadParked(entry);
      return null;
    },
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
    /** One more car, for the player: out of sight and without a body. There is room for `OWNING.save.cars` of each type. */
    add(type, color, z) {
      const id = add({ x: 0, z, dirX: 0, dirZ: 1, type, spare: true }, color);
      Object.assign(cars.get(id), { stolen: true }); // nobody else's to be taken from
      cars.get(id).slot.kept = true;
      return id;
    },
    /** The city's own of those there is only one of. */
    specials,
    /** Cars that belong to the traffic. */
    spare: spareIds,
    label: (id) => CAR_NAMES[cars.get(id).type],
    eye: (id) => BODIES[cars.get(id).type].eye,
    /** What driving the last step was like, or null while the car has no body. */
    carOf: (id) => cars.get(id)?.car ?? null,
    bodyOf: (id) => cars.get(id)?.car?.rigid ?? null,

    /** Engine and gearbox of the car the player drives, see engine.js. */
    get engine() {
      return drivenId === null ? null : engines[cars.get(drivenId).type];
    },

    /** Closest car whose body is within reach of a point. */
    nearest(point) {
      let best = null;
      for (const id of orderedIds) {
        const vehicle = cars.get(id);
        if (!vehicle.car || (vehicle.occupied && Math.abs(vehicle.speed) > PLAYER.pullOut)) continue; // not out of a car at speed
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
      lastCar = drivenId = id;
      if (vehicle.needsRepair) ctx.hud.help('The engine is seized. Press ' + ctx.input.label('reset') + ' twice to repair it.');
      vehicle.car.rigid.wakeUp();
      engines[vehicle.type].begin();
      const { x, y, z } = transformOf(id).current.position;
      const payload = { vehicleId: id, driverId, position: { x, y, z } };
      // Whoever sits at the wheel has to go.
      if (vehicle.occupied) events.emit('driver_pulled_out', { ...payload, passenger: Boolean(vehicle.passenger) });
      vehicle.passenger = false;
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
    /**
     * Move a car without a body to the next place on its way.
     * @param {{ x: number, y: number, z: number }} at @param {number} steer radians, as the wheels stand @param {number} rolled metres since the last step
     */
    guide(id, at, rotation, steer, rolled) {
      const vehicle = cars.get(id);
      const t = transformOf(id);
      shiftTransform(t);
      copyWheels(vehicle.wheels.current, vehicle.wheels.previous);
      t.current.position.copy(at);
      t.current.rotation.copy(rotation);
      const turn = rolled / BODIES[vehicle.type].wheel.radius;
      for (let i = 0; i < 4; i++) vehicle.wheels.current.spin[i] -= turn;
      vehicle.wheels.current.steer = steer;
      vehicle.stale = true;
    },
    /** Hand a car over between being guided and having a body that goes on at the same speed. */
    setGuided(id, guided, velocity = null, turning = 0) {
      const vehicle = cars.get(id);
      if (vehicle.guided === guided) return;
      vehicle.guided = guided;
      if (guided) {
        if (vehicle.car) deactivate(vehicle);
        vehicle.wheels.current.drop.fill(settledLength(vehicle.type));
        return;
      }
      vehicle.placements += 1;
      activate(id, vehicle);
      if (!velocity) return;
      vehicle.car.rigid.wakeUp();
      vehicle.car.rigid.setLinvel(velocity, true);
      vehicle.car.rigid.setAngvel({ x: 0, y: turning, z: 0 }, true);
      vehicle.car.steer = vehicle.wheels.current.steer;
    },
    /** Give a car its body now. The ground under it must already be solid. */
    ensureBody(id) {
      const vehicle = cars.get(id);
      if (!vehicle.car) activate(id, vehicle);
    },
    exit(driverId) {
      const { x, y, z } = transformOf(drivenId).current.position;
      events.emit('vehicle_exited', { vehicleId: drivenId, driverId, position: { x, y, z } });
      const id = drivenId;
      const vehicle = cars.get(id);
      vehicle.stale = true;
      drivenId = null;
      if (vehicle.car?.sunk && !(vehicle.damage?.harm.burst >= 0)) system.raise(id); // repaired a moment ago, its wheel still on the way up
    },
    /** All tyres are whole again. The car the player drives comes up by itself, see `sink` in car-physics.js. */
    raise(id) {
      const vehicle = cars.get(id);
      if (id === drivenId || vehicle.guided) return;
      if (!vehicle.car) vehicle.unsettled = true;
      else {
        if (vehicle.car.sunk) restoreCarBody(vehicle.car);
        vehicle.car.rigid.wakeUp();
      }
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
    /** Level again on the ground under it, for a car whose body goes while one end is in the air. */
    setDown(id) {
      const { position, rotation } = transformOf(id).current;
      forward.set(0, 0, -1).applyQuaternion(rotation);
      const ground = physics.groundBelow(position.x, position.y + 0.5, position.z) ?? plan.terrain.height(position.x, position.z);
      system.placeCar(id, position.x, ground + rideHeight(cars.get(id).type), position.z, yawOf(forward.x, forward.z));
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
      system.placeCar(id, spot.x, rideHeight(cars.get(id).type) + 0.15 + (plan.terrain.road?.(spot.x, spot.z) ?? 0), spot.z, yawOf(spot.dirX, spot.dirZ));
      if (!cars.get(id).car) cars.get(id).unsettled = true; // else it would sleep up there once it gets its body
    },
    returnHome(id) {
      if (cars.get(id).away) return;
      if (cars.get(id).owned && ctx.owned) return void ctx.owned.store(id); // its home is the garage
      ctx.damage?.mend(id);
      const { type, home } = cars.get(id);
      system.placeCar(id, home.x, rideHeight(type) + (home.y ?? 0), home.z, yawOf(home.dirX, home.dirZ));
    },
    isFlipped(id) {
      return scratch.copy(UP).applyQuaternion(transformOf(id).current.rotation).y < 0.35;
    },
    /** R: upright where it is; again within `SAFETY.resetAgain` seconds: back to the nearest road. */
    reset(id) {
      if (time - lastReset < SAFETY.resetAgain) {
        lastReset = -10;
        const v = cars.get(id);
        if (v.needsRepair) {
          v.needsRepair = false;
          events.emit('roadster_repaired', { vehicleId: id });
        }
        system.returnToRoad(id);
        if (cars.get(id).owned) ctx.damage?.makeDrivable(id); // the rest costs money in the garage
        else ctx.damage?.mend(id);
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
      stream();
      time += dt;
      wetNow = wetFelt(wetNow, ctx.weather?.wet ?? 0, Boolean(ctx.race?.active || ctx.runs?.active), dt);
      for (const id of orderedIds) {
        const vehicle = cars.get(id);
        if (vehicle.guided) continue;
        const { x, z } = transformOf(id).current.position;
        const solid = world.isSolidAt(x, z);
        if (solid && !vehicle.car) activate(id, vehicle);
        else if (!solid && vehicle.car && id !== drivenId) {
          deactivate(vehicle);
          if (live.has(id)) lastX = Infinity;
        }
        const { car } = vehicle;
        if (!car) continue;
        if (id !== drivenId && car.rigid.isSleeping()) {
          vehicle.speed = 0;
          continue;
        }
        shiftTransform(transformOf(id));
        copyWheels(vehicle.wheels.current, vehicle.wheels.previous);
        vehicle.speed = driveCar(car, id === drivenId ? controlsFor(vehicle, x, z) : vehicle.driver);
        if (car.scraped > 0) events.emit('car_scraped', { vehicleId: id, speed: car.scraped, position: { ...transformOf(id).current.position } });
      }
    },
    /** Read results back after the physics step. */
    afterStep() {
      for (const id of orderedIds) {
        const vehicle = cars.get(id);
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
      for (const id of orderedIds) {
        const vehicle = cars.get(id);
        if (!vehicle.stale) continue;
        const t = transformOf(id);
        interpolateTransform(t, alpha);
        const { previous: a, current: b } = vehicle.wheels;
        for (let i = 0; i < 4; i++) {
          wheelView.drop[i] = a.drop[i] + (b.drop[i] - a.drop[i]) * alpha;
          wheelView.spin[i] = a.spin[i] + (b.spin[i] - a.spin[i]) * alpha;
        }
        wheelView.steer = a.steer + (b.steer - a.steer) * alpha;
        vehicle.slot.flap = vehicle.car?.flap ?? 0;
        visuals.place(vehicle.slot, t.render, wheelView, hideGlass && id === drivenId);
        // Keep refreshing while moving; one last pass at rest leaves it exact.
        const moving = vehicle.guided ? !t.previous.position.equals(t.current.position) : vehicle.car && (id === drivenId || !vehicle.car.rigid.isSleeping());
        if (!moving) {
          snapTransform(t);
          visuals.place(vehicle.slot, t.render, b, false);
          vehicle.stale = false;
        }
      }
    },
    /** Once the camera has moved: decide which cars to draw, and how. */
    draw() {
      cover?.();
      visuals.flush(ctx.camera);
    },
  };

  const controls = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false, wet: 0, ride: 0, standard: false, engine: null, harm: null };
  function controlsFor(vehicle, x, z) {
    const still = vehicle.needsRepair || time < stillUntil;
    controls.throttle = still || time < heldUntil ? 0 : ctx.input.axis('back', 'forward');
    controls.steer = ctx.input.axis('left', 'right');
    controls.handbrake = still || ctx.input.isHeld('jump');
    controls.offRoad = !plan.terrain.isPaved(x, z);
    controls.flooded = vehicle.flooded;
    controls.wet = wetNow;
    controls.ride = vehicle.ride;
    const engine = engines[vehicle.type];
    const { driving } = ctx;
    controls.engine = engine;
    controls.standard = engine.standard = driving?.isStandard(drivenId) ?? false;
    engine.manual = driving?.byHand ?? false;
    if (engine.manual) {
      if (ctx.input.wasPressed('gear_up')) engine.shift(1);
      if (ctx.input.wasPressed('gear_down')) engine.shift(-1);
    }
    controls.harm = driving?.canHarm(drivenId) ? vehicle.damage?.harm ?? null : null;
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
