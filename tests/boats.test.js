import * as THREE from 'three';
import { planBayRun } from '../src/boats/bay-run.js';
import { planBerths } from '../src/boats/berths.js';
import { readBoat } from '../src/boats/boat-save.js';
import { MOTORBOAT, OTHER_BOATS } from '../src/boats/boat-spec.js';
import { createHull } from '../src/boats/hull.js';
import { seaFind } from '../src/boats/beacon.js';
import { GRAVITY, SEA_LEVEL } from '../src/config.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { BOUNDS } from '../src/world/regions.js';
import { shelterAt, waveHeight, wavePower } from '../src/world/sea-waves.js';
import { assert } from './run.js';

const STEP = 1 / 60;
/** The hull on a body of its own: gravity and the forces of the water, and nothing else. */
function afloat({ surface = () => SEA_LEVEL, bed = () => -20, step = STEP } = {}) {
  const { mass, inertia, draught } = MOTORBOAT;
  const p = new THREE.Vector3(0, SEA_LEVEL + 0.45 - draught, 0);
  const [v, w] = [new THREE.Vector3(), new THREE.Vector3()];
  const q = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const back = new THREE.Quaternion();
  const J = new THREE.Vector3(inertia.pitch, inertia.yaw, inertia.roll);
  const twist = (t) => w.add(new THREE.Vector3(t.x, t.y, t.z).applyQuaternion(back.copy(q).invert()).divide(J).applyQuaternion(q));
  const body = {
    translation: () => p, linvel: () => v, angvel: () => w, rotation: () => q,
    applyImpulse: (i) => v.addScaledVector(i, 1 / mass),
    applyImpulseAtPoint(i, at) {
      v.addScaledVector(i, 1 / mass);
      twist(new THREE.Vector3(at.x - p.x, at.y - p.y, at.z - p.z).cross(i));
    },
    applyTorqueImpulse: twist,
  };
  const hull = createHull();
  hull.reset();
  return {
    p, v, w, q, hull,
    up: () => new THREE.Vector3(0, 1, 0).applyQuaternion(q).y,
    run(seconds, throttle = 0, steer = 0) {
      for (let i = 0; i < Math.round(seconds / step); i++) {
        v.y -= GRAVITY * step;
        hull.step(body, { throttle, steer }, surface, bed, step);
        p.addScaledVector(v, step);
        const angle = w.length() * step;
        if (angle > 1e-9) q.premultiply(turn.setFromAxisAngle(w.clone().normalize(), angle)).normalize();
      }
    },
  };
}

export default async function (test) {
  await test('waves: even water inside the shelter, higher in a storm, never a wall', () => {
    const [calm, storm] = [wavePower({ rain: 0, storm: 0 }), wavePower({ rain: 1, storm: 1 })];
    assert(storm > calm && calm > 0, `${calm} ${storm}`);
    let [least, most, steep] = [9, -9, 0];
    for (let i = 0; i < 4000; i++) {
      const [x, z, t] = [-900 + (i * 7.3) % 400, (i * 13.7) % 700 - 350, i * 0.37];
      const h = waveHeight(x, z, t, storm, -240);
      [least, most] = [Math.min(least, h), Math.max(most, h)];
      steep = Math.max(steep, Math.abs(waveHeight(x + 0.5, z, t, storm, -240) - h) / 0.5);
    }
    assert(most < 1.5 && least > -1.5 && most - least > 0.3, `${least} to ${most}`);
    assert(steep < 0.7, `slope ${steep}`);
    assert(Math.abs(waveHeight(-241, 0, 5, storm, -240)) <= Math.abs(shelterAt(1)) * 1.5, 'high at the beach');
  });

  await test('the motorboat floats, runs, turns and stops', () => {
    const b = afloat();
    b.run(3);
    assert(Math.abs(b.p.y - (SEA_LEVEL + 0.45 - MOTORBOAT.draught)) < 0.12 && b.up() > 0.99, `lies at ${b.p.y}, up ${b.up()}`);
    b.run(15, 1);
    assert(b.hull.state.speed > 16 && b.hull.state.speed < 22 && b.hull.state.plane > 0.9, `${b.hull.state.speed} m/s`);
    const before = Math.atan2(-b.v.x, -b.v.z);
    b.run(2, 1, 1);
    const turned = Math.atan2(-b.v.x, -b.v.z) - before;
    assert(turned > 0.5, `left is ${turned}`);
    b.run(15);
    assert(Math.abs(b.hull.state.speed) < 2.5, `still ${b.hull.state.speed} m/s`);
    b.run(6, -1);
    assert(b.hull.state.speed < -1.5, 'no way back');
  });

  await test('the motorboat comes upright from any side, in a storm too', () => {
    const power = wavePower({ rain: 1, storm: 1 });
    for (const angle of [1.2, 1.7, -2.4, 3.1]) {
      let t = 0;
      const b = afloat({ surface: (x, z) => SEA_LEVEL + waveHeight(x - 900, z, (t += STEP / 5), power, -240) });
      b.q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
      b.run(12);
      assert(b.up() > 0.8, `from ${angle}: up ${b.up()}`);
      b.run(30, 1, 0.4);
      assert(b.up() > 0.7 && Math.abs(b.p.y) < 3, `driven: up ${b.up()}, y ${b.p.y}`);
    }
  });

  await test('berths, buoys and the marker lie in water, apart from the lines of the other boats', () => {
    for (const seed of [1, 2, 7, 42, 99, 12345]) {
      const plan = createCityPlan(seed);
      const berths = planBerths(plan);
      assert(berths.length === 3, `${berths.length} berths in ${seed}`);
      for (const b of berths) assert(plan.terrain.height(b.x, b.z) < SEA_LEVEL - 0.25, `${b.id} of ${seed} is dry: ${plan.terrain.height(b.x, b.z)}`);
      const { stops } = planBayRun(seed, berths[0]);
      for (const s of stops) assert(s.x > BOUNDS.west + 40 && plan.terrain.height(s.x, s.z) < SEA_LEVEL - 1.5, `${s.name} of ${seed}`);
      const find = seaFind(seed);
      assert(stops.every((s) => Math.hypot(s.x - find.x, s.z - find.z) > 30), `a buoy at the marker of ${seed}`);
      for (const { x, z, wide, long, size } of OTHER_BOATS.lines) {
        for (let a = 0; a < 6.3; a += 0.02) {
          const [px, pz] = [x + Math.cos(a) * wide, z + Math.sin(a) * long];
          assert(plan.terrain.height(px, pz) < SEA_LEVEL - 1.2, `a boat runs aground at ${px} ${pz} of ${seed}`);
          assert(Math.hypot(px - find.x, pz - find.z) > 6 + 3 * size, 'a boat meets the marker');
        }
      }
    }
  });

  await test('the save of the boat drops what it cannot be, and goes through a save file', () => {
    const good = { wear: 0.4, at: { 7: [-300.5, 20, 1.2] } };
    assert(JSON.stringify(readBoat(good)) === JSON.stringify(good), 'changed');
    for (const bad of [null, 5, 'x', [], { wear: 'a', at: [] }, { wear: NaN, at: { x: [1, 2, 3], 8: [1, 2], 9: [1e9, 0, 0] } }]) {
      const { wear, at } = readBoat(bad);
      assert(wear === 0 && Object.keys(at).length === 0, JSON.stringify(bad));
    }
    const read = readSaveFile(writeSaveFile({ version: 2, boat: good }));
    assert(JSON.stringify((read.data ?? read).boat) === JSON.stringify(good), JSON.stringify(read));
  });
}
