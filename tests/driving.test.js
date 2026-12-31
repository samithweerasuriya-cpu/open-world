import * as THREE from 'three';
import { readRunChallenge, runLink } from '../src/activities/challenge.js';
import { createRunRecords, createSideRuns, planRuns, resultText, RUN_KINDS, RUN_RULES } from '../src/activities/side-runs.js';
import { DAMAGE, RUMBLE, RUNS } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { singleOfLevel } from '../src/core/single-settings.js';
import { createInput } from '../src/input/input.js';
import { createRumble, rumbleFor } from '../src/input/rumble.js';
import { readSaveFile, SAVE_VERSION, writeSaveFile } from '../src/save/save-file.js';
import { BODIES, buildCarGeometry } from '../src/vehicles/car-models.js';
import { createWrecks, pushIn, bendable, refine } from '../src/vehicles/car-wrecks.js';
import { beamLeft, createDamage, hitStrength, soundCar, takeHit } from '../src/vehicles/damage.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { planLocations } from '../src/world/locations.js';
import { planCourse } from '../src/activities/race-course.js';
import { CAR_NAMES } from '../src/names.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { assert } from './run.js';

const equal = (is, should, what) => assert(is === should, `${what}: ${is}, not ${should}`);

/** What came with the first part of v0.2: damage, vibration, and small activities. None of it changes how a car drives. */
export default async function drivingTests(test) {
  await test('a hit marks the side it came from, breaks glass and lamps there, and leaves the rest', () => {
    const { width, length } = BODIES.saloon;
    const state = soundCar();
    equal(takeHit(state, 'saloon', { x: -0.7, y: 0, z: -length / 2 }, 0.3).side, 'front', 'side');
    assert(!state.lamps.front[0] && state.lamps.front[1], 'the left lamp only');
    equal(beamLeft(state), 0.5, 'light left');
    equal(state.panes.front, 0, 'glass after a light hit');
    equal(takeHit(state, 'saloon', { x: 0, y: 0, z: -length / 2 }, 0.5).glass, null, 'cracked is not broken');
    equal(state.panes.front, 1, 'windscreen');
    equal(takeHit(state, 'saloon', { x: 0, y: 0, z: -length / 2 }, 0.5).glass, 'front', 'broken once');
    equal(takeHit(state, 'saloon', { x: 0, y: 0, z: -length / 2 }, 0.5).glass, null, 'and not twice');
    equal(takeHit(state, 'saloon', { x: width / 2, y: 0, z: 0.2 }, 0.1).side, 'right', 'other side');
    assert(state.panes.back === 0 && state.panes.left === 0 && state.lamps.back.every(Boolean), 'untouched sides');
    assert(hitStrength(1) === 0 && hitStrength(50) === 1 && hitStrength(5) > 0, 'strengths');
  });

  /** Seven saloons with real wrecks, and nothing else of the game. */
  const garage = () => {
    const paint = () => new THREE.MeshBasicMaterial();
    const wrecks = createWrecks(new THREE.Scene(), { saloon: buildCarGeometry('saloon') }, { paint: paint(), trim: paint(), glass: paint() });
    const cars = new Map(Array.from({ length: DAMAGE.cars + 1 }, (_, id) => [id, {
      vehicle: { type: 'saloon', slot: { id: 'saloon', color: new THREE.Color(), wreck: null }, car: null, damage: null },
      transform: { current: { position: new THREE.Vector3(id * 10, 0.6, 0), rotation: new THREE.Quaternion() } },
    }]));
    const events = createEventBus();
    const puffs = [];
    const made = []; // the slot of every dent
    const damage = createDamage({
      events, camera: { position: new THREE.Vector3() }, world: { particles: { emit: (...what) => puffs.push(what) } }, vehicles: { visuals: { dent: (slot, ...hit) => { made.push(slot); return wrecks.dent(slot, ...hit); }, mend: wrecks.mend } },
      entities: { get: (id, name) => cars.get(id)[name], all: (name) => new Map([...cars].map(([id, parts]) => [id, parts[name]])) },
    });
    const crash = (vehicleId, lost, x = 0) => {
      const { position } = cars.get(vehicleId).transform.current;
      events.emit('vehicle_collided', { vehicleId, otherId: null, impulse: lost * HANDLING.saloon.mass, position, point: { x: position.x + x, y: 0.6, z: -BODIES.saloon.length / 2 } });
    };
    /** One drawn frame, with as many physics steps as given. */
    const frame = (steps = 1) => { for (let i = 0; i < steps; i++) damage.fixedUpdate(1 / 60); damage.update(); };
    const wait = (seconds) => { for (let i = 0; i < seconds * 60; i++) frame(); };
    return { cars, events, damage, crash, frame, wait, puffs, made, of: (id) => cars.get(id).vehicle };
  };

  await test('two cars that meet are both dented, one in each drawn frame, however many steps it has', () => {
    for (const steps of [1, 2, 5]) { // 60 fps, 30 fps, and after a slow frame
      const { damage, frame, of, events, cars, made } = garage();
      const { position } = cars.get(0).transform.current;
      events.emit('vehicle_collided', { vehicleId: 0, otherId: 1, impulse: 10 * HANDLING.saloon.mass, position, point: { x: position.x, y: 0.6, z: position.z - 2 } });
      assert(of(0).damage && of(1).damage, 'hurt only later');
      for (let i = 0; i < steps; i++) damage.fixedUpdate(1 / 60);
      equal(made.length, 0, `${steps} steps: dents made in a physics step`);
      for (const [n, wanted] of [1, 2, 2, 2].entries()) {
        if (n) frame(steps);
        else damage.update();
        equal(made.length, wanted, `${steps} steps in a frame: dents after frame ${n + 1}`);
      }
      assert(of(0).slot.wreck && of(1).slot.wreck && made[0] !== made[1], 'one was forgotten, or one was made twice');
    }
  });

  await test('a dent is as deep as before when it had to wait, and a car repaired in between gets none', () => {
    const { damage, wait, of, events, cars, made, crash } = garage();
    for (const lost of [4, 7, 10]) crash(0, lost); // three hits before the next picture
    wait(0.2);
    equal(made.length, 3, 'dents of three hits');
    events.emit('vehicle_collided', { vehicleId: 2, otherId: 3, impulse: 10 * HANDLING.saloon.mass, position: cars.get(2).transform.current.position });
    damage.mend(3);
    wait(0.1);
    assert(of(2).slot.wreck && !of(3).slot.wreck, 'a repaired car got its dent afterwards');
  });

  await test('a car that makes room for a newer wreck is whole again in every way, and stops smoking', () => {
    const { crash, wait, puffs, of } = garage();
    crash(0, 14);
    wait(1);
    assert(of(0).damage && of(0).slot.wreck && puffs.some(([kind]) => kind === 'smoke' || kind === 'soot'), 'the first one does not smoke');
    for (let id = 1; id <= DAMAGE.cars; id++) {
      crash(id, 3);
      wait(1);
    }
    assert(of(0).slot.wreck === null && of(0).damage === null && beamLeft(of(0).damage) === 1, `looks whole, but ${JSON.stringify(of(0).damage)}`);
    puffs.length = 0;
    wait(1);
    assert(!puffs.some(([kind]) => kind === 'smoke' || kind === 'soot'), 'still smokes');
  });

  await test('lamps go by the whole crash: one in a light one, both only in a hard one, and half the light stays', () => {
    const { crash, wait, of } = garage();
    const dark = (id) => of(id).damage.lamps.front.filter((works) => !works).length;
    crash(0, 13 / 3.6 + 0.4); // straight on, a little over the least that breaks a lamp
    equal(dark(0), 1, 'after a light hit');
    wait(1);
    crash(0, 5, 0.6);
    equal(dark(0), 1, 'after a second light one on the other side');
    for (const lost of [3, 5, 7, 9.5]) { // the same crash, a little harder with each step
      crash(1, lost);
      wait(1 / 60);
    }
    equal(dark(1), 2, 'after a hard crash over several steps');
    assert(beamLeft(of(0).damage) === 0.5 && beamLeft(of(1).damage) === 0.5, 'light on the road');
  });

  await test('dents push inwards, never further than allowed, and faces stay joined', () => {
    for (const id in BODIES) {
      const { width, length } = BODIES[id];
      const { count, position } = refine(buildCarGeometry(id).paint, bendable(id, 'paint'));
      assert(count % 3 === 0 && count < 40000, `${id}: ${count} corners`);
      const moved = position.slice();
      const at = { x: 0.5, y: 0, z: -length / 2 };
      for (let i = 0; i < 12; i++) pushIn(moved, position, count, at, 1);
      const places = new Map();
      let most = 0;
      for (let i = 0; i < count * 3; i += 3) {
        const far = Math.hypot(moved[i] - position[i], moved[i + 2] - position[i + 2]);
        most = Math.max(most, far);
        assert(far <= DAMAGE.dent.most + 1e-4 && Math.abs(moved[i]) <= width / 2 + 0.3, `${id}: ${far}`);
        const key = [0, 1, 2].map((k) => Math.round(position[i + k] * 1e4)).join();
        const now = [0, 1, 2].map((k) => moved[i + k]);
        const other = places.get(key);
        if (other) assert(other.every((v, k) => Math.abs(v - now[k]) < 2e-3), `${id}: a gap at ${key}`);
        else places.set(key, now);
      }
      assert(most > 0.1, `${id}: only ${most}`);
    }
  });

  await test('the gamepad shakes with the strength of a crash, and only while it is used and wanted', () => {
    assert(rumbleFor(RUMBLE.crash.from - 1, RUMBLE.crash) === null, 'a touch');
    assert(rumbleFor(3000, RUMBLE.crash).strong < rumbleFor(12000, RUMBLE.crash).strong && rumbleFor(1e6, RUMBLE.crash).strong === 1);
    const events = createEventBus();
    const played = [];
    const pad = { vibrationActuator: { playEffect: (kind, how) => (played.push(how), Promise.resolve()) } };
    const ctx = { events, input: { source: 'keys' }, settings: { values: { padVibrate: true } }, player: { state: { vehicleId: 4 } } };
    createRumble(ctx, () => pad);
    const crash = (vehicleId) => events.emit('vehicle_collided', { vehicleId, otherId: null, impulse: 20000 });
    crash(4);
    equal(played.length, 0, 'with the keyboard');
    ctx.input.source = 'pad';
    crash(9);
    equal(played.length, 0, 'another car');
    crash(4);
    equal(played.length, 1, 'own crash');
    ctx.settings.values.padVibrate = false;
    crash(4);
    equal(played.length, 1, 'switched off');
  });

  const setup = () => {
    const input = createInput(document.createElement('canvas'));
    input.enabled = true;
    const kept = {};
    const car = { speed: 0, type: 'saloon' };
    const told = [];
    const events = createEventBus();
    const ctx = {
      input, events, plan: { seed: 1 }, race: { phase: 'idle', active: false, atStart: false, stop() {} }, world: { propBodies: { restore: () => (told.push('restored'), []) } }, player: { state: { vehicleId: 5 } }, focus: { position: { x: 0, z: 0 } },
      entities: { get: () => car }, hud: { toast: (text) => told.push(text), flash: () => told.push('flash') }, save: { get: (key, other) => kept[key] ?? other, set: (key, value) => (kept[key] = value) },
    };
    const stops = [{ name: 'A', x: 200, z: 0 }, { name: 'B', x: 400, z: 0 }];
    const runs = createSideRuns(ctx, { delivery: { start: { x: 0, z: 0 }, stops }, smash: { start: { x: 0, z: 300 }, stops: [] } });
    const go = (x, z, steps = 1) => {
      Object.assign(ctx.focus.position, { x, z });
      for (let i = 0; i < steps; i++) {
        runs.fixedUpdate(1 / 60);
        input.endFixedStep();
      }
    };
    return { ctx, runs, go, car, events, input, kept, told };
  };

  await test('parcels count when the car stops at each place in order, and the time is kept', () => {
    const { runs, go, car, input, kept } = setup();
    go(0, 0);
    equal(runs.atStart, 'delivery', 'start');
    input.press('start_race');
    go(0, 0, 60);
    assert(runs.active && runs.target.name === 'A', 'not running');
    go(400, 0);
    equal(runs.index, 0, 'out of order');
    car.speed = 12;
    go(200, 0);
    equal(runs.index, 0, 'driving past');
    car.speed = 1;
    go(200, 0);
    equal(runs.target.name, 'B', 'the next');
    go(400, 0, 1);
    assert(runs.phase === 'finished' && runs.record && runs.result.value > 1 && runs.result.value < 1.2, JSON.stringify(runs.result));
    assert(kept.runs[RUN_RULES][1].delivery > 1, JSON.stringify(kept));
  });

  await test('breaking things counts only what the own car hits, for a minute, and more is better', () => {
    const { runs, go, events, input, ctx } = setup();
    go(0, 300);
    input.press('start_race');
    go(0, 300);
    for (const vehicleId of [5, 5, null, 7]) events.emit('prop_hit', { type: 'bin', vehicleId, strength: 5, position: {} });
    equal(runs.count, 2, 'count');
    go(0, 600, RUNS.smash.seconds * 60 + 2);
    assert(runs.phase === 'finished' && runs.result.value === 2 && runs.best === 2, JSON.stringify(runs.result));
    assert(!runs.records.submit('smash', 1) && runs.records.submit('smash', 3), 'more is better');
    assert(runs.records.submit('delivery', 80) && !runs.records.submit('delivery', 90) && runs.records.submit('delivery', 70), 'faster is better');
    ctx.race.active = true;
    go(0, 300);
    equal(runs.phase, 'idle', 'during the race');
  });

  await test('a minute of breaking starts with everything standing, behind a flash', () => {
    const { go, input, told } = setup();
    for (let i = 0; i < 2; i++) {
      go(0, 300);
      input.press('start_race');
      told.length = 0;
      go(0, 300);
      equal(told.join(), 'flash,restored', `run ${i + 1}`);
      input.press('restart_race');
      go(0, 300);
    }
  });

  await test('a parcel round ends at the longest time the save can keep', () => {
    const { runs, go, input, kept, told } = setup();
    go(0, 0);
    input.press('start_race');
    go(0, 0);
    runs.time = RUN_KINDS.delivery.most - 0.5;
    go(100, 0, 40);
    assert(runs.phase === 'idle' && told.some((text) => /time is up/i.test(text)), `${runs.phase}, ${told}`);
    assert(!runs.records.submit('delivery', 3700) && !kept.runs, 'stored');
  });

  await test('an activity can be stopped on foot, and another car is told that it does not count', () => {
    const { ctx, runs, go, input, events, told } = setup();
    const begin = () => {
      ctx.player.state.vehicleId = 5;
      go(0, 0);
      input.press('start_race');
      go(0, 0);
      assert(runs.active, 'not running');
    };
    begin();
    ctx.player.state.vehicleId = 6;
    events.emit('vehicle_entered', { vehicleId: 6 });
    assert(runs.wrongCar && told.some((text) => text.includes(CAR_NAMES.saloon)), `${told}`);
    ctx.player.state.vehicleId = null;
    go(50, 0);
    assert(!runs.wrongCar && runs.active, 'on foot');
    input.press('restart_race');
    go(50, 0);
    equal(runs.phase, 'idle', 'after T on foot');
  });

  await test('places of the activities lie on streets, apart from each other, and are the same every time', () => {
    for (const seed of [1, 42]) {
      const plan = createCityPlan(seed);
      const locations = planLocations(plan, planCourse(plan));
      const { delivery, smash } = planRuns(plan, locations.filter((l) => !['delivery', 'smash'].includes(l.type)));
      equal(delivery.stops.length, RUNS.delivery.stops, `stops of ${seed}`);
      assert(Math.hypot(delivery.start.x - smash.start.x, delivery.start.z - smash.start.z) > RUNS.startReach * 2, 'both starts at one place');
      let before = delivery.start;
      for (const stop of delivery.stops) {
        assert(Math.hypot(stop.x - before.x, stop.z - before.z) > RUNS.delivery.apart && plan.terrain.isPaved(stop.x, stop.z), `${seed}: ${stop.name}`);
        before = stop;
      }
      const mark = locations.find((l) => l.type === 'delivery');
      assert(mark.x === delivery.start.x && mark.z === delivery.start.z, 'the map shows another place');
    }
  });

  await test('links to an activity come back, and damaged ones are ignored', () => {
    for (const run of [{ seed: 7, kind: 'smash', value: 23 }, { seed: 42, kind: 'delivery', value: 83.417 }]) {
      const read = readRunChallenge(new URL(runLink(run, 'https://example.org/open-world/?debug=1')).search);
      assert(read.current && read.kind === run.kind && read.value === run.value && read.seed === run.seed, JSON.stringify(read));
    }
    const rules = RUN_RULES.replaceAll('.', '-');
    for (const bad of ['', 'smash', `smash-0-${rules}`, `jump-20-${rules}`, `constructor-20-${rules}`, `smash-20-${rules}-1`, `smash-99999-${rules}`, `delivery-10-${rules}`]) {
      assert(readRunChallenge(`?seed=7&run=${encodeURIComponent(bad)}`) === null, `accepted ${bad}`);
    }
    equal(readRunChallenge('?run=smash-20-1-1').current, false, 'an old one');
    equal(readRunChallenge(`?run=smash-20-${rules.replace(/\d+$/, '9999')}`).current, false, 'other buildings and props');
    equal(resultText('delivery', 83.417), '1:23.4', 'time');
    equal(resultText('smash', 1), '1 thing', 'count');
  });

  await test('results and the new settings go through a save file, and a damaged one is refused', () => {
    const data = { version: SAVE_VERSION, settings: { padVibrate: false }, runs: { [RUN_RULES]: { 1: { smash: 12, delivery: 70.5, other: 3 } } } };
    const read = readSaveFile(writeSaveFile(data));
    assert(read.data?.settings.padVibrate === false && read.data.runs[RUN_RULES][1].smash === 12 && !('other' in read.data.runs[RUN_RULES][1]), JSON.stringify(read));
    for (const runs of [[], { x: {} }, { [RUN_RULES]: { 1: { delivery: 'fast' } } }]) assert(readSaveFile(writeSaveFile({ ...data, runs })).error, JSON.stringify(runs));
    const late = { [RUN_RULES]: { 1: { smash: 12, delivery: 3700 }, 2: { smash: -1 } } };
    const kept = readSaveFile(writeSaveFile({ ...data, runs: late })).data;
    assert(kept?.runs[RUN_RULES][1].smash === 12 && !('delivery' in kept.runs[RUN_RULES][1]) && kept.settings.padVibrate === false, JSON.stringify(kept));
    equal(createRunRecords({ get: () => late }, 1).best('delivery'), null, 'a result out of range');
    const records = createRunRecords({ get: () => 'broken' }, 1);
    equal(records.best('smash'), null, 'a damaged save');
    equal(singleOfLevel('blur', 'ultra'), 'off', 'motion blur');
  });
}
