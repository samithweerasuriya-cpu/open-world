import * as THREE from 'three';
import { BOARDING, BODY, PEOPLE, QUALITY } from '../src/config.js';
import { WORLD } from '../src/worlds/world.js';
import { assetAddress } from '../src/core/assets.js';
import { readPacked, writePacked } from '../src/core/packed.js';
import { createBoarding } from '../src/player/boarding.js';
import { createCharacter } from '../src/player/character/character.js';
import { grip, PALM } from '../src/player/character/limbs.js';
import { applyFrame, COUNT, createFrame, createMotion } from '../src/player/character/motion.js';
import { tipOf } from '../src/player/character/pose.js';
import { BONES, createSkeleton } from '../src/player/character/rig.js';
import { BODIES, cabinFloor, DOOR, doorPoint, wheelPoint } from '../src/vehicles/car-models.js';
import { assert } from './run.js';

const get = async (name) => readPacked(await (await fetch(assetAddress(name))).arrayBuffer());

export default async function (test) {
  const people = await get('assets/people/people.bin');
  const motion = createMotion(await get('assets/people/motion.bin'));
  /** What people.js hands to a character, without pictures. */
  const figure = (id) => {
    const i = people.meta.people.findIndex((p) => p.id === id);
    const { joints, sex } = people.meta.people[i];
    const far = (a, b) => Math.hypot(...joints[a].map((v, k) => v - joints[b][k]));
    const geometry = new THREE.BufferGeometry();
    return { id, sex, joints, hips: joints[0][1], leg: far(BONES.thighL, BONES.shinL) + far(BONES.shinL, BONES.footL), motion, geometries: [geometry, geometry, geometry], material: new THREE.MeshBasicMaterial() };
  };
  const at = (character, name) => new THREE.Vector3().setFromMatrixPosition(character.skeleton.bones[BONES[name]].matrixWorld);
  const palmOf = (character, name) => new THREE.Vector3(0, -PALM, 0).applyMatrix4(character.skeleton.bones[BONES[name]].matrixWorld);

  await test('packed files give back what went in', () => {
    const { meta, lists } = readPacked(writePacked({ a: 1 }, { few: ['u8', [1, 2, 3]], turns: ['i16', [-5, 6]] }));
    assert(meta.a === 1 && [...lists.few].join() === '1,2,3' && [...lists.turns].join() === '-5,6');
  });

  await test('everybody on the list is in the file, whole and of human size', () => {
    for (const id of [PEOPLE.player, ...WORLD.inhabitants]) {
      const i = people.meta.people.findIndex((p) => p.id === id);
      assert(i >= 0, `${id} is missing`);
      const { height, joints } = people.meta.people[i];
      assert(height > 1.5 && height < 2 && joints.length === COUNT, `${id}: ${height} m`);
      const list = (name) => people.lists[`${i}.${name}`];
      const count = list('part').length;
      for (let v = 0; v < count; v++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += list('share')[v * 4 + k];
        assert(sum === 255 && Math.max(...list('skin').subarray(v * 4, v * 4 + 4)) < COUNT, `${id}, vertex ${v}`);
      }
      let last = Infinity;
      for (let level = 0; level < people.meta.levels; level++) {
        const index = list(`index.${level}`);
        assert(index.length < last && index.every((v) => v < count), `${id}, level ${level}`);
        last = index.length;
      }
    }
  });

  await test('each level finds its pictures of people', () => {
    for (const [level, { people: spec }] of Object.entries(QUALITY)) {
      assert(assetAddress(`assets/people/color-${spec.color}.ktx2`).includes('?v='), level);
      assert(!spec.relief || assetAddress(`assets/people/relief-${spec.relief}.ktx2`).includes('?v='), level);
    }
  });

  await test('clips that go round have no jump, and both feet take turns', () => {
    const [a, b] = [createFrame(), createFrame()];
    for (const clip of Object.values(motion.clips)) {
      assert(clip.turns.length === clip.frames * COUNT * 4 && clip.hips.length === clip.frames * 3, clip.id);
      if (!clip.loop) continue;
      let usual = 0;
      const step = (f) => {
        motion.sample(a, clip, f / clip.frames);
        motion.sample(b, clip, (f + 1) / clip.frames);
        return a.reduce((worst, v, k) => Math.max(worst, Math.abs(v - b[k])), 0);
      };
      for (let f = 0; f < clip.frames - 2; f++) usual = Math.max(usual, step(f));
      assert(step(clip.frames - 1) <= usual * 1.5 + 0.01, `${clip.id} jumps where it begins again`);
    }
  });

  await test('a planted foot stays where it is, walking and running', () => {
    for (const id of [PEOPLE.player, 'blazer']) {
      const it = figure(id);
      const { bones } = createSkeleton(it.joints);
      const root = new THREE.Group().add(bones[0]);
      const frame = createFrame();
      for (const speed of [1.3, 2.4, 3.2]) {
        const stride = motion.stride(it.sex, speed, it.leg);
        const steps = [];
        for (let i = 0; i < 120; i++) {
          applyFrame(bones, motion.gait(frame, it.sex, speed, i / 120), 1, it.leg, it.hips);
          root.position.z = (-i / 120) * stride;
          root.updateMatrixWorld(true);
          steps.push(new THREE.Vector3().setFromMatrixPosition(bones[BONES.footL].matrixWorld));
        }
        const low = Math.min(...steps.map((p) => p.y));
        const planted = steps.filter((p, i) => i < 60 && p.y < low + 0.015);
        const slid = Math.max(...planted.map((p) => p.z)) - Math.min(...planted.map((p) => p.z));
        assert(planted.length > 5, `${id} at ${speed}: no foot on the ground`);
        assert(slid < 0.12, `${id} at ${speed}: the foot slides ${slid.toFixed(3)} m`);
      }
    }
  });

  /** How fast the end of a foot that carries moves over the ground: the 90th of a hundred moments, in m/s. */
  const slideAt = (id, speed, distance) => {
    const character = createCharacter();
    character.wear(figure(id));
    const { joints } = character.body;
    const { hold } = BODY;
    const state = { speed, grounded: true, groundAt: () => 0 };
    const ends = [0, 1].flatMap((k) => [hold.heel, -hold.ball].map((z) => ({ k, point: new THREE.Vector3(0, -joints[BONES.footL][1], z), was: new THREE.Vector3(), now: new THREE.Vector3() })));
    const speeds = [];
    for (let i = 0; i < 420; i++) {
      character.root.position.z -= speed / 60;
      character.update(1 / 60, state, distance);
      character.root.updateMatrixWorld(true);
      for (const end of ends) {
        end.was.copy(end.now);
        end.now.copy(end.point).applyMatrix4(character.skeleton.bones[BONES[end.k ? 'footR' : 'footL']].matrixWorld);
      }
      if (i < 90) continue;
      for (const k of [0, 1]) {
        const [a, b] = ends.filter((end) => end.k === k);
        const low = a.now.y < b.now.y ? a : b;
        const moves = Math.hypot(low.now.x - low.was.x, low.now.z - low.was.z) * 60;
        if (low.now.y < 0.02 && low.was.y < 0.02 && moves < speed * 0.6) speeds.push(moves); // faster is a foot that swings
      }
    }
    character.dispose();
    speeds.sort((a, b) => a - b);
    return { most: speeds[Math.floor(speeds.length * 0.9)], count: speeds.length };
  };

  await test('near the camera a foot on the ground slides less than 0.1 m/s, and 0.25 when hurrying', () => {
    const wrong = [];
    for (const id of [PEOPLE.player, 'blazer']) {
      for (const speed of [0.9, 1.3, 1.8, 2.4, 3.2, 5]) {
        const { most, count } = slideAt(id, speed, 3);
        assert(count > 20, `${id} at ${speed}: ${count} moments on the ground`);
        if (most > (speed > 3 ? 0.25 : 0.1)) wrong.push(`${id} at ${speed}: ${most.toFixed(2)} (without ${slideAt(id, speed, 13.9 + 1).most.toFixed(2)})`);
      }
    }
    assert(!wrong.length, wrong.join(', '));
  });

  await test('who falls bends the knees first and lies above the ground, on the back and on the front', () => {
    for (const way of [1, -1]) {
      const character = createCharacter();
      character.wear(figure(PEOPLE.player));
      const state = { speed: 0, grounded: true, falls: 0, fallsTo: way };
      let bent = 0;
      for (let i = 0; i <= 60; i++) {
        state.falls = Math.min(1, i / 42);
        character.root.rotation.x = way * tipOf(state.falls) * 1.5;
        character.root.position.y = tipOf(state.falls) * 0.13;
        character.update(1 / 60, state, 3);
        character.root.updateMatrixWorld(true);
        const [hip, knee, ankle] = ['thighL', 'shinL', 'footL'].map((name) => at(character, name));
        const angle = knee.clone().sub(hip).angleTo(ankle.clone().sub(knee));
        if (state.falls < 0.6) bent = Math.max(bent, angle);
        for (const name in BONES) assert(at(character, name).y > -0.03, `${way}: ${name} is ${at(character, name).y.toFixed(2)} m high at ${state.falls.toFixed(2)}`);
      }
      assert(bent > 1, `${way}: the knees bend ${bent.toFixed(2)}`);
      assert(at(character, 'head').y < 0.45 && at(character, 'hips').y < 0.35, `${way}: does not lie down`);
      character.dispose();
    }
  });

  await test('a hand is turned as asked', () => {
    const turn = grip(new THREE.Quaternion(), 1, new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0));
    const fingers = new THREE.Vector3(0, -1, 0).applyQuaternion(turn);
    const palm = new THREE.Vector3(-1, 0, 0).applyQuaternion(turn);
    assert(fingers.z < -0.999 && palm.x < -0.999, 'right hand');
  });

  await test('feet stand on a kerb of 15 cm', () => {
    const character = createCharacter();
    character.wear(figure(PEOPLE.player));
    const state = { speed: 0, grounded: true, groundAt: (x) => (x > 0 ? 0 : -0.15) };
    for (let i = 0; i < 90; i++) character.update(1 / 60, state, 2);
    character.root.updateMatrixWorld(true);
    const difference = at(character, 'footR').y - at(character, 'footL').y;
    assert(Math.abs(difference - 0.15) < 0.03, `${difference.toFixed(3)} m apart`);
    character.dispose();
  });

  /** One way in or out, frame by frame. */
  const climb = (type, side, kind, look) => {
    const character = createCharacter();
    character.wear(figure(PEOPLE.player));
    const boarding = createBoarding();
    boarding.setHips(character.body.hips);
    const { width, hull, clearance } = BODIES[type];
    const pose = { position: new THREE.Vector3(4, hull / 2 + clearance, -7), rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.8) };
    const place = new THREE.Vector3(side * (width / 2 + 0.8), 0, 0.3).applyQuaternion(pose.rotation).add(pose.position).setY(0);
    const visuals = { open: 0, setDoor: (slot, s, open) => (visuals.open = open) };
    const state = { speed: 0, grounded: true, seated: 0, crouch: 0, limbs: boarding.view.limbs };
    boarding[kind]({ slot: 0, type }, pose, place, 0.8);
    const back = new THREE.Matrix4().compose(pose.position, pose.rotation, new THREE.Vector3(1, 1, 1)).invert();
    let seconds = 0;
    while (boarding.active && seconds < 5) {
      boarding.update(1 / 60, character.root, type, pose, visuals, place, 0.8);
      Object.assign(state, { speed: boarding.view.speed, seated: boarding.view.seated, crouch: boarding.view.crouch, bend: boarding.view.bend });
      character.update(1 / 60, state, 2);
      character.root.updateMatrixWorld(true);
      look?.({ character, boarding, visuals, inCar: (p) => p.applyMatrix4(back) });
      seconds += 1 / 60;
    }
    character.dispose();
    return seconds;
  };

  await test('getting in and out takes about two seconds, on both sides of every car', () => {
    for (const type in BODIES) {
      for (const side of [-1, 1]) {
        const into = climb(type, side, 'enter');
        const out = climb(type, side, 'exit');
        assert(into > 1.4 && into < 2.4 && out > 1.3 && out < 2.1, `${type}, ${side}: ${into.toFixed(2)} and ${out.toFixed(2)} s`);
      }
    }
  });

  await test('the hand is on the handle while the door opens, and the head stays below the roof', () => {
    const target = new THREE.Vector3();
    for (const type of Object.keys(BODIES).filter((id) => !BODIES[id].bike)) {
      const { cabin, hull } = BODIES[type];
      for (const side of [-1, 1]) {
        let far = 0;
        let held = 0;
        let through = 0;
        const look = ({ character, boarding, visuals, inCar }) => {
          const k = side < 0 ? 1 : 0;
          if (visuals.open > 0.02 && visuals.open < 0.98 && !boarding.view.seated && boarding.view.limbs.hands[k].weight > 0.99) {
            doorPoint(target, type, side, visuals.open, 'handle');
            far = Math.max(far, inCar(palmOf(character, k ? 'handR' : 'handL')).distanceTo(target));
            held++;
          }
          const head = inCar(new THREE.Vector3(0, 0.2, 0).applyMatrix4(character.skeleton.bones[BONES.head].matrixWorld));
          if (Math.abs(head.x) < cabin.topWidth / 2) through = Math.max(through, head.y - (hull / 2 + cabin.height));
        };
        // Everybody starts at another moment of standing about, and that moves the shoulder: several, not one by chance.
        for (let n = 0; n < 6; n++) climb(type, side, 'enter', look);
        assert(held > 30 && far < 0.04, `${type}, side ${side}: ${far.toFixed(3)} m from the handle in ${held} frames`);
        assert(through < 0.03, `${type}, side ${side}: the head is ${through.toFixed(2)} m through the roof`);
      }
    }
  });

  await test('at the wheel: hands on the rim, feet on the floor, in every car and at every angle', () => {
    const target = new THREE.Vector3();
    for (const type of Object.keys(BODIES).filter((id) => !BODIES[id].bike)) {
      const character = createCharacter();
      character.wear(figure(PEOPLE.player));
      const boarding = createBoarding();
      boarding.setHips(character.body.hips);
      const pose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
      for (const steer of [-0.9, 0, 0.9]) {
        for (let i = 0; i < 20; i++) {
          boarding.sit(character.root, type, pose, steer);
          character.update(1 / 60, { seated: 1, steer, bend: boarding.view.bend, limbs: boarding.view.limbs }, 2);
        }
        character.root.updateMatrixWorld(true);
        for (const [k, name] of [[0, 'handL'], [1, 'handR']]) {
          wheelPoint(target, type, (k ? -0.45 : Math.PI + 0.45) + steer * BOARDING.handTurn);
          const far = palmOf(character, name).distanceTo(target);
          assert(far < 0.03, `${type}, ${name}, steering ${steer}: ${far.toFixed(3)} m from the wheel`);
        }
        for (const name of ['footL', 'footR']) assert(at(character, name).y > cabinFloor(type) - 0.02, `${type}: ${name} is through the floor`);
      }
      character.dispose();
    }
  });

  await test('with no room on the near side the driver walks round, with none at all no door opens', () => {
    const boarding = createBoarding();
    const pose = { position: new THREE.Vector3(0, 0.55, 0), rotation: new THREE.Quaternion() };
    const root = new THREE.Group();
    const opened = [];
    const visuals = { setDoor: (slot, side, open) => open > 0 && opened.push(side) };
    const run = (room) => {
      opened.length = 0;
      boarding.enter({ slot: 0, type: 'saloon' }, pose, new THREE.Vector3(-1.6, 0, 0), 0, room);
      let seconds = 0;
      let nearest = Infinity;
      for (; boarding.active && seconds < 6; seconds += 1 / 60) {
        boarding.update(1 / 60, root, 'saloon', pose, visuals, root.position, 0);
        if (!opened.length && Math.abs(root.position.x) < BODIES.saloon.width / 2) nearest = Math.min(nearest, Math.abs(root.position.z));
      }
      return { seconds, nearest };
    };
    run([true, true]);
    assert(opened.length && opened.every((side) => side === -1), 'the near door');
    const round = run([false, true]);
    assert(opened.length && opened.every((side) => side === 1), 'the other door');
    assert(round.nearest > BODIES.saloon.length / 2 && round.seconds < BOARDING.longestWalk + BOARDING.enter.length + 0.1, 'round the car, not through it');
    run([false, false]);
    assert(!opened.length, 'no door');
    assert(DOOR.L > 1);
  });
}
