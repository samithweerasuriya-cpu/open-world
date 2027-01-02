import * as THREE from 'three';
import { createTowerBell, strikesAt } from '../src/audio/tower-bell.js';
import { AROUND } from '../src/audio/spec.js';
import { PARTICLES, QUALITY, WEATHER } from '../src/config.js';
import { NEON_WORDS } from '../src/names.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { thrownUp } from '../src/vehicles/tyre-effects.js';
import { createWetStreaks } from '../src/world/wet-streaks.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { createNeon, planNeon } from '../src/world/neon.js';
import { createParticles } from '../src/world/particles.js';
import { shared } from '../src/world/shader-kit.js';
import { pickShare, WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

const equal = (is, should, what) => assert(is === should, `${what}: ${is}, not ${should}`);

/** What is in the air: particles, tyre spray, neon signs and the bell of the clock tower. */
export default async function (test) {
  await test('wet signals follow the cycle and disappear on dry roads, low detail or impact', () => {
    const scene = new THREE.Scene();
    const p = { type: 'signalLamps', x: 10, z: 4.4, yaw: 0, scale: 1 };
    const props = { isKnockedOver: () => false };
    const update = createWetStreaks(scene, { chunks: [{ props: [p] }] }, props, []);
    const mesh = scene.children[0], eye = new THREE.Vector3(0, 2, 0);
    const wet = shared.uWet.value, phase = shared.uSignals.value;
    try {
      shared.uWet.value = 1;
      const check = (detail) => { update(eye, detail, null, null, 0); return mesh.visible; };
      assert(!check(0));
      shared.uSignals.value = 0;
      assert(check(1) && mesh.geometry.attributes.hue.getX(0) === 1);
      shared.uSignals.value = 0.5;
      assert(check(2) && mesh.geometry.attributes.hue.getY(0) === 1);
      shared.uWet.value = 0;
      assert(!check(2));
      shared.uWet.value = 1;
      props.isKnockedOver = () => true;
      assert(!check(2));
    } finally {
      shared.uWet.value = wet;
      shared.uSignals.value = phase;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  await test('a light behind a house throws no streak on the wet road, one in the open does', () => {
    const scene = new THREE.Scene();
    const house = (x) => ({ x, z: 0, tiers: [{ ox: 0, oz: 0, sx: 6, sz: 12, y: 0, h: 14 }] });
    const sign = { x: 24, y: 5, z: 0, glow: [1, 0, 0] };
    const streaksWith = (x) => createWetStreaks(scene, { chunks: [{ props: [], buildings: [house(x)] }] }, { isKnockedOver: () => false }, [sign]);
    const eye = new THREE.Vector3(0, 2, 0);
    const [wet, night] = [shared.uWet.value, shared.uNight.value];
    try {
      shared.uWet.value = shared.uNight.value = 1;
      streaksWith(12)(eye, 2, null, null, 0);
      assert(!scene.children[0].visible, 'behind the house');
      streaksWith(-40)(eye, 2, null, null, 0);
      assert(scene.children[1].visible, 'in the open');
      // Somebody walks behind a house: the streak fades, it does not go out at once.
      const walked = streaksWith(12);
      const power = () => scene.children[2].geometry.attributes.hue.getW(0);
      walked(eye.set(0, 2, 24), 2, null, null, 0);
      assert(scene.children[2].visible, 'past the corner');
      const before = power();
      walked(eye.set(0, 2, 0), 2, null, null, 0);
      assert(scene.children[2].visible && power() < before && power() > before * 0.5, `fades: ${before} to ${power()}`);
      for (let i = 0; i < 30; i++) walked(eye, 2, null, null, 0);
      assert(!scene.children[2].visible, 'gone in the end');
    } finally {
      shared.uWet.value = wet;
      shared.uNight.value = night;
      for (const { geometry, material } of scene.children) {
        geometry.dispose();
        material.dispose();
      }
    }
  });

  await test('the world rules are complete, and their likelihoods add up', () => {
    for (const kind of Object.keys(WEATHER.kinds)) {
      for (const next of Object.keys(WORLD.weather.next[kind])) assert(next in WEATHER.kinds, `${kind}: ${next}`);
    }
    assert(WORLD.weather.start in WEATHER.kinds && WORLD.gravity > 0 && WORLD.grip > 0);
    assert(Math.abs(Object.values(WORLD.vehicles).reduce((a, b) => a + b) - 1) < 1e-9, 'vehicles');
    for (const [roll, type] of [[0, 'saloon'], [0.4999, 'saloon'], [0.5, 'coupe'], [0.7199, 'coupe'], [0.72, 'offroader'], [1, 'offroader']]) {
      equal(pickShare(WORLD.vehicles, roll), type, `${roll}`);
    }
    for (const type of Object.keys(WORLD.vehicles)) assert(type in HANDLING, type);
  });

  await test('particles reuse the oldest place, and none are drawn when the last one is gone', () => {
    const particles = createParticles(new THREE.Scene());
    const before = shared.uTime.value;
    shared.uTime.value = 100;
    particles.setShare(1);
    particles.update(720);
    equal(particles.used, 0, 'nothing at first');
    for (let i = 0; i < PARTICLES.most + 40; i++) particles.emit('dust', 0, 0, 0, 0, 0, 0, 1);
    particles.update(720);
    equal(particles.used, PARTICLES.most, 'never more than there is room for');
    shared.uTime.value = 100 + PARTICLES.kinds.dust.life[1] + 0.1;
    particles.update(720);
    equal(particles.points.visible, false, 'all gone');
    particles.setShare(QUALITY.low.life);
    for (let i = 0; i < PARTICLES.most; i++) particles.emit('leaf', 0, 0, 0, 0, 0, 0, 1);
    particles.update(720);
    equal(particles.used, Math.round(PARTICLES.most * QUALITY.low.life), 'fewer on a lower level');
    shared.uTime.value = before;
  });

  await test('wheels throw up spray on a wet road, smoke when they slide on a dry one, dust on loose ground', () => {
    const out = {};
    const at = (values) => ({ ...thrownUp(out, { pace: 20, slip: 0, locked: false, surface: 'asphalt', wet: 0, ...values }) });
    equal(JSON.stringify(at({})), '{"spray":0,"smoke":0,"dust":0}', 'driving straight on a dry road');
    assert(at({ wet: 1 }).spray > 0.4, 'spray in the wet');
    equal(at({ wet: 1, slip: 30 }).smoke, 0, 'no smoke in the wet');
    assert(at({ slip: 30 }).smoke > 0.9 && at({ locked: true }).smoke > 0.5, 'smoke in a slide');
    assert(at({ surface: 'soil' }).dust > 0.3 && at({ surface: 'soil', wet: 1 }).dust === 0, 'dust only when dry');
    equal(at({ surface: 'soil', wet: 1 }).spray, 0, 'no spray from loose ground');
    equal(at({ pace: 1, slip: 30, wet: 1 }).spray, 0, 'nothing at a walking pace');
  });

  await test('the clock strikes once at one and twelve times at noon, and not when the time is set by hand', () => {
    for (const [hour, strikes] of [[0, 12], [1, 1], [11, 11], [12, 12], [13, 1], [23, 11]]) equal(strikesAt(hour), strikes, `${hour}:00`);
    const heard = [];
    const bell = createTowerBell({ x: 3, y: 0.15, z: 4 }, (id, strength, at) => heard.push([id, at.y]));
    const run = (from, to, step = 0.01) => {
      for (let m = from; m < to; m += step) bell.update(0.05, m % 1440);
    };
    run(170, 180.5);
    run(180.5, 190);
    equal(heard.length, 3, 'three o\'clock');
    equal(heard[0][1], 0.15 + AROUND.bell.height, 'up in the tower');
    bell.update(0.05, 600);
    run(600, 604);
    equal(heard.length, 3, 'set to ten by hand');
    run(1436, 1441);
    run(1441, 1475, 0.05);
    equal(heard.length, 15, 'midnight');
    createTowerBell(undefined, () => assert(false, 'no tower, no bell')).update(1, 60);
  });

  await test('neon signs hang on every seed, over a pavement, and are always the same', () => {
    for (const seed of [1, 2, 7]) {
      const plan = createCityPlan(seed);
      const signs = planNeon(plan);
      assert(signs.length > 10 && signs.length < 250, `seed ${seed}: ${signs.length} signs`);
      equal(JSON.stringify(signs), JSON.stringify(planNeon(createCityPlan(seed))), 'the same again');
      for (const { word, y } of signs) assert(y > 3 && Object.values(NEON_WORDS).flat().includes(word), `${word} at ${y}`);
      const { meshes } = createNeon(new THREE.Scene(), signs);
      equal(meshes.reduce((sum, mesh) => sum + mesh.count, 0), signs.length, 'all of them are drawn');
      for (const mesh of meshes) mesh.geometry.dispose();
    }
  });
}
