import { FIXED_DT, HEALTH, PLAYER, STAMINA } from '../src/config.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { crashDamage, createCrashMeter, createHealth, fallDamage, landingSpeed } from '../src/player/health.js';
import { createStamina } from '../src/player/stamina.js';
import { createCarBody, driveCar, rideHeight } from '../src/vehicles/car-physics.js';
import { assert } from './run.js';

const seconds = (n, each) => {
  for (let i = 0; i < Math.round(n / FIXED_DT); i++) each(i * FIXED_DT);
};
const coast = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false };

export default async function (test) {
  await test('stamina lasts, slows to a jog without a jolt, and comes back', () => {
    const s = createStamina();
    let last = PLAYER.sprintSpeed;
    let emptyAt = null;
    seconds(14, (t) => {
      const speed = s.update(!s.exhausted, FIXED_DT);
      assert(speed >= PLAYER.jogSpeed && Math.abs(speed - last) < 0.1, `from ${last} to ${speed} m/s at ${t.toFixed(1)} s`);
      last = speed;
      if (s.exhausted) emptyAt ??= t;
    });
    assert(Math.abs(emptyAt - 12) < 0.2, `empty after ${emptyAt} s`);

    s.use(1);
    seconds(0.9, () => s.update(true, FIXED_DT));
    assert(s.value === 0 && s.exhausted, 'refilled without a pause');
    let again = 0;
    while (s.exhausted) {
      again += FIXED_DT;
      s.update(true, FIXED_DT);
    }
    assert(s.value >= STAMINA.sprintAgain && again < 1.8, `sprint again after ${again} s at ${s.value}`);
    s.use(1);
    seconds(7.1, () => s.update(false, FIXED_DT));
    assert(s.value === 1, `refilled to ${s.value}`);
  });

  await test('health takes damage, stops at zero and heals up to half', () => {
    const hits = [];
    const h = createHealth((hit) => hits.push(hit));
    h.damage(70, 'crash');
    h.damage(0, 'fall');
    h.damage(NaN, 'fall');
    assert(h.value === 30 && hits.length === 1 && hits[0].cause === 'crash', JSON.stringify(hits));
    seconds(7.9, () => h.update(FIXED_DT));
    assert(h.value === 30, 'healed too early');
    seconds(30, () => h.update(FIXED_DT));
    assert(h.value === 50, `healed to ${h.value}`);
    h.damage(500, 'fall');
    seconds(30, () => h.update(FIXED_DT));
    assert(h.value === 0 && hits[1].amount === 50, 'zero is final');
    h.restore();
    assert(h.value === HEALTH.max, 'not restored');
  });

  await test('jumps and small drops are harmless, long falls are not', () => {
    assert(fallDamage(PLAYER.jumpSpeed + 0.5) === 0 && fallDamage(landingSpeed(3)) === 0, 'a small drop hurts');
    assert(fallDamage(landingSpeed(7)) > 20 && fallDamage(landingSpeed(7)) < 80, 'a 7 m fall');
    assert(fallDamage(landingSpeed(14)) >= HEALTH.max, 'a 14 m fall');
    assert(crashDamage(34 / 3.6) === 0, 'a slow crash hurts');
  });

  await test('real cars hurt their driver in hard crashes only, and once per crash', async () => {
    for (const type of ['saloon', 'coupe', 'offroader']) {
      for (const [kmh, least, most] of [[30, 0, 0], [60, 20, 60], [97, 50, 99.9]]) {
        const { world, RAPIER } = await createPhysics();
        world.createCollider(RAPIER.ColliderDesc.cuboid(100, 1, 100).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
        world.createCollider(RAPIER.ColliderDesc.cuboid(10, 5, 1).setTranslation(0, 5, -20).setCollisionGroups(COLLISION.world));
        const car = createCarBody({ world, RAPIER }, type);
        car.rigid.setEnabled(true);
        car.rigid.setTranslation({ x: 0, y: rideHeight(type), z: 0 }, true);
        const meter = createCrashMeter();
        let lost = 0;
        const step = () => {
          driveCar(car, coast);
          world.step();
          lost += meter.step(car.rigid.linvel());
        };
        seconds(0.6, step);
        assert(lost === 0, `${type} was hurt standing still`);
        car.rigid.setLinvel({ x: 0, y: 0, z: -kmh / 3.6 }, true);
        seconds(4, step);
        assert(lost >= least && lost <= most, `${type} into a wall at ${kmh} km/h: lost ${lost.toFixed(1)}`);
      }
    }
  });

  await test('braking and being moved are not crashes', () => {
    const meter = createCrashMeter();
    seconds(3, (t) => assert(meter.step({ x: 0, y: 0, z: -Math.max(0, 50 - 20 * t) }) === 0, 'braking hurts'));
    seconds(0.5, () => meter.step({ x: 0, y: 0, z: -50 }));
    meter.reset();
    assert(meter.step({ x: 0, y: 0, z: 0 }) === 0, 'being moved hurts');
  });
}
