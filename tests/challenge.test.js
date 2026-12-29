import * as THREE from 'three';
import { challengeLink, readChallenge } from '../src/activities/challenge.js';
import { createPath, placeAt, readPath } from '../src/activities/ghost-path.js';
import { RACE_RULES } from '../src/activities/race.js';
import { createPhysics } from '../src/core/physics.js';
import { createCarBody, driveCar } from '../src/vehicles/car-physics.js';
import { createGhostStore, MOST_GHOSTS } from '../src/save/ghosts.js';
import { ghostColor } from '../src/activities/ghost.js';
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

  await test('a save file carries the ghosts, and a damaged one is refused', () => {
    const from = createSave(storageOf());
    from.ghosts.put(ghost(5));
    const text = from.toFile();
    const to = createSave(storageOf());
    const { data, error } = to.checkFile(text);
    assert(!error && to.replace(data), error);
    assert(to.ghosts.get(RACE_RULES, 5, 'coupe')?.path === ghost(5).path, 'ghost lost');
    assert(to.get('ghosts', null) === null, 'the ghosts are in the save itself too');
    assert(to.checkFile(text.replace('"time": 21.35', '"time": 25')).error, 'accepted a damaged ghost');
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
