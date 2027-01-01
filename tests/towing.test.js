import * as THREE from 'three';
import { TOWING } from '../src/config.js';
import { createEntityStore } from '../src/core/entities.js';
import { createEventBus } from '../src/core/events.js';
import { createPhysics } from '../src/core/physics.js';
import { createRng } from '../src/core/rng.js';
import { ENGINE, HORN } from '../src/audio/spec.js';
import { CAR_NAMES } from '../src/names.js';
import { BODIES } from '../src/vehicles/car-models.js';
import { createCarBody, rideHeight } from '../src/vehicles/car-physics.js';
import { createDamage } from '../src/vehicles/damage.js';
import { HANDLING, HANDLING_VERSION } from '../src/vehicles/handling.js';
import { createTowing, hookPoint, sagOf, shortestOf } from '../src/vehicles/towing.js';
import { createVehicleSystem } from '../src/vehicles/vehicles.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

const between = (value, from, to, what) => assert(value >= from && value <= to, `${what}: ${value.toFixed(2)}, not ${from} to ${to}`);

/** A paved yard with the real cars, their bodies and the real winch, and nothing else of the game. */
async function createYard(stream = false) {
  const physics = await createPhysics();
  const { RAPIER, world: bodies } = physics;
  bodies.createCollider(RAPIER.ColliderDesc.cuboid(400, 1, 400).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(0x0001ffff));
  const held = new Set();
  const pressed = new Set();
  let solid = () => true;
  const spots = [[0, 0], [20, 0], [40, 0], [60, 0]].map(([x, z]) => ({ x, z, dirX: 0, dirZ: -1 }));
  const ctx = {
    physics, scene: new THREE.Scene(), entities: createEntityStore(), events: createEventBus(), rng: createRng(1, 'yard'), camera: new THREE.PerspectiveCamera(),
    plan: { seed: 1, spawn: { cars: spots.slice(0, 3) }, parking: spots.slice(3), terrain: { isPaved: () => true, height: () => 0 } },
    world: { materials: { decals: new THREE.MeshBasicMaterial() }, isSolidAt: (x, z) => solid(x, z), preload() {} },
    input: {
      source: 'keys', label: (action) => action, isHeld: (action) => held.has(action), wasPressed: (action) => pressed.has(action),
      axis: (a, b) => Number(held.has(b)) - Number(held.has(a)),
    },
  };
  if (stream) {
    ctx.east = { z: 0 };
    ctx.focus = { position: { x: 0, z: 0 } };
    solid = (x) => x < 78;
    for (let x = 80; x < 200; x += 10) ctx.plan.parking.push({ x, z: 0, dirX: 0, dirZ: -1 });
  }
  const vehicles = (ctx.vehicles = createVehicleSystem(ctx));
  const towing = (ctx.towing = createTowing(ctx));
  const told = [];
  for (const name of ['car_hooked', 'car_unhooked']) ctx.events.on(name, (what) => told.push({ name, ...what }));
  const idOf = (type) => [...ctx.entities.all('vehicle')].find(([, v]) => v.type === type)[0];
  const pose = (id) => ctx.entities.get(id, 'transform').current;
  const run = (seconds, actions = [], each = null) => {
    for (const action of actions) held.add(action);
    for (let i = 0; i < seconds * 60; i++) {
      towing.fixedUpdate(1 / 60);
      vehicles.fixedUpdate(1 / 60);
      physics.step();
      vehicles.afterStep();
      pressed.clear();
      if (each?.(i / 60) === false) break;
    }
    for (const action of actions) held.delete(action);
  };
  const truck = idOf('towtruck');
  run(0.1);
  vehicles.enter(truck, 1);
  const yard = {
    ctx, vehicles, towing, told, truck, idOf, pose, run,
    press(action) {
      pressed.add(action);
      run(1 / 60);
    },
    setSolid: (check) => (solid = check),
    /** The truck at 0, 0 facing -z, and a car that stands `gap` metres behind its boom. turned: its back to the truck. */
    line(type, gap = 3, { turned = false, aside = 0 } = {}) {
      const id = idOf(type);
      ['saloon', 'coupe', 'offroader'].forEach((other, i) => vehicles.placeCar(idOf(other), -60 - i * 8, rideHeight(other), 60, 0));
      vehicles.placeCar(truck, 0, rideHeight('towtruck'), 0, 0);
      vehicles.placeCar(id, aside, rideHeight(type), BODIES.towtruck.boom[1] + gap + BODIES[type].length / 2, turned ? Math.PI : 0);
      run(1);
      return id;
    },
    hookOf(id, end) {
      return hookPoint(ctx.entities.get(id, 'vehicle').type, end, new THREE.Vector3()).applyQuaternion(pose(id).rotation).add(pose(id).position);
    },
    tip: () => new THREE.Vector3(0, ...BODIES.towtruck.boom).applyQuaternion(pose(truck).rotation).add(pose(truck).position),
    speed: (id) => {
      const v = vehicles.bodyOf(id).linvel();
      return Math.hypot(v.x, v.y, v.z);
    },
    joints: () => bodies.impulseJoints.len(),
    /** Hooked and wound in all the way. */
    lift(type, options) {
      const id = yard.line(type, 1.5, options);
      yard.press('hook');
      run(8, ['winch_in'], () => !towing.state.lifted);
      assert(towing.state.lifted, `${type} is not lifted, cable ${towing.state.length.toFixed(2)} m`);
      run(1);
      return id;
    },
  };
  return yard;
}

