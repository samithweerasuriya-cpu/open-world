import * as THREE from 'three';
import { BOARDING, THROWN } from '../src/config.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { createFall } from '../src/player/fall.js';
import { createBoarding } from '../src/player/boarding.js';
import { BODIES, barPoint, buildCarGeometry } from '../src/vehicles/car-models.js';
import { createCarBody, driveCar, restoreCarBody, rideHeight } from '../src/vehicles/car-physics.js';
import { createEngine } from '../src/vehicles/engine.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

/** A motorbike on a wide floor. */
async function road(standard = true) {
  const { world, RAPIER } = await createPhysics();
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
  const car = createCarBody({ world, RAPIER }, 'bike');
  const engine = createEngine('bike');
  engine.begin();
  engine.standard = standard;
  car.rigid.setEnabled(true);
  const it = {
    world, RAPIER, car, speed: 0,
    up: () => {
      const q = car.rigid.rotation();
      return 1 - 2 * (q.x * q.x + q.z * q.z);
    },
    nose: () => {
      const q = car.rigid.rotation();
      return Math.asin(-2 * (q.y * q.z - q.w * q.x));
    },
    ride(seconds, throttle, steer = 0, more = {}, each) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        it.speed = driveCar(car, throttle === null ? null : { throttle, steer, engine: standard ? engine : null, standard, ...more });
        world.step();
        each?.();
      }
    },
    until(kmh, throttle = 1) {
      for (let i = 0; it.speed * 3.6 < kmh && i < 1500; i++) it.ride(1 / 60, throttle);
    },
    again() {
      restoreCarBody(car);
      car.rigid.setTranslation({ x: 0, y: rideHeight('bike'), z: 0 }, true);
      car.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      car.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
      car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
      it.ride(0.6, 0);
    },
  };
  it.again();
  return it;
}

