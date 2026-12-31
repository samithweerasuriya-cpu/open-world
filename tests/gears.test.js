import { soundCar, harmOf } from '../src/vehicles/damage.js';
import { createEngine } from '../src/vehicles/engine.js';
import { GEARBOX, HANDLING, HARM } from '../src/vehicles/handling.js';
import { readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { createSettings } from '../src/save/settings.js';
import { assert } from './run.js';

const DT = 1 / 60;
const KMH = 1 / 3.6;

/** Flat out from a standstill. @returns seconds to each speed in km/h, and the speed after 30 s */
function flatOut(type, marks, engine) {
  const { acceleration, topSpeed } = HANDLING[type];
  const top = topSpeed * KMH;
  const times = {};
  let v = 0;
  for (let t = 0; t < 30; t += DT) {
    engine?.update(DT, v, 1);
    v += acceleration * (engine ? engine.force : 1) * (1 - (v / top) ** 2) * DT;
    for (const mark of marks) if (v >= mark * KMH) times[mark] ??= t;
  }
  return { times, top: v / KMH };
}

export default async function (test) {
  await test('with gears each car is as quick as without them, within 5 percent, and changes with a short dip', () => {
    for (const type in HANDLING) {
      const engine = createEngine(type);
      engine.begin();
      engine.standard = true;
      const { topSpeed } = HANDLING[type];
      const marks = topSpeed > 105 ? [80, 100] : [0.65, 0.8].map((share) => Math.round(topSpeed * share)); // the slow specials never see 100
      const [plain, geared] = [flatOut(type, marks), flatOut(type, marks, engine)];
      for (const mark of marks) assert(Math.abs(geared.times[mark] / plain.times[mark] - 1) < 0.05, `${type} to ${mark}: ${geared.times[mark]} s, was ${plain.times[mark]} s`);
      assert(Math.abs(geared.top / plain.top - 1) < 0.02, `${type} tops out at ${geared.top}`);
      engine.begin();
      engine.standard = true;
      let dips = 0;
      let v = 0;
      for (let t = 0; t < 20; t += DT) {
        const { gear } = engine;
        engine.update(DT, v, 1);
        if (engine.gear !== gear) {
          dips += 1;
          assert(engine.force < 0.4, 'no dip');
        }
        v = Math.min(v + 0.08, HANDLING[type].topSpeed * KMH);
      }
      assert(dips >= 3, `${type} changes ${dips} times`);
    }
  });

  await test('by hand the gears stay where they are, never overrev, and the car can always be driven', () => {
    const engine = createEngine('saloon');
    engine.begin();
    engine.standard = true;
    engine.manual = true;
    const hold = (kmh, throttle, seconds = 1) => {
      for (let t = 0; t < seconds; t += DT) engine.update(DT, kmh * KMH, throttle);
    };
    hold(40, 1);
    assert(engine.gear === 1 && engine.force > 0.9);
    hold(52, 1);
    assert(engine.gear === 1 && engine.force === 0, 'it runs into the limiter');
    assert(engine.shift(1) && engine.gear === 2);
    hold(60, 1);
    assert(engine.gear === 2 && engine.force > 0.9);
    assert(!engine.shift(-1) && engine.gear === 2, 'first would turn too fast');
    engine.shift(1);
    hold(60, 1);
    engine.shift(1);
    hold(20, 1);
    assert(engine.gear === 4 && engine.force > 0.25 && engine.force < 0.8, 'too high a gear is weak, but it goes');
    hold(1, 0);
    assert(engine.gear === 1, 'standing it is in first');
    assert(!engine.shift(-1));
    hold(-5, -1);
    assert(engine.gear === -1 && engine.force === 1 && !engine.shift(1), 'reverse needs no hand');
    engine.manual = false;
    hold(120, 1, 6);
    assert(engine.gear >= 3, 'the automatic takes over');
  });

  await test('held down, the automatic takes a lower gear; a touch of the key does not make it hunt', () => {
    const engine = createEngine('coupe');
    engine.begin();
    engine.standard = true;
    for (let t = 0; t < 12; t += DT) engine.update(DT, 60 * KMH, 0.1);
    for (let t = 0; t < 1; t += DT) engine.update(DT, 36 * KMH, 0.1);
    const cruising = engine.gear;
    assert(cruising >= 3);
    for (let t = 0; t < 2.5; t += DT) engine.update(DT, 36 * KMH, 1);
    assert(engine.gear < cruising);
    let changes = 0;
    for (let t = 0; t < 40; t += DT) {
      const { gear } = engine;
      engine.update(DT, (70 + 2 * Math.sin(t)) * KMH, t % 1 < 0.35 ? 1 : 0);
      if (engine.gear !== gear) changes += 1;
    }
    assert(changes <= 6, `${changes} changes in 40 s of tapping`);
  });

  await test('only a hard hit is felt; however often it is hit, a car can still be driven', () => {
    const { harm } = soundCar();
    for (let i = 0; i < 30; i++) assert(harmOf(harm, 'front', { x: -0.5, z: -2 }, 0.55, HARM.from - 0.1) === '');
    assert(harm.power === 1 && harm.pull === 0 && harm.burst === -1, 'knocks change nothing');
    assert(harmOf(harm, 'front', { x: -0.5, z: -2 }, 0.6, 8) === 'engine');
    assert(harm.power < 1 && harm.pull < 0 && harm.burst === -1);
    assert(harmOf(harm, 'front', { x: -0.5, z: -2 }, 1, 15) === 'tyre' && harm.burst === 0);
    for (let i = 0; i < 50; i++) harmOf(harm, 'front', { x: -0.5, z: -2 }, 1, 20);
    assert(harm.power === HARM.least && harm.pull === -HARM.pullMost && harm.burst === 0);
    const right = soundCar().harm;
    harmOf(right, 'back', { x: 0.6, z: 2 }, 1, 20);
    assert(right.burst === 3 && right.power === 1 && right.pull === 0, 'from behind only the tyre');
  });

  await test('both settings are kept, travel in a save file, and nonsense is left out', () => {
    const open = (stored) => createSettings({ get: (key, other) => (key === 'settings' ? stored : other), set: () => true }).values;
    assert(open(null).gears === 'auto' && open(null).damageDrives === true);
    assert(open({ gears: 'manual', damageDrives: false }).gears === 'manual' && open({ damageDrives: false }).damageDrives === false);
    assert(open({ gears: 'six', damageDrives: 'no' }).gears === 'auto' && open({ damageDrives: 'no' }).damageDrives === true);
    const { data } = readSaveFile(writeSaveFile({ version: 2, settings: { gears: 'manual', damageDrives: false } }));
    assert(data.settings.gears === 'manual' && data.settings.damageDrives === false);
    assert(GEARBOX.slack < 0.5);
  });
}