/** Everything of a car body that the next car could take over from the last one. */
function traitsOf(car) {
  const { rigid, colliders, controller, ...own } = car;
  const wheels = [0, 1, 2, 3].map((i) => ['Radius', 'SuspensionStiffness', 'SuspensionCompression', 'SuspensionRelaxation', 'SuspensionRestLength', 'MaxSuspensionTravel', 'MaxSuspensionForce', 'Steering', 'EngineForce', 'Brake']
    .map((what) => controller[`wheel${what}`](i) ?? 0));
  return JSON.stringify({ own, wheels });
}

/** The tow truck, its winch and its hook. */
export default async function towingTests(test) {
  await test('a burst tyre stays with its car: the next one with that body stands level, and so does a parked car that is repaired', async () => {
    for (const type of ['saloon', 'coupe', 'offroader', 'towtruck']) {
      const { ctx, vehicles, idOf, pose, run, setSolid } = await createYard();
      ctx.world.particles = { emit() {} };
      ctx.damage = createDamage(ctx);
      ctx.driving = { isStandard: () => true, canHarm: () => true, byHand: false };
      const id = idOf(type);
      const vehicle = ctx.entities.get(id, 'vehicle');
      const fresh = traitsOf(createCarBody(ctx.physics, type));
      const lean = () => 1 - new THREE.Vector3(0, 1, 0).applyQuaternion(pose(id).rotation).y;
      vehicles.exit(1);
      run(2);
      const level = lean();
      /** Drive it with a tyre down, then get out. */
      const burst = () => {
        vehicles.enter(id, 1);
        vehicle.damage = { bruise: { front: 0, back: 0, left: 0, right: 0 }, panes: {}, lamps: {}, harm: { power: 0.7, pull: 2, burst: 1 } };
        run(1.5, ['forward', 'right']);
        run(4, ['jump']);
        assert(vehicle.car.sunk > 0.05 && lean() > level + 1e-4, `${type}: the tyre is not down, ${vehicle.car.sunk} m, leans ${lean()}`);
      };
      const isLevel = (when) => {
        run(3);
        assert(lean() < level + 2e-5, `${type}, ${when}: leans ${lean()}, level is ${level}`);
        assert(vehicle.car.controller.wheelRadius(1) === vehicle.car.controller.wheelRadius(0), `${type}, ${when}: one wheel is smaller`);
      };
      burst();
      vehicles.exit(1);
      const { car } = vehicle;
      setSolid(() => false);
      run(0.1);
      assert(!vehicle.car && traitsOf(car) === fresh, `${type}: left over ${traitsOf(car)}, new is ${fresh}`);
      ctx.damage.mend(id); // repaired far away
      setSolid(() => true);
      vehicles.ensureBody(id);
      assert(vehicle.car === car && traitsOf(car) === fresh, `${type}: taken again before any step ${traitsOf(car)}, new is ${fresh}`);
      isLevel('repaired without a body');

      burst();
      vehicles.exit(1);
      ctx.damage.mend(id);
      isLevel('repaired where it stands');

      burst();
      vehicles.exit(1);
      vehicles.returnHome(id);
      isLevel('taken home');

      burst();
      ctx.damage.mend(id);
      run(0.1);
      vehicles.exit(1);
      isLevel('left while the wheel came up');
    }
  });

  await test('a car put back on a road far away stands on its wheels when somebody comes near', async () => {
    const { vehicles, idOf, pose, run, setSolid, ctx } = await createYard();
    ctx.plan.network = { graph: { edges: [{ kind: 'lane', points: [{ x: 100, z: 60 }, { x: 100, z: -60 }], lengths: [0, 120], length: 120 }] } };
    vehicles.exit(1);
    for (const type of ['saloon', 'towtruck']) {
      const id = idOf(type);
      run(1);
      setSolid(() => false);
      run(0.1);
      assert(!ctx.entities.get(id, 'vehicle').car, `${type} still has a body`);
      vehicles.returnToRoad(id);
      setSolid(() => true);
      vehicles.ensureBody(id);
      run(3);
      const above = pose(id).position.y - (ctx.physics.groundBelow(pose(id).position.x, pose(id).position.y, pose(id).position.z) ?? NaN) - rideHeight(type);
      assert(Math.abs(above) < 0.05, `${type} hangs ${above} m up`);
    }
  });

  await test('the tow truck has everything a car needs, and the other three keep their values', () => {
    for (const table of [BODIES, HANDLING, CAR_NAMES, ENGINE, HORN]) assert('towtruck' in table);
    assert(!(WORLD.workhorse in WORLD.vehicles), 'it is not one of the common cars');
    assert(HANDLING_VERSION === 2);
    const { saloon, coupe, offroader } = HANDLING;
    let sum = 0;
    // Standard driving adds these two; classic driving must stay as it was.
    const classic = JSON.stringify([saloon, coupe, offroader], (key, value) => (key === 'engine' || key === 'standard' ? undefined : value));
    for (const c of classic) sum = (sum * 31 + c.charCodeAt(0)) >>> 0;
    assert(sum === 83238583, `handling of the first three: ${sum}`);
  });

  await test('parked cars release their components, preserving the hook and both activities', async () => {
    const { ctx } = await createYard(true);
    const cars = ctx.entities.all('vehicle');
    const ids = [...cars].filter(([, v]) => v.home.x >= 80 && !WORLD.specials.includes(v.type)).map(([id]) => id);
    const n = cars.size;
    const barn = ctx.vehicles.specials.find((id) => cars.get(id).type === 'roadster');
    assert(cars.get(barn)?.needsRepair, 'the barn racer needs a repair');
    ctx.towing.state.vehicleId = ids[0];
    ctx.race = { vehicleId: ids[1] };
    ctx.runs = { vehicleId: ids[2], carId: ids[3] };
    for (let i = 0; i < 10; i++) {
      ctx.focus.position.x = -1200;
      ctx.vehicles.fixedUpdate(1 / 60);
      assert(cars.size === n - ids.length + 4 && ids.slice(0, 4).every((id) => cars.has(id)), 'only the protected cars remain');
      ctx.focus.position.x = 0;
      ctx.vehicles.fixedUpdate(1 / 60);
      assert(cars.size === n && ids.every((id) => cars.has(id)), 'same cars once');
      assert(cars.get(barn)?.needsRepair && [...cars.values()].filter((v) => v.type === 'roadster').length === 1, 'same barn racer once');
    }
  });
  const yard = await createYard();
  const { towing, run, press, pose, told, truck } = yard;
  const { state } = towing;

  await test('one truck stands in the city, and the first three cars stay as they were', () => {
    const types = [...yard.ctx.entities.all('vehicle').values()].map((v) => v.type);
    assert(types.slice(0, 3).join() === 'saloon,coupe,offroader' && types.filter((type) => type === 'towtruck').length === 1, types.slice(0, 5).join());
  });

  await test('only a car behind the boom and within reach is offered', () => {
    const id = yard.line('saloon', 3);
    assert(state.offered === id && towing.prompt().includes(CAR_NAMES.saloon), 'behind');
    yard.line('saloon', TOWING.reach + 1);
    assert(state.offered === null && towing.prompt() === '', 'too far');
    yard.vehicles.placeCar(id, 4, rideHeight('saloon'), -4, 0);
    run(0.5);
    press('hook');
    assert(state.vehicleId === null, 'in front');
    yard.line('saloon', 3);
    yard.ctx.entities.get(id, 'vehicle').occupied = true;
    run(0.3);
    assert(state.offered === null, 'somebody sits in it');
    yard.ctx.entities.get(id, 'vehicle').occupied = false;
  });

  await test('the hook takes the nearer end, and lets go again', () => {
    for (const [turned, end] of [[false, -1], [true, 1]]) {
      const id = yard.line('saloon', 3, { turned });
      told.length = 0;
      press('hook');
      assert(state.vehicleId === id && state.end === end && yard.joints() === 1, `end ${state.end}`);
      press('hook');
      assert(state.vehicleId === null && yard.joints() === 0 && yard.ctx.entities.get(id, 'vehicle').driver === null, 'let go');
      assert(told.map((t) => `${t.name} ${t.reason ?? ''}`).join() === 'car_hooked ,car_unhooked player', JSON.stringify(told));
    }
  });

  await test('the winch pulls the car in, lifts its end, and lowers it again', () => {
    for (const type of ['saloon', 'coupe', 'offroader']) {
      const id = yard.line(type, 4);
      const level = yard.hookOf(id, -1).y;
      press('hook');
      const before = pose(id).position.z;
      run(2, ['winch_in']);
      between(before - pose(id).position.z, 0.7, 2, `${type} pulled in 2 s`);
      run(10, ['winch_in'], () => !state.lifted);
      run(1);
      assert(state.lifted, `${type} not lifted`);
      between(yard.hookOf(id, -1).y - level, 0.3, TOWING.lift, `${type} lifted`);
      const { controller } = yard.ctx.entities.get(id, 'vehicle').car;
      assert(!controller.wheelIsInContact(0) && !controller.wheelIsInContact(1) && controller.wheelIsInContact(2), `${type}: its front wheels are off the ground`);
      const cable = shortestOf('towtruck', type);
      between(yard.tip().distanceTo(yard.hookOf(id, -1)), cable - 0.05, cable + 0.05, `${type} under the boom`);
      between(Math.abs(pose(truck).position.z), 0, 0.4, 'the truck stays');
      run(3, ['winch_out']);
      assert(!state.lifted && state.length > 2, 'lowered');
      between(yard.hookOf(id, -1).y - level, -0.08, 0.08, `${type} down again`);
      press('hook');
    }
  });

  await test('a lifted car follows round a bend and stays on the hook', () => {
    for (const type of ['saloon', 'coupe', 'offroader']) for (const turned of [false, true]) {
      const id = yard.lift(type, { turned });
      let [most, wide, low, fastest] = [0, 0, 1, 0];
      const up = new THREE.Vector3();
      run(14, ['forward'], (t) => {
        if (t > 4 && yard.speed(truck) > 7) yard.ctx.input.axis = (a, b) => (b === 'right' ? 0.5 : 0);
        else yard.ctx.input.axis = (a, b) => (b === 'right' ? Number(t > 4) * 0.5 : 1);
        fastest = Math.max(fastest, yard.speed(truck));
        most = Math.max(most, Math.abs(yard.tip().distanceTo(yard.hookOf(id, state.end)) - shortestOf('towtruck', type)));
        low = Math.min(low, up.set(0, 1, 0).applyQuaternion(pose(id).rotation).y, up.set(0, 1, 0).applyQuaternion(pose(truck).rotation).y);
        // The angle between the two, with a car on its back end turned round.
        const [a, b] = [truck, id].map((one) => new THREE.Vector3(0, 0, -1).applyQuaternion(pose(one).rotation));
        wide = Math.max(wide, a.angleTo(turned ? b.negate() : b) * 57.3);
        return state.vehicleId !== null;
      });
      yard.ctx.input.axis = () => 0;
      const name = `${type}${turned ? ', backwards' : ''}`;
      const heading = new THREE.Vector3(0, 0, -1).applyQuaternion(pose(truck).rotation);
      assert(state.vehicleId === id && state.lifted, `${name} came off`);
      assert(fastest > 6 && heading.z > -0.6, `${name}: no bend was driven, ${fastest.toFixed(1)} m/s, heading ${heading.z.toFixed(2)}`);
      between(most, 0, 0.15, `${name}: metres off the hook`);
      between(wide, 5, 75, `${name}: degrees to the truck`);
      between(low, 0.85, 1, `${name}: upright`);
      run(4, ['jump']);
      press('hook');
      run(1);
      between(yard.speed(id), 0, 1.5, `${name}: rolls after it is let go`);
    }
  });

  await test('on the cable a car is pulled along, never further off than the cable is long', () => {
    const id = yard.line('saloon', 3, { aside: 1.2 });
    press('hook');
    const from = pose(id).position.clone();
    let most = 0;
    run(6, [], (t) => {
      yard.ctx.input.axis = (a, b) => (b === 'right' ? 0 : t < 3 ? 0.6 : 0);
      most = Math.max(most, yard.tip().distanceTo(yard.hookOf(id, state.end)) - state.length);
    });
    yard.ctx.input.axis = () => 0;
    assert(state.vehicleId === id, 'came off');
    between(from.distanceTo(pose(id).position), 5, 80, 'metres pulled');
    between(most, -1, 0.25, 'metres beyond the cable');
    press('hook');
  });

  await test('the cable goes when a car is set somewhere else, taken by the player, or its ground goes', () => {
    let id = yard.line('saloon', 3);
    press('hook');
    yard.vehicles.placeCar(id, 30, 1, 30, 0);
    run(0.1);
    assert(state.vehicleId === null && yard.joints() === 0, 'moved by hand');
    id = yard.lift('saloon');
    yard.vehicles.exit(1);
    yard.setSolid(() => false);
    run(0.1);
    assert(state.vehicleId === null && yard.joints() === 0 && yard.vehicles.bodyOf(id) === null, 'ground gone');
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pose(id).rotation);
    between(up.y, 0.9999, 1, 'waits level');
    between(pose(id).position.y, rideHeight('saloon') - 0.05, rideHeight('saloon') + 0.05, 'waits on the ground');
    yard.setSolid(() => true);
    run(0.1);
    yard.vehicles.enter(truck, 1);
    id = yard.line('saloon', 3);
    press('hook');
    yard.vehicles.enter(id, 1);
    run(0.1);
    assert(state.vehicleId === null && yard.joints() === 0, 'the player drives it');
    yard.vehicles.enter(truck, 1);
  });

  await test('a slack cable hangs through, a tight one does not', () => {
    assert(sagOf(5, 5) === 0 && sagOf(5, 4) === 0 && sagOf(5, 5.1) > 0.3 && sagOf(5, 9) === TOWING.sag);
  });
}