export default async function (test) {
  await test('a motorbike: straight on without steering, the front wheel up at full throttle, and down again by itself', async () => {
    for (const standard of [true, false]) {
      const it = await road(standard);
      let high = 0;
      let after = 0;
      it.ride(10, 1, 0, {}, () => {
        high = Math.max(high, it.nose());
        if (it.speed > 24) after = Math.max(after, it.nose());
      });
      const { x } = it.car.rigid.translation();
      assert(Math.abs(x) < 1 && it.up() > 0.99, `it drifts ${x.toFixed(2)} m, up ${it.up()}`);
      assert(high > 0.2 && high < 0.6 && after < 0.12, `front wheel: ${high.toFixed(2)}, then ${after.toFixed(2)}`);
      it.again();
      it.ride(4, 0.7, 0, {}, () => (after = Math.max(after, it.nose())));
      assert(after < 0.12, 'it only lifts at full throttle');
      it.ride(8, -1, 0, {}, () => assert(it.nose() > -0.35 && it.up() > 0.8, `over the front: ${it.nose()}`));
    }
  });

  await test('a motorbike leans into every bend, on wet ground less, stands up again, and nobody has to hold it', async () => {
    const it = await road();
    const bend = (kmh, steer, more) => {
      it.again();
      it.until(kmh);
      let lean = 0;
      let slip = 0;
      it.ride(1.6, 0.4, steer, more, () => {
        if (Math.abs(it.car.leaning) > Math.abs(lean)) lean = it.car.leaning;
        slip = Math.max(slip, it.car.slip);
      });
      it.ride(1.2, 0.2, 0, more);
      assert(Math.abs(it.car.leaning) < 0.06 && it.up() > 0.98, `${kmh} km/h, ${steer}: still leans ${it.car.leaning}`);
      assert(slip < 20 && Math.abs(lean) < 0.95, `${kmh} km/h, ${steer}: slips ${slip}, leans ${lean}`);
      return lean;
    };
    for (const kmh of [20, 50, 90, 140]) {
      const [right, left] = [bend(kmh, 1), bend(kmh, -1)];
      assert(right > 0.25 && left < -0.25 && Math.abs(right + left) < 0.08, `${kmh} km/h: ${right}, ${left}`);
      assert(bend(kmh, 0.3) < right + 0.02, 'less for less');
    }
    assert(bend(90, 1, { wet: 1 }) < bend(90, 1) + 0.02, 'wet');
    it.again();
    it.until(70);
    it.ride(0.7, 0, 1, { handbrake: true });
    it.ride(1.5, 0.2);
    assert(it.up() > 0.97 && it.car.slip < 4, `after a slide: up ${it.up()}, slip ${it.car.slip}`);
  });

  await test('a parked motorbike leans on its stand, falls when a car hits it, and comes up again for its rider', async () => {
    const it = await road();
    it.ride(4, null);
    const { stand } = HANDLING.bike.lean;
    assert(Math.abs(it.car.leaning + stand) < 0.05 && Math.hypot(it.car.rigid.linvel().x, it.car.rigid.linvel().z) < 0.05, `on its stand: ${it.car.leaning}`);
    it.car.rigid.applyTorqueImpulse({ x: 0, y: 0, z: 200 }, true);
    it.ride(3, null);
    assert(it.up() < 0.5, `it stands like a wall: ${it.up()}`);
    it.ride(2, 0);
    assert(it.up() > 0.97, `it stays down: ${it.up()}`);
  });

  await test('hands on the grips and feet on the pegs, wherever the bars are, and no door', () => {
    const boarding = createBoarding();
    const root = new THREE.Group();
    const pose = { position: new THREE.Vector3(3, 0.51, 2), rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7) };
    const at = new THREE.Vector3();
    for (const steer of [-0.8, 0, 0.8]) {
      boarding.sit(root, 'bike', pose, steer);
      for (const k of [0, 1]) {
        barPoint(at, 'bike', k, -steer / BOARDING.bars).applyQuaternion(pose.rotation).add(pose.position);
        assert(boarding.view.limbs.hands[k].at.distanceTo(at) < 1e-6 && boarding.view.limbs.feet[k].weight === 1, 'hand');
      }
    }
    barPoint(at, 'bike', 1, 0.4);
    assert(at.z < barPoint(new THREE.Vector3(), 'bike', 1, 0).z, 'to the left, the right grip goes forward');
    boarding.enter({ slot: 0, type: 'bike' }, pose, new THREE.Vector3(1.5, 0, 2), 0);
    let opened = 0;
    for (let i = 0; i < 300 && boarding.active; i++) boarding.update(1 / 60, root, 'bike', pose, { setDoor: (slot, side, open) => (opened += open) }, at, 0);
    assert(!boarding.active && opened === 0, 'a door');
    const made = buildCarGeometry('bike');
    for (const part of ['paint', 'trim', 'bars', 'far', 'low']) assert(made[part].getAttribute('position').array.every(Number.isFinite), part);
  });

  await test('somebody thrown off lies for a moment and is on the feet again within four seconds, also when they never land', () => {
    for (const lands of [0.4, Infinity]) {
      const fall = createFall();
      fall.begin();
      let seconds = 0;
      let down = 0;
      for (; fall.active && seconds < 9; seconds += 1 / 60) {
        fall.step(1 / 60, seconds > lands);
        down = Math.max(down, fall.down);
      }
      assert(down === 1 && fall.down === 0 && seconds < (lands < 1 ? 2.6 : 5) && seconds > THROWN.lies + THROWN.rises, `${seconds} s, down ${down}`);
    }
  });

  await test('a motorbike is never in the traffic and has its own place in the tables', () => {
    const { type, count } = WORLD.bike;
    assert(count > 2 && !(type in WORLD.vehicles) && !(type in WORLD.rare) && !WORLD.specials.includes(type) && BODIES[type].bike && HANDLING[type].lean);
  });
}
