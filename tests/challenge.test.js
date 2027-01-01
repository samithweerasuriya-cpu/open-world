import * as THREE from 'three';
import { challengeLink, readChallenge } from '../src/activities/challenge.js';
import { createPath, placeAt, readPath } from '../src/activities/ghost-path.js';
import { RACE_RULES, roundTime } from '../src/activities/race.js';
import { createPhysics } from '../src/core/physics.js';
import { createCarBody, driveCar } from '../src/vehicles/car-physics.js';
import { createGhostStore, isGhost, MOST_GHOSTS } from '../src/save/ghosts.js';
import { createGhostSystem, ghostColor } from '../src/activities/ghost.js';
import { RUN_RULES } from '../src/activities/side-runs.js';
import { createEventBus } from '../src/core/events.js';
import { bytesOf, MAX_FILE_BYTES, readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { createSave } from '../src/save/save.js';
import { assert } from './run.js';

const turn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/** A run along x at 20 m/s, turning all the time. */
function runOf(time) {
  const path = createPath();
  const add = (t) => path.add({ x: t * 20 - 300, y: 1, z: 5 }, turn.setFromAxisAngle(UP, t * 2));
  for (let i = 0; i <= Math.floor(time * 10 + 1e-6); i++) add(i / 10);
  add(time);
  return path.toText();
}
const ghost = (seed, time = 21.35, car = 'coupe') => ({ rules: RACE_RULES, seed, car, time, path: runOf(time) });
function storageOf(limit = Infinity) {
  const kept = new Map();
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    removeItem: (key) => kept.delete(key),
    setItem(key, value) {
      if (value.length > limit) throw new Error('full');
      kept.set(key, value);
    },
  };
}

