import * as THREE from 'three';
import { GARAGE, OWNING, RUNS } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createPhysics } from '../src/core/physics.js';
import { createTransform } from '../src/core/transform.js';
import { CAR_NAMES } from '../src/names.js';
import { createGarage } from '../src/owning/garage.js';
import { formatMoney } from '../src/owning/earning.js';
import { createDeeds } from '../src/owning/deeds.js';
import { createLedger, readWear, repairPrice } from '../src/owning/ledger.js';
import { createOwnedCars } from '../src/owning/owned-cars.js';
import { createSave } from '../src/save/save.js';
import { SAVE_VERSION } from '../src/save/save-file.js';
import { BODIES, PAINTS } from '../src/vehicles/car-models.js';
import { createDamage, soundCar, wearOf } from '../src/vehicles/damage.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { planCourse } from '../src/activities/race-course.js';
import { planLocations } from '../src/world/locations.js';
import { nearestLanePoint } from '../src/roads/lane-graph.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

const same = (a, b, what) => assert(a === b, `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const SHOP = { type: 'garage', name: 'Shop', x: 0, z: 5 };
/** A street along x with the shop beside it, a person, a car and the tow truck. */
const LANE = { kind: 'lane', points: [{ x: -200, z: 0 }, { x: 200, z: 0 }], lengths: [0, 400], length: 400 };

const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key) };
};
const carLike = (type, hex) => ({ type, speed: 0, stale: false, stolen: true, owned: null, guided: false, slot: { hidden: false, color: new THREE.Color(hex) }, transform: createTransform() });

async function place(type = 'saloon', storage = memory(), now = Date.now) {
  const physics = await createPhysics();
  const cars = new Map([type, 'coupe'].map((name, i) => [i + 1, carLike(name, BODIES[name].colors[i])]));
  cars.get(1).transform.current.position.set(40, 0.6, 0);
  cars.get(2).transform.current.position.set(40, 0.6, 8);
  const said = [];
  const home = []; // cars of the city that were set back
  const body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.kinematicPositionBased());
  const collider = physics.world.createCollider(physics.RAPIER.ColliderDesc.capsule(0.5, 0.35), body);
  const transform = createTransform();
  transform.current.position.set(40, 0.85, 0);
  const player = {
    state: { vehicleId: null, yaw: 0, velocity: new THREE.Vector3() }, transform, collider, feet: 0.85, character: { root: new THREE.Group() },
    exitCar() { player.state.vehicleId = null; ctx.vehicles.drivenId = null; transform.current.position.copy(ctx.focus.position); },
    enterCar(id) { player.state.vehicleId = ctx.vehicles.drivenId = id; },
    teleport: (x, y, z) => transform.current.position.set(x, y + 0.85, z), face() {}, fixedUpdate() {},
  };
  const ctx = {
    physics, player, scene: new THREE.Scene(), locations: [SHOP], plan: { network: { graph: { edges: [LANE] } } }, focus: { position: new THREE.Vector3(40, 0.85, 0), velocity: new THREE.Vector3() },
    input: { source: 'keys', label: () => 'E' }, race: { active: false, atStart: false }, runs: { active: false, plans: { tow: { start: { x: 0, z: 0 } } } }, vitals: { down: false },
    police: { hunting: false, level: 0 }, towing: { state: { truckId: null, vehicleId: null } }, camera: new THREE.PerspectiveCamera(), cameraRig: { face() {} }, hud: { fade: (on) => said.push(on) },
    world: { materials: { plain: new THREE.MeshLambertMaterial() }, setIndoors: (y) => (ctx.indoors = y) }, indoors: null,
    vehicles: { drivenId: null, label: () => 'Car', isFlipped: () => false, holdStill() {}, visuals: { setLevel() {} } },
    entities: { get: (id, what) => (what === 'vehicle' ? cars.get(id) : cars.get(id).transform) },
  };
  const { vehicles } = ctx;
  Object.assign(vehicles, {
    add(kind, color) {
      const id = Math.max(...cars.keys()) + 1;
      cars.set(id, Object.assign(carLike(kind, color), { guided: true }));
      return id;
    },
    placeCar: (id, x, y, z) => cars.get(id).transform.current.position.set(x, y, z),
    specials: [...cars].filter(([, { type: kind }]) => WORLD.specials.includes(kind)).map(([id]) => id),
    returnToRoad() {}, raise() {}, setGuided: (id, on) => (cars.get(id).guided = on),
    returnHome: (id) => (cars.get(id).owned ? ctx.owned.store(id) : cars.get(id).away || home.push(id)),
  });
  Object.assign(vehicles.visuals, { dent() {}, mend() {}, setHidden: (slot, hidden, hex = null) => { slot.hidden = hidden; if (hex !== null) slot.color.setHex(hex); } });
  ctx.towing.release = () => Object.assign(ctx.towing.state, { truckId: null, vehicleId: null });
  ctx.hud.toast = (text) => said.push(text);
  ctx.traffic = { takeBack: () => false };
  ctx.openCars = () => said.push('cars');
  ctx.events = createEventBus();
  ctx.world.particles = { emit() {} };
  ctx.save = createSave(storage);
  ctx.ledger = createLedger(ctx.save, { now, locks: null, settle: () => new Promise((done) => setTimeout(done)) });
  ctx.deeds = createDeeds(ctx, { ledger: ctx.ledger });
  ctx.damage = createDamage(ctx);
  ctx.owned = createOwnedCars(ctx, { now });
  const garage = createGarage(ctx);
  const at = (x, z) => {
    const { vehicleId } = player.state;
    ctx.focus.position.set(x, 0.85, z);
    (vehicleId === null ? transform : cars.get(vehicleId).transform).current.position.set(x, 0.85, z);
  };
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) garage.inside ? garage.step(1 / 60) : garage.fixedUpdate(1 / 60); };
  const drive = (id, x = 40) => { player.enterCar(id); at(x, 0); run(0.1); };
  const stand = ({ x, z }) => {
    player.transform.current.position.set(x, garage.floor + 0.85, z);
    run(0.1);
    return garage.prompt();
  };
  const press = async () => {
    garage.act();
    run(0.5);
    for (let i = 0; i < 8; i++) await new Promise((done) => setTimeout(done)); // the desk asks the other tabs first
    run(0.5);
  };
  /** Drive up to the kerb and in. */
  const come = (id) => {
    drive(id, 60);
    at(3, 0);
    run(LONG);
    assert(garage.inside, 'not in');
  };
  return { ctx, garage, player, cars, at, run, drive, said, home, stand, press, come };
}
const LONG = GARAGE.seconds + GARAGE.dark + 0.1;

export default async function (test) {
  await test('garage: a car that stops at the kerb goes in, and comes out where it stood', async () => {
    const { ctx, garage, cars, at, run, drive, player } = await place();
    drive(1);
    same(garage.prompt(), '', 'far away');
    at(3, 0);
    cars.get(1).speed = 9;
    run(5);
    assert(!garage.inside, 'driving past is not stopping');
    assert(garage.claims && /stop here/.test(garage.prompt()), 'the prompt says how');
    cars.get(1).speed = 0;
    run(LONG);
    assert(garage.inside, 'not in');
    const { y } = cars.get(1).transform.current.position;
    assert(y < -GARAGE.below + 2 && y > -GARAGE.below, `the car stands in the room: ${y}`);
    same(player.state.vehicleId, null, 'the player walks');
    garage.show(false);
    same(ctx.indoors, -GARAGE.below, 'light of the room');
    garage.show(true);
    same(ctx.indoors, null, 'the start menu shows the street');
    const { x, z } = cars.get(1).transform.current.position;
    player.transform.current.position.set(x, player.transform.current.position.y, z + 1.5);
    run(0.1);
    assert(garage.prompt().includes(`Drive the ${CAR_NAMES.saloon} out`), garage.prompt());
    garage.act();
    run(0.5);
    assert(!garage.inside && player.state.vehicleId === 1, 'not driving');
    same(cars.get(1).transform.current.position.x, 3, 'where it stood');
    run(20);
    assert(!garage.inside, 'taken in again at once');
    same(garage.prompt(), '', 'nor does it ask');
    at(60, 0);
    run(0.1);
    at(3, 0);
    run(LONG);
    assert(garage.inside, 'once it has been away it may come again');
  });

  await test('garage: on foot by the door, with the key, and back', async () => {
    const { garage, at, run, player } = await place();
    garage.act();
    run(1);
    assert(!garage.inside, 'from far away');
    at(1, 4);
    run(0.1);
    same(garage.prompt(), 'E  Go into the garage', 'prompt');
    run(20);
    assert(!garage.inside, 'nobody is taken in who only walks past');
    garage.act();
    run(0.5);
    assert(garage.inside, 'not in');
    const { door } = garage.room;
    player.transform.current.position.set(door.x, player.transform.current.position.y, door.z);
    run(0.1);
    same(garage.does, 'Leave', 'button');
    garage.act();
    run(0.5);
    assert(!garage.inside && Math.hypot(player.transform.current.position.x - 1, player.transform.current.position.z - 4) < 0.01, 'back at the door');
  });

  await test('garage: the Haul Job keeps its start, and never both at once', async () => {
    const { ctx, garage, at, run, drive } = await place('towtruck');
    drive(1);
    at(2, 0);
    run(LONG * 2);
    assert(!garage.inside && !garage.claims && garage.prompt() === '', 'the tow truck at its start');
    at(RUNS.startReach + 2, 0);
    run(0.1);
    assert(garage.claims, 'beside the start');
    at(2, 0);
    ctx.towing.state = { truckId: 1, vehicleId: 2 };
    run(LONG);
    assert(garage.inside, 'with a car on its hook');
    assert(ctx.entities.get(2, 'transform').current.position.y < -50, 'that car is there too');
  });

  await test('garage: not while hunted, nor in a race or an activity, nor right after them', async () => {
    const { ctx, garage, at, run, drive } = await place();
    drive(1);
    at(3, 0);
    ctx.police.hunting = true;
    ctx.police.level = 1;
    run(LONG);
    assert(!garage.inside && /police/.test(garage.prompt()), 'hunted');
    Object.assign(ctx.police, { hunting: false, level: 0 });
    run(LONG);
    assert(!garage.inside, 'right after a new colour');
    for (const what of ['race', 'runs']) {
      at(60, 0);
      run(0.1);
      at(3, 0);
      ctx[what].active = true;
      run(LONG);
      same(garage.prompt(), '', what);
      assert(!garage.claims, `${what}: it does not stand in the way`);
      ctx[what].active = false;
      run(LONG);
      assert(!garage.inside, `${what}: just over`);
    }
    // They come after the player while it gets dark.
    at(60, 0);
    run(0.1);
    at(3, 0);
    run(GARAGE.seconds + 0.1);
    ctx.police.hunting = true;
    run(1);
    assert(!garage.inside, 'too late');
  });

  await test('garage: one in every city, and a car can stop there', () => {
    for (const seed of [1, 2, 9, 12, 32, 42]) {
      const plan = createCityPlan(seed);
      const shops = planLocations(plan, planCourse(plan)).filter((l) => l.type === 'garage');
      same(shops.length, 1, `seed ${seed}`);
      const lane = nearestLanePoint(plan.network.graph, shops[0].x, shops[0].z);
      assert(plan.terrain.isPaved(lane.x, lane.z), `seed ${seed}: no street`);
    }
  });

  await test('owning: the papers cost what they say, and without the money nothing happens', async () => {
    const { ctx, garage, cars, home, stand, press, come } = await place();
    come(1);
    const { desk } = garage.room;
    assert(/You have \$0/.test(stand(desk)), garage.prompt());
    await press();
    same(ctx.ledger.cars.length, 0, 'cars without money');
    ctx.ledger.earn(OWNING.price.saloon - 1);
    stand(desk);
    await press();
    same(ctx.ledger.cars.length, 0, 'one short');
    ctx.ledger.earn(11);
    stand(desk);
    await press();
    same(ctx.ledger.money, 10, 'money left');
    same(ctx.ledger.cars[0]?.[1].color, cars.get(1).slot.color.getHex(), 'its colour');
    same(home.join(), '1', 'the city gets its own car back');
    assert(!cars.get(1).owned && !cars.get(1).stolen, 'which is an ordinary one again');
    assert(/Bring a car/.test(stand(desk)), 'nothing more to buy');
  });

  await test('owning: my car comes out visible, with its colour and condition, and is marked while it is out', async () => {
    const storage = memory();
    const { ctx, garage, cars, player, stand, press, come, run } = await place('saloon', storage);
    ctx.ledger.earn(5000);
    come(1);
    stand(garage.room.desk);
    await press();
    const mine = [...cars.keys()].at(-1);
    const { x, z } = cars.get(mine).transform.current.position;
    assert(stand({ x, z: z + 1.4 }).includes(`Drive your ${CAR_NAMES.saloon} out`), garage.prompt());
    await press();
    same(player.state.vehicleId, mine, 'driving it');
    assert(!garage.inside && !cars.get(mine).slot.hidden && !cars.get(mine).guided, 'seen, and solid');
    same(ctx.owned.places.length, 0, 'no mark while I sit in it');
    player.exitCar();
    same(ctx.owned.places.length, 1, 'marked');
    const damage = (cars.get(mine).damage = soundCar());
    damage.bruise.front = 0.8;
    damage.lamps.back[1] = false;
    damage.harm.burst = 2;
    for (let i = 0; i < OWNING.look * 60 + 1; i++) ctx.owned.fixedUpdate(1 / 60);
    const { wear } = ctx.ledger.cars[0][1];
    assert(wear?.dents[0] === 0.8 && wear.lamps[3] === 0 && wear.burst === 2, `the save knows: ${JSON.stringify(wear)}`);
    come(mine);
    run(0.1);
    same(ctx.owned.places.length, 0, 'not marked in the garage');
    same(JSON.stringify(wearOf(cars.get(mine).damage)), JSON.stringify(wear), 'not repaired by itself');
    // The next visit, in another city.
    const next = await place('coupe', storage);
    next.come(1);
    const there = [...next.cars.keys()].at(-1);
    same(next.cars.get(there).type, 'saloon', 'it waits here too');
    same(next.cars.get(there).slot.color.getHex(), cars.get(mine).slot.color.getHex(), 'the same colour');
    same(JSON.stringify(wearOf(next.cars.get(there).damage)), JSON.stringify(wear), 'the same condition');
  });

  await test('owning: towed in it costs less, the truck can be bought, the police car cannot', async () => {
    assert(OWNING.towed <= 0.7, 'clearly less');
    const { ctx, garage, cars, stand, press, come } = await place('towtruck');
    ctx.ledger.earn(9000);
    ctx.towing.state = { truckId: 1, vehicleId: 2 };
    come(1);
    const { desk } = garage.room;
    assert(/towed in/.test(stand(desk)), garage.prompt());
    await press();
    same(9000 - ctx.ledger.money, Math.round(OWNING.price.coupe * OWNING.towed), 'price');
    same(ctx.towing.state.vehicleId, null, 'off the hook');
    stand(desk);
    await press();
    same(ctx.ledger.cars.map(([, car]) => car.type).sort().join(), 'coupe,towtruck', 'both');
    const other = await place('towtruck');
    other.ctx.ledger.earn(9000);
    other.cars.get(2).type = 'patrol';
    other.ctx.towing.state = { truckId: 1, vehicleId: 2 };
    other.come(1);
    assert(other.stand(other.garage.room.desk).includes(CAR_NAMES.towtruck), `the truck is still for sale: ${other.garage.prompt()}`);
    await other.press();
    assert(/Nobody sells/.test(other.stand(other.garage.room.desk)), other.garage.prompt());
    await other.press();
    same(other.ctx.ledger.cars.map(([, car]) => car.type).join(), 'towtruck', 'no police car');
    assert(cars.size > 2, 'cars were made');
  });

  await test('owning: four places, each car in a bay of its own, no fifth, and four more to buy', async () => {
    const { ctx, garage, cars, stand, press, come } = await place();
    ctx.ledger.earn(90000);
    for (let i = 0; i < OWNING.places; i++) {
      come(1);
      stand(garage.room.desk);
      await press();
      stand(garage.room.door);
      await press();
      assert(!garage.inside, 'outside');
    }
    const { money } = ctx.ledger;
    come(1);
    assert(/places are taken/.test(stand(garage.room.desk)), garage.prompt());
    await press();
    same(ctx.ledger.money, money, 'nothing is paid');
    const at = [...cars].filter(([, car]) => car.owned).map(([, car]) => car.transform.current.position.x);
    same(new Set(at).size, OWNING.places, 'bays');
    // The other four have a price, each its own, and are there for good.
    for (const [i, price] of OWNING.more.entries()) {
      const before = ctx.ledger.money;
      const closed = garage.room.barrier(OWNING.places + i);
      assert(stand(closed).includes(formatMoney(price)), `${i}: ${garage.prompt()}`);
      await press();
      same(`${before - ctx.ledger.money}, ${ctx.ledger.places}`, `${price}, ${OWNING.places + i + 1}`, 'one more place');
      assert(!/place/.test(stand(closed)), `sold twice: ${garage.prompt()}`);
      stand(garage.room.desk);
      await press();
      stand(garage.room.door);
      await press();
      come(1);
    }
    assert(garage.placeCost === null && ctx.ledger.cars.length === 8, 'full for good');
    assert(/All 8 places are taken/.test(stand(garage.room.desk)), garage.prompt());
    same(new Set([...cars].filter(([, car]) => car.owned).map(([, car]) => car.transform.current.position.x)).size, 8, 'eight bays');
  });

  await test('owning: the same car out in two tabs: what changed in one comes to the other, once, and nothing goes back', async () => {
    const at = { now: 1.8e12 };
    const storage = memory();
    const tabs = [await place('coupe', storage, () => at.now), await place('coupe', storage, () => at.now)];
    tabs[0].ctx.ledger.earn(9000);
    const [red, blue, grey] = BODIES.saloon.colors;
    const key = await tabs[0].ctx.ledger.buy({ type: 'saloon', color: red, wear: null }, 900);
    const cars = tabs.map(({ ctx, cars: all }) => {
      ctx.save.sync();
      return all.get(ctx.owned.takeOut(key, { x: 0, z: 0, dirX: 1, dirZ: 0 }));
    });
    /** Both tabs go on for a while, or only one while the other is hidden. */
    const go = (seconds, awake = [0, 1]) => {
      for (let i = 0; i < seconds * 60; i++) {
        at.now += 1000 / 60;
        for (const n of awake) tabs[n].ctx.owned.fixedUpdate(1 / 60);
      }
    };
    const colors = () => cars.map((car) => car.slot.color.getHex()).join();
    const wears = () => cars.map((car) => JSON.stringify(readWear(wearOf(car.damage))));
    const both = (what) => {
      go(OWNING.look * 3);
      const text = storage.getItem('open-world:save');
      go(OWNING.look * 5);
      same(storage.getItem('open-world:save'), text, `${what}: to and fro`);
      const [a, b] = wears();
      same(a, b, `${what}: condition in both tabs`);
      same(a, JSON.stringify(tabs[0].ctx.ledger.cars[0][1].wear), `${what}: in the save`);
    };
    const hit = (n, make) => make((cars[n].damage ??= soundCar()));
    go(1);
    cars[0].slot.color.setHex(blue);
    both('colour');
    same(colors(), `${blue},${blue}`, 'colour');
    hit(1, (d) => { d.bruise.left = 0.6; d.lamps.front[0] = false; d.harm.power = 0.8; d.harm.pull = 0.1; d.harm.burst = 1; });
    both('damage');
    assert(cars[0].damage?.harm.burst === 1 && cars[0].damage.harm.pull === 0.1 && !cars[0].damage.lamps.front[0], 'the other tab has it');
    // Each something else: both stay.
    cars[0].slot.color.setHex(grey);
    hit(1, (d) => (d.bruise.back = 0.4));
    both('colour here, a dent there');
    same(`${colors()} ${cars[0].damage.bruise.back}`, `${grey},${grey} 0.4`, 'both');
    // Both the same thing: the newer one.
    hit(0, (d) => (d.bruise.right = 0.2));
    go(1);
    hit(1, (d) => (d.bruise.right = 0.9));
    both('two dents');
    same(cars[0].damage.bruise.right, 0.9, 'the newer one');
    // Repaired and painted while the second tab is hidden; it wakes up, and then closes.
    assert(await tabs[0].ctx.ledger.work(key, { color: red, wear: null }, 100), 'paid');
    go(30, [0]);
    tabs[1].ctx.owned.note(); // closing, or the news of the storage
    go(1);
    both('repaired');
    same(`${colors()} ${wears()}`, `${red},${red} null,null`, 'the repair stays');
    // The same, with a dent in the old tab that it had not stored yet.
    hit(1, (d) => (d.bruise.front = 0.5));
    tabs[0].ctx.owned.note();
    go(6);
    hit(1, (d) => (d.bruise.front = 0.7));
    assert(await tabs[0].ctx.ledger.work(key, { wear: null }, 100), 'paid again');
    tabs[1].ctx.owned.note();
    both('repaired again');
    same(`${wears()}`, 'null,null', 'no older tab undoes it');
    // Given up in one tab: gone in the other, but nobody is thrown out of it.
    const id = [...tabs[1].cars].find(([, car]) => car === cars[1])[0];
    tabs[1].player.enterCar(id);
    assert(await tabs[0].garage.giveUp(key), 'given up');
    go(6);
    assert(!cars[1].slot.hidden && cars[0].slot.hidden, 'still under the driver');
    tabs[1].player.exitCar();
    go(6);
    assert(cars[1].slot.hidden, 'left, and gone');
  });

  await test('owning: one car out at a time, and one that was left goes home by itself', async () => {
    const { ctx, garage, cars, player, at, come } = await place('coupe');
    ctx.ledger.earn(9000);
    const keys = [];
    for (const color of BODIES.saloon.colors.slice(0, 2)) keys.push(await ctx.ledger.buy({ type: 'saloon', color, wear: null }, 900));
    const first = ctx.owned.takeOut(keys[0], { x: 0, z: 0, dirX: 1, dirZ: 0 });
    const second = ctx.owned.takeOut(keys[1], { x: 0, z: 0, dirX: 1, dirZ: 0 });
    same(ctx.owned.waiting.map(([key]) => key).join(), keys[0], 'the first one is home');
    assert(cars.get(first).slot.hidden && !cars.get(second).slot.hidden, 'and not in the street');
    const wait = (seconds) => { for (let i = 0; i < seconds * 60; i++) ctx.owned.fixedUpdate(1 / 60); };
    const { left } = OWNING;
    at(left.far - 20, 0);
    wait(left.seconds * 1.5);
    same(ctx.owned.waiting.length, 1, 'near by it waits');
    at(left.far + 20, 0);
    wait(left.seconds - 10);
    at(0, 0);
    wait(4);
    at(left.far + 20, 0);
    wait(left.seconds - 10);
    same(ctx.owned.waiting.length, 1, 'the player came back in between');
    wait(20);
    same(ctx.owned.waiting.length, 2, 'home');
    // Not while somebody drives it, and it is still theirs.
    ctx.owned.takeOut(keys[1], { x: 0, z: 0, dirX: 1, dirZ: 0 });
    player.enterCar(second);
    ctx.focus.position.set(900, 0, 0);
    wait(left.seconds + 10);
    same(ctx.owned.waiting.length, 1, 'driven');
    player.exitCar();
    come(1);
    same(ctx.ledger.cars.length, 2, 'both are kept');
    assert(garage.stands(keys[0]), 'in its bay');
  });

  await test('owning: R twice makes a car of my own drive again, but only the garage makes it as new', async () => {
    const { ctx, garage, cars, come } = await place('coupe');
    ctx.ledger.earn(5000);
    const key = await ctx.ledger.buy({ type: 'saloon', color: BODIES.saloon.colors[0], wear: { dents: [1, 0, 0.5, 0], lamps: [0, 1, 1, 1], power: 0.7, pull: 0.1, burst: 1 } }, 900);
    const id = ctx.owned.takeOut(key, { x: 0, z: 0, dirX: 1, dirZ: 0 });
    const full = repairPrice(ctx.ledger.cars[0][1]);
    ctx.damage.makeDrivable(id);
    ctx.owned.note();
    const { wear } = ctx.ledger.cars[0][1];
    same(JSON.stringify(wear), JSON.stringify({ dents: [1, 0, 0.5, 0], lamps: [0, 1, 1, 1], power: 1, pull: 0, burst: -1 }), 'what is left');
    const price = repairPrice(ctx.ledger.cars[0][1]);
    assert(price > 0 && price < full, `${price} of ${full}`);
    assert(!await garage.work(key, { wear: null }, price), 'not while it is in the streets');
    ctx.owned.store(id);
    come(1);
    const { money } = ctx.ledger;
    const events = [];
    ctx.events.on('money_changed', ({ sum, reason }) => events.push(`${reason} ${sum}`));
    assert(!await garage.work(key, { wear: null }, price - 5), 'never for more than was agreed');
    assert(await garage.work(key, { wear: null }, price), 'repaired');
    assert(await garage.work(key, { color: PAINTS.pine }, OWNING.paint.saloon), 'painted');
    same(ctx.ledger.money, money - price - OWNING.paint.saloon, 'paid');
    same(events.join(), `repair ${-price},paint ${-OWNING.paint.saloon}`, 'told');
    assert(!cars.get(id).damage && cars.get(id).slot.color.getHex() === PAINTS.pine, 'the car in its bay shows it');
    assert(!await garage.work(key, { color: 0xff00ff }, 9999), 'no loud colour');
    await ctx.ledger.spend(ctx.ledger.money);
    assert(!await garage.work(key, { color: PAINTS.moss }, OWNING.paint.saloon), 'without money');
  });

  await test('free garage: papers, repair and colour cost nothing, and nothing is paid back for a free car', async () => {
    const { ctx, garage, come } = await place('coupe');
    const events = [];
    ctx.events.on('money_changed', ({ reason }) => events.push(reason));
    ctx.settings = { values: { freeGarage: true } };
    ctx.ledger.earn(50);
    const wear = { dents: [1, 0, 0, 0], lamps: [0, 1, 1, 1], power: 1, pull: 0, burst: -1 };
    const free = await ctx.ledger.buy({ type: 'saloon', color: BODIES.saloon.colors[0], wear, free: 1 }, 0);
    const paid = await ctx.ledger.buy({ type: 'coupe', color: BODIES.coupe.colors[0], wear }, 10);
    come(1);
    assert(await garage.work(free, { wear: null }, 0) && await garage.work(free, { color: PAINTS.pine }, 0), 'worked on');
    same(ctx.ledger.money, 40, 'nothing paid');
    ctx.settings.values.freeGarage = false;
    assert(!await garage.work(paid, { wear: null }, 0), 'switched off, it costs again');
    ctx.ledger.change(free, { color: PAINTS.moss });
    assert(await garage.giveUp(free), 'given up');
    same(ctx.ledger.money, 40, 'nothing back for the free one');
    assert(await garage.giveUp(paid) && ctx.ledger.money > 40, 'as ever for the other');
    same(events.join(), 'given_up', 'told');
  });

  await test('owning: of each special there is only one, in every tab and on every visit', async () => {
    for (const type of WORLD.specials) {
      const storage = memory();
      const first = await place(type, storage);
      first.ctx.ledger.earn(20000, { first: `deed:0:${type}` });
      const second = await place(type, storage); // another tab, open since before
      same(second.cars.get(1).slot.hidden, false, 'for everybody until somebody buys it');
      first.come(1);
      first.stand(first.garage.room.desk);
      await first.press();
      same(first.ctx.ledger.cars.length, 1, `${type}: bought`);
      assert(first.cars.get(1).slot.hidden && first.cars.get(1).guided && !first.home.includes(1), `${type}: it stands at its kerb again`);
      assert(!first.cars.get(2).slot.hidden && !first.home.length, 'another car is gone too');
      // Whoever sits in it in the other tab may go on, but gets no papers.
      second.ctx.save.sync();
      second.drive(1, 60);
      second.ctx.owned.fixedUpdate(1);
      same(second.cars.get(1).slot.hidden, false, 'nobody is thrown out');
      second.come(1);
      assert(/only one/.test(second.stand(second.garage.room.desk)), second.garage.prompt());
      await second.press();
      same(await second.ctx.ledger.buy({ type, color: BODIES[type].colors[0], wear: null }, 1), null, 'two of one kind');
      second.stand(second.garage.room.door);
      await second.press();
      second.player.exitCar();
      second.ctx.owned.fixedUpdate(1);
      same(second.cars.get(1).slot.hidden, true, 'left, and still there');
      const third = await place(type, storage);
      same(third.cars.get(1).slot.hidden, true, 'the next visit');
      const [[key]] = third.ctx.ledger.cars;
      assert(await third.garage.giveUp(key), 'given up');
      third.ctx.owned.fixedUpdate(1);
      same(third.cars.get(1).slot.hidden, true, 'back in the same visit');
      same((await place(type, storage)).cars.get(1).slot.hidden, false, 'back on the next one');
    }
  });

  await test('owning: more cars than bays: all of them can be driven out or given up', async () => {
    const storage = memory();
    const cars = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`car${i}-1`, { type: 'saloon', color: BODIES.saloon.colors[0], wear: null, at: i + 1 }]));
    storage.setItem('open-world:save', JSON.stringify({ version: SAVE_VERSION, owning: { cars } }));
    const { ctx, garage, player, stand, press, come, run } = await place('coupe', storage);
    let opened = 0;
    ctx.openCars = () => (opened += 1);
    come(1);
    assert(/places are taken/.test(stand(garage.room.desk)), garage.prompt());
    await press();
    stand(garage.room.bench);
    await press();
    same(opened, 2, 'the page about them');
    const waiting = ctx.owned.waiting.filter(([key]) => !garage.stands(key));
    same(waiting.length, 6 - OWNING.places, 'without a bay');
    assert(await garage.giveUp('car0-1'), 'one from a bay given up');
    same(ctx.ledger.money, Math.round(OWNING.price.saloon * OWNING.giveUp), 'money for it');
    assert(garage.stands(waiting[0][0]), 'the next one has its bay');
    garage.takeOut(waiting[1][0]);
    run(0.5);
    assert(!garage.inside && ctx.owned.keyOf(player.state.vehicleId) === waiting[1][0], 'driven out');
  });
}
