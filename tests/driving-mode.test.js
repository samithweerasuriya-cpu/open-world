import * as THREE from 'three';
import { FIXED_DT, TRAPS } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { bindingsOf, rebind } from '../src/input/bindings.js';
import { createSpeedTraps } from '../src/activities/speed-traps.js';
import { readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { createSettings } from '../src/save/settings.js';
import { createCarBody, driveCar, rideHeight } from '../src/vehicles/car-physics.js';
import { createDrivingMode } from '../src/vehicles/driving-mode.js';
import { createEngine } from '../src/vehicles/engine.js';
import { HANDLING, HANDLING_VERSION, HARM } from '../src/vehicles/handling.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { assert } from './run.js';

const idle = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false };
const wholeHarm = { power: HARM.least, pull: HARM.pullMost, burst: 0 };

/** One car on a flat plate, driven as the game does it. */
async function yard(type) {
  const { world, RAPIER } = await createPhysics();
  world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
  const car = createCarBody({ world, RAPIER }, type);
  const engine = createEngine(type);
  const { rigid } = car;
  rigid.setEnabled(true);
  const now = { v: null, change: 0, y: 0, speed: 0, engine };
  return {
    car, engine, rigid, world, RAPIER,
    place(y = 0, speed = 0) {
      rigid.setTranslation({ x: 0, y: rideHeight(type) + y, z: 0 }, true);
      rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
      rigid.setLinvel({ x: 0, y: 0, z: -speed }, true);
      car.steer = 0;
      engine.begin();
    },
    /** @returns how fast it goes, how much that changed in this step in m/s, and how high it is */
    step(controls, trial, harm = null) {
      engine.trial = trial;
      const before = rigid.linvel();
      now.speed = driveCar(car, { ...idle, ...controls, engine, trial, harm });
      world.step();
      const after = rigid.linvel();
      now.v = after;
      now.change = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
      now.y = rigid.translation().y;
      return now;
    },
  };
}
const steps = (seconds) => Math.round(seconds / FIXED_DT);

/** The rules alone, with a race and small activities that can be switched. */
function rules(stored = { driving: 'new' }) {
  const said = [];
  const settings = createSettings({ get: (key, other) => (key === 'settings' ? stored : other), set: () => true });
  const ctx = { events: createEventBus(), settings, vehicles: { drivenId: 7 }, race: { active: false }, runs: { active: false }, hud: { toast: (text) => said.push(text) } };
  ctx.driving = createDrivingMode(ctx);
  return { ctx, said, driving: ctx.driving, values: settings.values };
}

