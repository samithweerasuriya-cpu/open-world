import { DEEDS, FIRES, JUMPS, OWNING } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createRng } from '../src/core/rng.js';
import { createDeeds, DEED_LIST } from '../src/owning/deeds.js';
import { canOwn, createLedger, readOwning } from '../src/owning/ledger.js';
import { nearestRoad } from '../src/roads/nearest-road.js';
import { createSave } from '../src/save/save.js';
import { readSaveFile } from '../src/save/save-file.js';
import { createPhysics, COLLISION } from '../src/core/physics.js';
import { createBuggyJumps } from '../src/vehicles/buggy-jumps.js';
import { wildSpot } from '../src/vehicles/vehicles.js';
import { BODIES } from '../src/vehicles/car-models.js';
import { createCarBody, driveCar, rideHeight } from '../src/vehicles/car-physics.js';
import { planFires, reachOf } from '../src/vehicles/fire-engine.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

export default async function (test) {
  await test('every special asks for a deed, has a rumour and can then be owned', () => {
    for (const type of WORLD.specials) {
      assert(DEED_LIST[type]?.rumour && DEED_LIST[type].need > 0 && canOwn(type), type);
      assert(!(type in WORLD.vehicles) && !(type in WORLD.rare), `${type} is in the traffic`);
      assert((DEED_LIST[type].rumour.match(/\. /g) ?? []).length <= 1, `${type}: a rumour is short`);
    }
    assert(Object.keys(DEED_LIST).every((type) => WORLD.specials.includes(type)), 'a deed for nothing');
  });

  await test('a deed counts as often as it takes, pays once and stays done, in a save file too', () => {
    const kept = new Map();
    const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) };
    const visit = () => {
      const events = createEventBus();
      const save = createSave(storage);
      const ledger = createLedger(save);
      const said = [];
      const deeds = createDeeds({ events, save, plan: { seed: 1 }, hud: { toast: (text) => said.push(text) } }, { ledger });
      return { events, save, ledger, deeds, said };
    };
    const one = visit();
    assert(one.deeds.isOpen('saloon') && !one.deeds.isOpen('firetruck'), 'only the special is closed');
    for (let i = 1; i < DEED_LIST.firetruck.need; i++) one.events.emit('fire_put_out', { position: {} });
    assert(!one.deeds.isOpen('firetruck') && one.ledger.money === 0, 'too early');
    one.events.emit('fire_put_out', { position: {} });
    assert(one.deeds.isOpen('firetruck') && one.ledger.money === DEEDS.reward, `paid ${one.ledger.money}`);
    for (let i = 0; i < 9; i++) one.events.emit('fire_put_out', { position: {} });
    assert(one.ledger.money === DEEDS.reward && one.said.length === DEED_LIST.firetruck.need, 'paid again');
    one.deeds.dispose();
    const two = visit();
    assert(two.deeds.isOpen('firetruck') && two.deeds.rumours.find(({ type }) => type === 'firetruck').done, 'forgotten on the next visit');
    assert(readSaveFile(two.save.toFile()), 'the save file is refused');
    const other = createSave({ getItem: () => null, setItem() {}, removeItem() {} });
    assert(other.replace(other.checkFile(two.save.toFile()).data) !== undefined);
  });

  await test('what is done of a deed stays: over a reload, in a save file, and with several tabs, which are paid once', () => {
    const kept = new Map();
    const storageOf = (map) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) });
    const visit = (storage = storageOf(kept), seed = 1) => {
      const events = createEventBus();
      const save = createSave(storage);
      const ledger = createLedger(save);
      const deeds = createDeeds({ events, save, plan: { seed }, hud: { toast() {} } }, { ledger });
      return { events, save, ledger, deeds };
    };
    for (const [type, { event, need, each = 1 }] of Object.entries(DEED_LIST)) {
      kept.clear();
      let square = 0;
      const step = ({ events }) => events.emit(event, { position: {}, ...(each > 1 && { steps: Array.from({ length: each }, () => `${square++}--3`) }) });
      const tabs = [visit(), visit()];
      for (let i = 0; i < need - 1; i++) step(i % 3 === 2 ? visit() : tabs[i % 2]); // each third one after a reload
      assert(tabs.every(({ save, ledger }) => (save.sync(), ledger.money === 0)), `${type}: too early`);
      // The same through a file.
      const file = readSaveFile(visit().save.toFile());
      const other = visit(storageOf(new Map([['open-world:save', JSON.stringify(file.data)]])));
      if (each > 1) {
        assert(other.deeds.stepsHere(type).length === (need - 1) * each && other.deeds.stepsHere(type).includes('0--3'), 'the squares are known');
        other.events.emit(event, { position: {}, steps: other.deeds.stepsHere(type).slice(0, each) });
        assert(!other.deeds.isOpen(type), 'the same stretch counts twice');
        assert(visit(undefined, 2).deeds.stepsHere(type).length === 0, 'squares of another city');
      }
      step(other);
      assert(other.deeds.isOpen(type) && other.ledger.money === DEEDS.reward, `${type}: lost on the way: ${other.ledger.stepsOf(type).length}`);
      step(tabs[1]);
      step(tabs[0]);
      const after = visit();
      assert(after.deeds.isOpen(type) && after.ledger.money === DEEDS.reward, `${type}: paid ${after.ledger.money}`);
      assert(after.ledger.stepsOf(type).length === 0, 'the steps are kept for nothing');
    }
  });

  await test('too many claims: papers, places and steps are the last to go', () => {
    const first = Object.fromEntries(Array.from({ length: OWNING.save.claims + 50 }, (_, i) => [`trapa:${i}`, 1]));
    Object.assign(first, { 'place:0:0': 1, 'deed:0:buggy': 1, 'did:1:icecream-a-b': 1 });
    const read = readOwning({ paid: { first } }).paid.first;
    assert(Object.keys(read).length === OWNING.save.claims && read['place:0:0'] && read['deed:0:buggy'] && read['did:1:icecream-a-b'], 'lost');
  });

  await test('fires burn beside streets, apart, and the same for a seed', () => {
    for (const seed of [1, 7, 12]) {
      const plan = createCityPlan(seed);
      const fires = planFires(plan);
      assert(fires.length >= DEED_LIST.firetruck.need + 2, `seed ${seed}: ${fires.length} fires`);
      assert(JSON.stringify(fires) === JSON.stringify(planFires(createCityPlan(seed))), `seed ${seed}: not the same`);
      for (const [i, fire] of fires.entries()) {
        assert(nearestRoad(plan.network, fire.x, fire.z).beyond < FIRES.beside, `seed ${seed}: out of reach`);
        assert(fires.slice(i + 1).every((other) => Math.hypot(other.x - fire.x, other.z - fire.z) >= FIRES.apart), `seed ${seed}: too close`);
      }
    }
    const { hull, clearance, cannon } = BODIES.firetruck;
    const far = reachOf(cannon[1] + hull / 2 + clearance, FIRES.jet);
    assert(far > 14 && far < 24, `the water reaches ${far} m`);
  });

  await test('the sweeper turns almost on the spot, and stays on its wheels at full speed', async () => {
    const physics = await createPhysics();
    const { world, RAPIER } = physics;
    world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
    /** Metres its middle needs for a full circle, and the least it stood upright. */
    const circle = (type, pace) => {
      const car = createCarBody(physics, type);
      car.rigid.setEnabled(true);
      car.rigid.setTranslation({ x: 0, y: rideHeight(type), z: 0 }, true);
      let [x0, x1, upright] = [Infinity, -Infinity, 1];
      for (let i = 0; i < 60 * 25; i++) {
        const { x: vx, z: vz } = car.rigid.linvel();
        driveCar(car, { throttle: Math.hypot(vx, vz) < pace ? 0.6 : 0, steer: i > 240 || pace < 3 ? 1 : 0, handbrake: false, offRoad: false, flooded: false });
        physics.step();
        const { x } = car.rigid.translation();
        const q = car.rigid.rotation();
        upright = Math.min(upright, 1 - 2 * (q.x * q.x + q.z * q.z));
        if (i > 360) [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
      }
      car.rigid.setEnabled(false);
      return { wide: x1 - x0, upright };
    };
    const [sweeper, van] = [circle('sweeper', 1.5), circle('icecream', 1.5)];
    assert(sweeper.wide < 2.6 && van.wide > sweeper.wide * 2.5, `sweeper ${sweeper.wide.toFixed(1)} m, van ${van.wide.toFixed(1)} m`);
    const fast = circle('sweeper', 40);
    assert(fast.upright > 0.9 && circle('icecream', 40).upright > 0.85, `leans to ${fast.upright.toFixed(2)}`);
  });

  await test('the buggy waits on level ground in the wasteland of every city, the same for a seed', () => {
    for (const seed of [1, 2, 3, 7, 12, 40]) {
      const plan = createCityPlan(seed);
      const spot = wildSpot(plan, createRng(seed, 'test'));
      assert(spot && spot.x > plan.network.cityRect.x1 && !plan.terrain.isPaved(spot.x, spot.z), `seed ${seed}: no place`);
      assert(JSON.stringify(spot) === JSON.stringify(wildSpot(plan, createRng(seed, 'test'))), `seed ${seed}: not the same`);
    }
  });

  await test('the springs of the buggy throw it up, it lands on its wheels, and only a long jump counts', async () => {
    const physics = await createPhysics();
    const { world, RAPIER } = physics;
    world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
    const fly = (type, pace) => {
      const car = createCarBody(physics, type);
      car.rigid.setEnabled(true);
      car.rigid.setTranslation({ x: 0, y: rideHeight(type), z: 0 }, true);
      const events = createEventBus();
      const jumps = [];
      events.on('long_jump', ({ metres }) => jumps.push(metres));
      let pressed = false;
      const transform = { current: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } } };
      const vehicle = { type, car, placements: 0 };
      const springs = createBuggyJumps({ events, hud: { toast() {} }, vehicles: { drivenId: 1 }, input: { wasPressed: () => pressed }, entities: { get: (id, what) => (what === 'vehicle' ? vehicle : transform) } });
      let high = 0;
      for (let i = 0; i < 60 * 12; i++) {
        const { x, z } = car.rigid.linvel();
        pressed = i === 60 * 9;
        driveCar(car, { throttle: Math.hypot(x, z) < pace && i < 60 * 9 ? 1 : 0, steer: 0, handbrake: false, offRoad: false, flooded: false });
        springs.fixedUpdate(1 / 60);
        physics.step();
        transform.current = { position: { ...car.rigid.translation() }, rotation: { ...car.rigid.rotation() } };
        if (i > 60 * 9) high = Math.max(high, transform.current.position.y - rideHeight(type));
      }
      const q = transform.current.rotation;
      car.rigid.setEnabled(false);
      return { jumps, high, upright: 1 - 2 * (q.x * q.x + q.z * q.z), offered: springs.offered };
    };
    const [stood, fast, saloon] = [fly('buggy', 0), fly('buggy', 28), fly('saloon', 28)];
    assert(stood.high > 1 && !stood.jumps.length && stood.upright > 0.99, `standing: ${JSON.stringify(stood)}`);
    assert(fast.jumps.length === 1 && fast.jumps[0] > JUMPS.long && fast.upright > 0.99, `fast: ${JSON.stringify(fast)}`);
    assert(!saloon.offered && saloon.high < 0.1 && !saloon.jumps.length, `saloon: ${JSON.stringify(saloon)}`);
  });
}