export default async function challengeTests(test) {
  await test('a ghost can cross the old edge and return from the far side of the ring', () => {
    const path = createPath();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const x of [400, 1360, 400]) path.add({ x, y: 1, z: x === 400 ? -300 : -780 }, q);
    const read = readPath(path.toText(), 0.15);
    placeAt(read, 0.15, 0.1, p, q);
    assert(p.x === 1360 && p.z === -780, 'the far straight does not wrap');
    placeAt(read, 0.15, 0, p, q);
    assert(p.x === 400, 'first sample kept');
  });
  await test('a challenge link comes back as the same city, car and time', () => {
    const link = challengeLink({ seed: 42, car: 'coupe', time: 83.417 }, 'https://example.org/open-world/?seed=9&debug=1&quality=low#x');
    assert(link.startsWith('https://example.org/open-world/?seed=42&race='), link);
    assert(!/debug|quality|#/.test(link), 'carries the settings of the player');
    const read = readChallenge(new URL(link).search);
    assert(read.seed === 42 && read.car === 'coupe' && read.time === 83.417 && read.current, JSON.stringify(read));
  });

  await test('a damaged challenge is ignored, one from another version is told apart', () => {
    const rules = RACE_RULES.replace('.', '-');
    const bad = ['', 'coupe', `tank-83417-${rules}`, `constructor-83417-${rules}`, `coupe-0-${rules}`, `coupe-19999-${rules}`, `coupe-9999999-${rules}`,
      `coupe--83417-${rules}`, `coupe-83417-${rules}-1`, `coupe-8e4-${rules}`, `<b>-83417-${rules}`, `coupe-83417-${rules}\n`, 'coupe-83417-2'];
    for (const race of bad) assert(readChallenge(`?seed=7&race=${encodeURIComponent(race)}`) === null, `accepted ${JSON.stringify(race)}`);
    for (const seed of ['x', '1e3', '0', '7x', '', '99999999999']) assert(readChallenge(`?seed=${seed}&race=coupe-83417-${rules}`) === null, `accepted seed ${seed}`);
    assert(readChallenge('?seed=7&race=coupe-83417-1-1')?.current === false, 'an old one counts');
  });

  await test('a ghost is where the car was, and ends at its time', () => {
    const path = readPath(runOf(21.35), 21.35);
    const [p, q] = [new THREE.Vector3(), new THREE.Quaternion()];
    for (const t of [0, 0.05, 7.123, 21.3, 21.34, 21.35, 30]) {
      placeAt(path, 21.35, t, p, q);
      const at = Math.min(t, 21.35);
      assert(Math.abs(p.x - (at * 20 - 300)) < 0.03, `${t} s: x ${p.x}`);
      assert(q.angleTo(turn.setFromAxisAngle(UP, at * 2)) < 0.01, `${t} s: turned ${q.angleTo(turn)}`);
    }
  });

  await test('the ghost darkens with the day and stays visible at night', () => {
    const sum = (daylight, night) => ghostColor(new THREE.Color(), daylight, night).toArray().reduce((a, b) => a + b);
    assert(sum(1, 0) > sum(0.7, 0.3) && sum(0.7, 0.3) > sum(0.55, 1), 'does not darken');
    assert(sum(0.55, 1) < 0.25 * sum(1, 0) && sum(0.55, 1) > 0.05 * sum(1, 0), `night ${sum(0.55, 1)}, day ${sum(1, 0)}`);
  });

  await test('damaged ghosts are refused', () => {
    const text = runOf(21.35);
    for (const [path, time] of [[text, 21.55], [text.slice(8), 21.35], ['%%', 21.35], [null, 21.35], [text, NaN], [text, -1], [text, 1e9]]) {
      assert(readPath(path, time) === null, `accepted ${String(path).slice(0, 8)} with ${time}`);
    }
    for (const stored of ['{', 'null', '{"version":1,"list":[null,{"seed":1}]}', '{"version":9,"list":[]}']) {
      const storage = storageOf();
      storage.kept.set('open-world:ghosts', stored);
      assert(createGhostStore(storage).all().length === 0, `accepted ${stored}`);
    }
  });

  await test('only a few ghosts are kept, and the oldest go first when storage is full', () => {
    const storage = storageOf();
    const store = createGhostStore(storage);
    for (let seed = 1; seed <= MOST_GHOSTS + 2; seed++) assert(store.put(ghost(seed)), 'not stored');
    store.put(ghost(8, 20.5));
    assert(store.all().length === MOST_GHOSTS && !store.get(RACE_RULES, 2, 'coupe') && store.get(RACE_RULES, 8, 'coupe').time === 20.5, 'wrong ones kept');
    assert(createGhostStore(storage).all().length === MOST_GHOSTS, 'not read back');
    const one = JSON.stringify(ghost(1)).length;
    const small = createGhostStore(storageOf(one * 2.5));
    for (let seed = 1; seed <= 4; seed++) assert(small.put(ghost(seed)), 'not stored in a small storage');
    assert(small.all().map((g) => g.seed).join() === '3,4', small.all().map((g) => g.seed).join());
    assert(createGhostStore(storageOf(10)).put(ghost(1)) === false && createGhostStore(null).put(ghost(1)) === false, 'claims to be stored');
  });

  await test('a save file carries the ghosts, and only a damaged one is left out', () => {
    const from = createSave(storageOf());
    from.ghosts.put(ghost(5));
    const text = from.toFile();
    const to = createSave(storageOf());
    const { data, error } = to.checkFile(text);
    assert(!error && to.replace(data), error);
    assert(to.ghosts.get(RACE_RULES, 5, 'coupe')?.path === ghost(5).path, 'ghost lost');
    assert(to.get('ghosts', null) === null, 'the ghosts are in the save itself too');
    from.ghosts.put(ghost(6, 30));
    const part = to.checkFile(from.toFile().replace('"time": 21.35', '"time": 25'));
    assert(!part.error && part.data.ghosts.length === 1 && part.data.ghosts[0].seed === 6, `${part.error}, ${part.data?.ghosts.length} ghosts`);
  });

  await test('a very long race ends with a ghost that can be read back, or without one', () => {
    for (const [seconds, kept] of [[899.9, true], [900, true], [900.017, false], [900.1, false], [900.183, false], [900.2, false], [901, false]]) {
      const events = createEventBus();
      const at = { position: new THREE.Vector3(1, 1, 1), rotation: new THREE.Quaternion() };
      const race = { runs: 1, phase: 'countdown', time: 0, best: null, vehicleId: 5, courseId: 'loop', car: 'coupe', records: { stored: true } };
      const said = [];
      const save = createSave(storageOf());
      const system = createGhostSystem({ race, events, entities: { get: () => ({ current: at, render: at }) }, plan: { seed: 1 }, scene: new THREE.Scene(), save, hud: { toast: (text) => said.push(text) } });
      system.fixedUpdate();
      race.phase = 'running';
      events.emit('race_started', {});
      const steps = Math.round(seconds * 60);
      for (let i = 1; i < steps; i++) {
        race.time = i / 60;
        system.fixedUpdate();
      }
      const time = roundTime(seconds);
      race.phase = 'finished';
      events.emit('race_finished', { course: 'loop', car: 'coupe', time, record: true });
      const all = save.ghosts.all();
      assert(all.length === (kept ? 1 : 0) && all.every(isGhost), `${seconds} s: ${all.length} ghosts`);
      assert(said.length === (kept ? 0 : 1), `${seconds} s: ${said.join()}`);
      assert(!readSaveFile(save.toFile()).error, `${seconds} s: the file is refused`);
    }
    assert(!createSave(storageOf()).ghosts.put({ ...ghost(1), time: 25 }), 'stored what cannot be read');
  });

  await test('the largest save goes out into a file and comes back whole', () => {
    const from = createSave(storageOf());
    const cities = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [i + 1, { coupe: 60.123, saloon: 70.456, 'harbour-offroader': 80.789 }]));
    from.set('races', { [RACE_RULES]: cities });
    from.set('settings', { volume: 0.4, textSize: 1.2 });
    from.set('runs', { [RUN_RULES]: { 1: { smash: 12, trapa: 120 } } });
    from.set('found', { '2.3': { 1: { 'boat-0000000a': 1 } }, '2.0': { 1: { 'photo-clock': 1 } } });
    const longest = ghost(1, 900);
    for (let seed = 1; seed <= MOST_GHOSTS; seed++) assert(from.ghosts.put({ ...longest, seed }), 'not stored');
    const text = from.toFile();
    assert(bytesOf(text) > 1_900_000 && bytesOf(text) < MAX_FILE_BYTES && bytesOf(text) === new Blob([text]).size, `${bytesOf(text)} bytes`);
    const { data, error } = readSaveFile(text);
    assert(!error, error);
    const to = createSave(storageOf());
    assert(to.replace(data).missing === 0 && to.ghosts.all().length === MOST_GHOSTS, 'ghosts lost');
    for (const part of ['races', 'runs', 'found']) assert(JSON.stringify(to.get(part)) === JSON.stringify(from.get(part)), `${part} differ`);
    assert(to.get('settings').volume === 0.4 && to.get('settings').textSize === 1.2, 'settings');
    // Six million characters: more than fits, so ghosts give way and the results stay.
    const huge = writeSaveFile({ version: 2, note: 'x'.repeat(6_000_000), ghosts: Array(MOST_GHOSTS).fill(longest) });
    assert(bytesOf(huge) <= MAX_FILE_BYTES && !readSaveFile(huge).error, `${bytesOf(huge)} bytes`);
  });

  await test('a car can be driven in the same step it gets its body', async () => {
    const { world, RAPIER } = await createPhysics();
    world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0));
    world.step();
    const car = createCarBody({ world, RAPIER }, 'coupe');
    car.rigid.setEnabled(true);
    car.rigid.setTranslation({ x: 0, y: 0.5, z: 0 }, true);
    for (let i = 0; i < 120; i++) {
      driveCar(car, { throttle: 1, steer: 0, handbrake: false, offRoad: false, flooded: false });
      world.step();
    }
    assert(car.rigid.isEnabled() && car.rigid.translation().z < -3, `enabled ${car.rigid.isEnabled()}, z ${car.rigid.translation().z}`);
    world.free();
  });
}
