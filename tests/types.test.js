import { bindingsOf, buttonList, keyMap } from '../src/input/bindings.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { FIXED_DT, OWNING } from '../src/config.js';
import { isRecordKey } from '../src/activities/race.js';
import { ENGINE, HORN } from '../src/audio/spec.js';
import { ENGINES } from '../src/audio/loops.js';
import { CAR_NAMES, PAINT_NAMES } from '../src/names.js';
import { canOwn } from '../src/owning/ledger.js';
import { STYLES } from '../src/vehicles/car-body.js';
import { BODIES, buildCarGeometry, buildDoorGeometry, buildWheelGeometry, cabinFloor, hasColor, PAINTS, PALETTE, plateSpot } from '../src/vehicles/car-models.js';
import { createCarBody, driveCar, restoreCarBody, rideHeight, setRide } from '../src/vehicles/car-physics.js';
import { createEngine } from '../src/vehicles/engine.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

/** Every kind of vehicle there is, wherever it is listed. A new one that lacks an entry anywhere fails here and not in the street. */
const ALL = [...new Set([...[BODIES, HANDLING, STYLES, CAR_NAMES, ENGINE, OWNING.price, OWNING.paint, PALETTE, WORLD.vehicles, WORLD.rare, { [WORLD.bike.type]: 1 }].flatMap(Object.keys), ...WORLD.specials])];