export default async function (test) {
  await test('classic is the start value, also for a save from before the setting, and the choice travels in a save file', () => {
    const open = (stored) => createSettings({ get: (key, other) => (key === 'settings' ? stored : other), set: () => true }).values;
    assert(HANDLING_VERSION === 1, 'old times count on');
    for (const old of [null, { volume: 0.3 }, { driving: 'fast' }, { driving: true }]) assert(open(old).driving === 'classic');
    assert(open({ driving: 'new' }).driving === 'new');
    const { data } = readSaveFile(writeSaveFile({ version: 2, settings: { driving: 'new' } }));
    assert(data.settings.driving === 'new');
  });

  await test('only the car of the player has the new driving, never in a race or a small activity, and it comes back however they end', () => {
    const { ctx, said, driving, values } = rules();
    assert(driving.isNew(7) && !driving.isNew(8) && !driving.isNew(null) && driving.canHarm(7) && !driving.canHarm(8));
    for (const what of ['race', 'runs']) {
      ctx[what].active = true;
      ctx.events.emit(what === 'race' ? 'race_started' : 'run_started', {});
      assert(!driving.isNew(7) && !driving.canHarm(7) && !driving.byHand);
      ctx[what].active = false; // finished, stopped, failed or reset: it only asks whether one is on
      assert(driving.isNew(7));
    }
    assert(said.length === 2, 'it says so each time');
    values.gears = 'manual';
    assert(driving.byHand);
    values.damageDrives = false;
    assert(!driving.canHarm(7));
    values.driving = 'classic';
    assert(!driving.isNew(7) && !driving.byHand && !driving.canHarm(7));
    ctx.events.emit('race_started', {});
    assert(said.length === 2, 'nothing to say with classic driving');
  });

  await test('a car that has had the new driving drives classic exactly like one that never had', async () => {
    for (const type in HANDLING) {
      const [a, b] = [await yard(type), await yard(type)];
      for (const y of [a, b]) y.place();
      for (let i = 0; i < steps(4); i++) {
        a.step({ throttle: 1, steer: i > 100 ? 0.6 : 0 }, false);
        b.step({ throttle: 1, steer: i > 100 ? 0.6 : 0 }, true, wholeHarm);
      }
      for (const y of [a, b]) {
        y.place();
        for (let i = 0; i < steps(2); i++) y.step({ handbrake: true }, false);
        y.place();
        for (let i = 0; i < steps(6); i++) y.step({ throttle: i < 200 ? 1 : -1, steer: Math.sin(i / 40) }, false);
      }
      const [p, q] = [a.rigid.translation(), b.rigid.translation()];
      assert(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.02, `${type}: ${JSON.stringify(p)} and ${JSON.stringify(q)}`);
    }
  });

  await test('the new driving is another one: weight moves, and a hurt car is slower', async () => {
    const y = await yard('saloon');
    const after = (trial, harm) => {
      y.place();
      for (let i = 0; i < steps(8); i++) y.step({ throttle: 1 }, trial, harm);
      return y.step({}, trial, harm).speed;
    };
    const [classic, trial, hurt] = [after(false), after(true), after(true, wholeHarm)];
    assert(Math.abs(trial / classic - 1) < 0.06, `${classic} and ${trial} m/s after 8 s`);
    assert(hurt < trial * 0.92, `hurt ${hurt}, whole ${trial}`);
    assert(Math.abs(after(false, wholeHarm) - classic) < 0.05, 'classic feels no damage');
  });

  await test('changing over while driving gives no push, no hop and no jump of revs or gear', async () => {
    const ways = {
      accelerating: [{ throttle: 1 }, 12], braking: [{ throttle: -1 }, 30], coasting: [{}, 25], reversing: [{ throttle: -1 }, -4],
      bend: [{ throttle: 0.6, steer: 1 }, 16], sliding: [{ throttle: 1, steer: 1, handbrake: true }, 18], standing: [{}, 0], air: [{ throttle: 1 }, 20, 3],
    };
    for (const type in HANDLING) {
      const y = await yard(type);
      for (const [name, [controls, speed, high = 0]] of Object.entries(ways)) {
        for (const from of [false, true]) {
          for (const harm of [null, wholeHarm]) {
            y.place(high, speed);
            let [now, last] = [null, 0]; // a sliding car turns, so its speed ahead changes anyway
            for (let i = 0; i < steps(high ? 0.3 : 0.8); i++) {
              last = now?.speed ?? 0;
              now = y.step(controls, from, harm);
            }
            last = Math.abs(now.speed - last);
            const [push, rpm, gear, v, height] = [now.change, now.engine.rpm, now.engine.gear, now.speed, now.y];
            const where = `${type} ${name}, to ${from ? 'classic' : 'new'}${harm ? ', hurt' : ''}`;
            now = y.step(controls, !from, harm);
            assert(now.change < push + 0.12, `${where}: a push of ${now.change.toFixed(2)} m/s, before ${push.toFixed(2)}`);
            assert(Math.abs(now.speed - v) < last + 0.3, `${where}: ${v.toFixed(1)} to ${now.speed.toFixed(1)} m/s`);
            assert(now.engine.gear === gear || Math.abs(now.engine.gear - gear) === 1, `${where}: gear ${gear} to ${now.engine.gear}`);
            assert(Math.abs(now.engine.rpm - rpm) < HANDLING[type].engine.redline * 0.2, `${where}: ${rpm.toFixed(0)} to ${now.engine.rpm.toFixed(0)} revs`);
            if (high) continue;
            for (let i = 0; i < steps(0.7); i++) assert(Math.abs(y.step(controls, !from, harm).y - height) < 0.12, `${where}: hops from ${height.toFixed(2)} to ${now.y.toFixed(2)}`);
          }
        }
      }
    }
  });

  await test('a car can be changed over ten times a second and stays on its wheels', async () => {
    const y = await yard('coupe');
    y.place(0, 20);
    for (let i = 0; i < steps(6); i++) {
      const now = y.step({ throttle: 0.7, steer: Math.sin(i / 50) }, i % 12 < 6, wholeHarm);
      assert(Number.isFinite(now.speed) && Math.abs(now.y - rideHeight('coupe')) < 0.25, `at ${now.y} m after ${i} steps`);
    }
  });

  await test('speed traps count only after ten seconds of classic driving, and say so', () => {
    const { ctx, said, driving, values } = rules();
    const spots = { trapA: { x: 0, z: 0, dirX: 1, dirZ: 0, half: 5 } };
    const plan = createCityPlan(1);
    const [lane] = plan.network.segments;
    const sent = [];
    const best = {};
    Object.assign(ctx, {
      scene: new THREE.Scene(), plan, player: { state: { vehicleId: 7 } }, focus: { position: new THREE.Vector3(), velocity: { x: 30, z: 0 } },
      world: { materials: { plain: new THREE.MeshBasicMaterial() } }, camera: { position: new THREE.Vector3() },
      runs: { active: false, challenge: { kind: 'trapA', value: 60 }, records: { best: (kind) => best[kind] ?? null, submit: (kind, value) => (value > (best[kind] ?? 0) ? Boolean(best[kind] = value) : false), stored: true } },
    });
    assert(lane);
    ctx.events.on('trap_passed', (event) => sent.push(event));
    let traps;
    try {
      traps = createSpeedTraps(ctx, spots);
    } catch {
      return assert(false, 'a trap needs more of the game than this test has');
    }
    const pass = () => { for (const x of [-1, 1]) { ctx.focus.position.x = x; traps.fixedUpdate(FIXED_DT); } ctx.focus.position.x = -30; traps.fixedUpdate(FIXED_DT); };
    const wait = (seconds) => { for (let i = 0; i < steps(seconds); i++) driving.fixedUpdate(FIXED_DT); };
    wait(1);
    pass();
    assert(sent.length === 0 && best.trapA === undefined && traps.result === null && said.length === 1, 'counted with the new driving');
    values.driving = 'classic';
    wait(TRAPS.classic - 1);
    pass();
    assert(sent.length === 0 && said.length === 2, 'counted too early');
    wait(1.1);
    pass();
    assert(sent.length === 1 && best.trapA === 108 && traps.result?.value === 108, 'does not count again');
    values.driving = 'new';
    wait(0.1);
    values.driving = 'classic';
    wait(1);
    pass();
    assert(sent.length === 1, 'a short change breaks the ten seconds');
    return undefined;
  });

  await test('keys the player had given away stay his when the gears need one', () => {
    const own = { horn: 'Digit1', hook: 'Digit2' };
    const all = bindingsOf('key', own);
    assert(all.horn === 'Digit1' && all.hook === 'Digit2', 'his keys are gone');
    assert(new Set(Object.values(all)).size === Object.keys(all).length, 'two on one key');
    assert(bindingsOf('key').gear_up === 'Digit2' && bindingsOf('key').gear_down === 'Digit1');
    const next = rebind('key', own, 'photo', 'KeyU');
    assert(next && bindingsOf('key', next.own).horn === 'Digit1' && bindingsOf('key', next.own).photo === 'KeyU');
  });
}