export default async function (test) {
  await test('every type has an entry in every table', () => {
    const everyone = { BODIES, HANDLING, STYLES, CAR_NAMES, ENGINE, HORN };
    for (const id of ALL) {
      for (const [name, table] of Object.entries(everyone)) assert((name === 'STYLES' && BODIES[id].bike) || Object.hasOwn(table, id), `${id} is missing in ${name}`);
      if (canOwn(id)) for (const [name, table] of Object.entries({ price: OWNING.price, paint: OWNING.paint, PALETTE })) assert(Object.hasOwn(table, id), `${id} is missing in ${name}`);
      assert(Object.hasOwn(ENGINES, ENGINE[id].recording ?? id), `${id} has no recording`);
      for (const key of Object.keys(HANDLING.saloon)) assert(Object.hasOwn(HANDLING[id], key), `${id} has no ${key}`);
      assert(isRecordKey(id) && isRecordKey(`short-${id}`), `${id}: no best time`);
    }
    assert(new Set(Object.values(CAR_NAMES)).size === Object.keys(CAR_NAMES).length, 'two have one name');
    for (const id of Object.keys(WORLD.rare)) assert(!(id in WORLD.vehicles) && WORLD.rare[id] > 0, id);
    assert(Object.values(WORLD.rare).reduce((a, b) => a + b, 0) < 0.2, 'rare ones are not rare');
  });

  await test('every type has colours, plates, lamps, wipers, wheels, a door and a floor', () => {
    for (const id of ALL) {
      for (const color of BODIES[id].colors) assert(hasColor(id, color), `${id}: ${color}`);
      for (const paint of PALETTE[id] ?? []) assert(paint in PAINTS && paint in PAINT_NAMES, `${id}: ${paint}`);
      const made = buildCarGeometry(id);
      const numbers = [...made.lamps.front, ...made.lamps.back, made.wipers.y, made.wipers.z, plateSpot(id).y, plateSpot(id).reach, cabinFloor(id)];
      assert(numbers.every(Number.isFinite), `${id}: ${numbers}`);
      for (const geometry of [buildDoorGeometry(id), buildWheelGeometry(id)]) assert(geometry.getAttribute('position').array.every(Number.isFinite), id);
    }
  });

  await test('the low car: glued when fast, its flap up on hard braking, and over a kerb slowly instead of never', async () => {
    const { world, RAPIER } = await createPhysics();
    world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
    const car = createCarBody({ world, RAPIER }, 'wedge');
    const engine = createEngine('wedge');
    engine.begin();
    engine.standard = true;
    car.rigid.setEnabled(true);
    let speed = 0;
    let scraped = 0;
    const drive = (seconds, throttle, steer = 0, each = () => {}) => {
      for (let i = 0; i < seconds / FIXED_DT; i++) {
        speed = driveCar(car, { throttle, steer, engine, standard: true });
        scraped += car.scraped;
        world.step();
        each();
      }
    };
    car.rigid.setTranslation({ x: 0, y: rideHeight('wedge'), z: 800 }, true);
    drive(1, 0);
    drive(8, 1);
    assert(speed * 3.6 > 170 && car.flap < 0.01 && scraped === 0, `${speed * 3.6} km/h, flap ${car.flap}, scraped ${scraped}`);
    let most = 0;
    drive(0.6, -1, 0, () => (most = Math.max(most, car.flap)));
    assert(most > 0.9, `flap ${most}`);
    drive(5, -0.99);
    drive(1, 0);
    assert(car.flap < 0.05, 'the flap stays up');
    const bend = (kmh) => {
      car.rigid.setTranslation({ x: 0, y: rideHeight('wedge'), z: 800 }, true);
      car.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
      car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
      drive(1, 0);
      while (speed * 3.6 < kmh) drive(FIXED_DT, 1);
      let slip = 0;
      drive(0.9, 1, 1, () => (slip = Math.max(slip, car.slip)));
      drive(1.2, 0);
      assert(car.slip < 3, `${kmh} km/h: it does not come back, ${car.slip} degrees`);
      return slip;
    };
    const [slow, fast] = [bend(40), bend(125)];
    assert(slow > 10 && slow < 40 && fast < 5, `out in a bend: ${slow} degrees when slow, ${fast} when fast`);
    car.rigid.setTranslation({ x: 0, y: rideHeight('wedge'), z: 0 }, true);
    car.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
    drive(1, 0);
    // A kerb of 15 cm across the road.
    const { z } = car.rigid.translation();
    world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.075, 20).setTranslation(0, 0.075, z - 32).setFriction(0.8).setCollisionGroups(COLLISION.world));
    car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
    scraped = 0;
    drive(1.6, 0.4);
    drive(2.4, 0.4);
    assert(car.rigid.translation().z < z - 16 && car.rigid.translation().y > rideHeight('wedge') + 0.08, `stuck at the kerb: ${JSON.stringify(car.rigid.translation())}`);
    assert(scraped > 0.3, `no scraping: ${scraped}`);
  });

  await test('the ride height: up and down by its key, over a kerb the others stop at, and gone when the body goes to another car', async () => {
    const { world, RAPIER } = await createPhysics();
    world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
    const car = createCarBody({ world, RAPIER }, 'estate');
    const engine = createEngine('estate');
    engine.begin();
    engine.standard = true;
    car.rigid.setEnabled(true);
    car.rigid.setTranslation({ x: 0, y: rideHeight('estate'), z: 0 }, true);
    const high = (ride, seconds = 3) => {
      for (let i = 0; i < seconds / FIXED_DT; i++) {
        driveCar(car, { throttle: 0, steer: 0, ride, engine, standard: true });
        world.step();
      }
      return car.rigid.translation().y - rideHeight('estate');
    };
    const [normal, up, down] = [high(0), high(1), high(-1)];
    assert(Math.abs(normal) < 0.04 && up - normal > 0.12 && up - normal < 0.2 && normal - down > 0.04 && normal - down < 0.1, `${normal}, ${up}, ${down}`);
    assert(high(1, 0.2) - down < 0.06, 'it jumps up');
    setRide(car, 1);
    restoreCarBody(car);
    assert(car.lift === 0 && Math.abs(high(0) - normal) < 0.03, 'the next car with this body stands high');
    for (const type of Object.keys(BODIES)) if (!HANDLING[type].ride) {
      const other = createCarBody({ world, RAPIER }, type);
      setRide(other, 1);
      assert(other.lift === 0, `${type} has no such springs`);
    }
  });

  await test('the ride height takes no key or button from anybody', () => {
    assert(bindingsOf('key').car_extra === 'KeyB' && bindingsOf('pad').car_extra === 11);
    const own = { horn: 'KeyB' };
    assert(bindingsOf('key', own).horn === 'KeyB' && !['KeyB', undefined].includes(bindingsOf('key', own).car_extra), 'their own key stays');
    assert(keyMap(own).KeyB === 'horn');
    const pad = bindingsOf('pad', { horn: 11 });
    assert(pad.horn === 11 && pad.car_extra !== 11, `their own button stays: ${JSON.stringify(pad)}`);
    const right = buttonList().filter(([index]) => index === 11).map(([, action]) => action).sort().join();
    assert(right === 'car_extra,toggle_camera', `the right stick still changes the view in other cars: ${right}`);
  });

  await test('the engine behind the wheels: pulling holds the tail, letting go in a bend brings it round, and it never spins', async () => {
    const { world, RAPIER } = await createPhysics();
    world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
    const drive = (type, speed) => {
      const car = createCarBody({ world, RAPIER }, type);
      const engine = createEngine(type);
      car.rigid.setEnabled(true);
      car.rigid.setTranslation({ x: 0, y: rideHeight(type), z: 0 }, true);
      car.rigid.setLinvel({ x: 0, y: 0, z: -speed / 3.6 }, true);
      engine.begin();
      engine.standard = true;
      const go = (seconds, controls) => {
        let most = 0;
        for (let i = 0; i < seconds / FIXED_DT; i++) {
          driveCar(car, { throttle: 0, steer: 0, ...controls, engine, standard: true });
          world.step();
          most = Math.max(most, car.slip);
        }
        return most;
      };
      const pulling = go(1, { throttle: 1, steer: 1 });
      const tail = car.tail;
      const lifted = Math.max(go(0.8, { steer: 1 }), go(0.4, { steer: 0, throttle: 1 }));
      go(1.4, { throttle: 1 });
      const after = car.slip;
      restoreCarBody(car);
      assert(car.tail === 0, `${type}: the next car with this body gets its tail`);
      car.rigid.setEnabled(false);
      return { pulling, tail, lifted, after };
    };
    for (const speed of [70, 100, 130]) {
      const rear = drive('rear', speed);
      const text = `at ${speed} km/h ${JSON.stringify(rear)}`;
      assert(rear.pulling < 7 && rear.tail > 0.05, `pulling: ${text}`);
      assert(rear.lifted > 7 && rear.lifted < 34, `letting go: ${text}`);
      assert(rear.after < 5, `it is not caught: ${text}`);
      const coupe = drive('coupe', speed);
      assert(coupe.tail === 0 && coupe.lifted < 7, `the coupe ${JSON.stringify(coupe)}`);
    }
  });
}
