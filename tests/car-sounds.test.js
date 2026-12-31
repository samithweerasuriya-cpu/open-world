import { createCarSounds } from '../src/audio/car-sounds.js';
import { ENGINES, LOOPS, makeLoops } from '../src/audio/loops.js';
import { createMixer } from '../src/audio/mixer.js';
import { makeSounds, SOUNDS } from '../src/audio/sounds.js';
import { ENGINE, LIMITER, TYRES } from '../src/audio/spec.js';
import { createEngine } from '../src/vehicles/engine.js';
import { GEARBOX, HANDLING } from '../src/vehicles/handling.js';
import { LAPTOP, loudness } from './loudness.js';
import { assert, during } from './run.js';

const RATE = 48000;
const DT = 1 / 60;
const KMH = 1 / 3.6;
const TYPES = Object.keys(HANDLING);

/** A car on flat asphalt; `over` changes any of it. */
const car = (type, kmh, throttle, over = {}) => ({
  type, speed: kmh * KMH, throttle, grounded: 4, pace: Math.abs(kmh) * KMH, slip: 0, locked: false, surface: 'asphalt', ...over,
});

const ENGINE_ONLY = { pace: 0 }; // no tyres, no wind

export default async function (test) {
  const made = {};
  for (const _ of makeSounds(made));
  for (const _ of makeLoops(made));

  /**
   * The left ear while a car is driven; `at(time)` gives the car, or null for none.
   * @param {(sounds: object, time: number, mixer: object) => void} [look] after each frame
   */
  const drive = async (seconds, at, look = () => {}) => {
    const context = new OfflineAudioContext(2, seconds * RATE, RATE);
    const mixer = createMixer(context, SOUNDS, made, () => 0.5);
    mixer.setVolumes({ master: 1, effects: 1, ambience: 1, muted: false });
    mixer.setOpen(true);
    const sounds = createCarSounds(mixer);
    for (let n = 1; n < seconds * 60; n++) {
      during(context, n / 60, () => {
        sounds.update(DT, at(n / 60));
        look(sounds, n / 60, mixer);
      });
    }
    return (await context.startRendering()).getChannelData(0);
  };
  /** How loud a car is that has kept this up for a while, as [everything, what a laptop's speakers play]. */
  const steady = async (state) => {
    const data = (await drive(5, () => state)).subarray(4 * RATE);
    return [loudness(data, RATE) + 3, loudness(data, RATE, LAPTOP) + 3];
  };
  const single = async (id, strength) => {
    const data = await drive(0.8, () => null, (_, time, mixer) => Math.abs(time - 0.2) < 0.001 && assert(mixer.play(id, strength)));
    return [loudness(data, RATE) + 3, loudness(data, RATE, LAPTOP) + 3];
  };

  await test('every loop is made, the same on every start, equally strong, and its end meets its start', () => {
    const again = {};
    for (const _ of makeLoops(again));
    let bytes = 0;
    for (const id of LOOPS) {
      assert(made[id]?.length === 1, `${id} is missing`);
      const data = made[id][0].getChannelData(0);
      const other = again[id][0].getChannelData(0);
      let most = 0;
      let sum = 0;
      let square = 0;
      let jump = 0;
      for (let i = 0; i < data.length; i++) {
        most = Math.max(most, Math.abs(data[i]));
        sum += data[i];
        square += data[i] ** 2;
        if (i) jump = Math.max(jump, Math.abs(data[i] - data[i - 1]));
        if (i % 97 === 0) assert(data[i] === other[i], `${id} differs between two starts`);
      }
      const strength = Math.sqrt(square / data.length);
      assert(most < 1 && strength > 0.1 && strength < 0.2, `${id}: peak ${most.toFixed(2)}, strength ${strength.toFixed(2)}`);
      assert(Math.abs(sum / data.length) < 0.01, `${id}: off centre`);
      assert(Math.abs(data[0] - data[data.length - 1]) <= jump, `${id}: a click where it starts again`);
      bytes += data.byteLength;
    }
    for (const list of Object.values(made)) for (const b of list) if (!LOOPS.some((id) => made[id][0] === b)) bytes += b.length * 4;
    assert(bytes < 20.5e6, `${(bytes / 1e6).toFixed(1)} MB of sound`);
  });

  await test('each engine idles, changes up as it pulls away, and down again; its pitch does not only rise', () => {
    for (const type of TYPES) {
      const { idle, redline, gears } = ENGINE[type];
      const { acceleration, topSpeed, brake } = HANDLING[type];
      const engine = createEngine(type);
      engine.begin();
      for (let t = 0; t < 1.5; t += DT) engine.update(DT, 0, 0);
      assert(Math.abs(engine.rpm - idle) < 20 && engine.pull < 0.01, `${type} idles at ${engine.rpm.toFixed()}`);

      let v = 0;
      let drops = 0;
      let before = engine.gear;
      let highest = 0;
      const top = topSpeed * KMH;
      for (let t = 0; t < 40; t += DT) {
        v += acceleration * (1 - (v / top) ** 2) * DT;
        const { rpm } = engine;
        engine.update(DT, v, 1);
        assert(engine.rpm <= redline && engine.rpm > idle * 0.9 && engine.pull >= 0 && engine.pull <= 1);
        highest = Math.max(highest, engine.rpm);
        assert(engine.gear === before || engine.gear === before + 1, `${type} changes from ${before} to ${engine.gear} while it pulls`);
        if (engine.gear !== before) drops += 1;
        before = engine.gear;
        if (t > 39) assert(Math.abs(engine.rpm - rpm) < 3, `${type} is unsteady at top speed`);
      }
      assert(drops >= 3 && engine.gear <= gears.length, `${type} changes up ${drops} times`);
      assert(highest > redline * 0.85, `${type} never revs: ${highest.toFixed()}`);
      for (let t = 0; v > 1; t += DT) {
        v -= brake * DT;
        engine.update(DT, v, -1);
        assert(engine.pull < 0.6 || t < 0.2, 'braking is not pulling');
      }
      for (let t = 0; t < 1; t += DT) engine.update(DT, 0, 0);
      assert(engine.gear === 1 && Math.abs(engine.rpm - idle) < 30, `${type} stands in gear ${engine.gear}`);

      for (let t = 0; t < 2; t += DT) engine.update(DT, -Math.min(5, t * 3, (HANDLING[type].reverseSpeed / 3.6) * 0.9), -1);
      assert(engine.gear === -1 && engine.pull > 0.7 && engine.rpm > idle * 1.5, `${type} in reverse: gear ${engine.gear}, pull ${engine.pull.toFixed(2)}, ${engine.rpm.toFixed()} against ${idle}`);
      engine.update(DT, -5, 1);
      for (let t = 0; t < 0.5; t += DT) engine.update(DT, -4, 1);
      assert(engine.pull < 0.05, 'forward while rolling back is braking');
      for (let t = 0; t < 1; t += DT) engine.update(DT, -20, 0);
      assert(engine.rpm < idle * 1.1, `${type} screams while it rolls back after a spin`);
      for (let t = 0; t < 1; t += DT) engine.update(DT, 20, 1, false);
      assert(engine.rpm > redline * 0.85, `${type} revs freely in the air`);
    }
  });

  await test('touching the key again and again does not make the gears jump', () => {
    for (const type of TYPES) {
      const engine = createEngine(type);
      engine.begin();
      for (let t = 0; t < 3; t += DT) engine.update(DT, 60 * KMH, 0.6);
      let changes = 0;
      let before = engine.gear;
      for (let t = 0; t < 10; t += DT) {
        engine.update(DT, 60 * KMH, t % 1 < 0.6 ? 1 : 0);
        if (engine.gear !== before) changes += 1;
        before = engine.gear;
      }
      assert(changes <= 2, `${type} changes ${changes} times`);
    }
  });

  await test('a speed held by touching the key again and again does not make the gears hunt', () => {
    for (const type of TYPES) {
      const { acceleration, topSpeed, engineBraking } = HANDLING[type];
      const top = topSpeed * KMH;
      for (const band of [2, 4, 8]) {
        for (let held = 20; held <= topSpeed - 10; held += 2) {
          const engine = createEngine(type);
          engine.begin();
          let v = held * KMH;
          let press = true;
          let changes = 0;
          let before = 1;
          for (let t = 0; t < 46; t += DT) {
            if (v > (held + band) * KMH) press = false;
            if (v < (held - band) * KMH) press = true;
            v += (press ? acceleration * (1 - (v / top) ** 2) : -engineBraking) * DT;
            engine.update(DT, v, press ? 1 : 0);
            if (t > 6 && engine.gear !== before) changes += 1; // it begins in first at full speed
            before = engine.gear;
          }
          assert(changes <= 4, `${type} at ${held} km/h, ${band} either way: ${changes} changes in 40 s`);
        }
      }
    }
  });

  await test('with the throttle held down it changes up near the redline, never sits there, and still pulls at top speed', () => {
    for (const type of TYPES) {
      const { redline, gears } = ENGINE[type];
      const { acceleration, topSpeed } = HANDLING[type];
      const top = topSpeed * KMH;
      const engine = createEngine(type);
      engine.begin();
      let v = 0;
      const times = [];
      for (let t = 0; t < 60; t += DT) {
        v += acceleration * (1 - (v / top) ** 2) * DT;
        const { rpm, gear } = engine;
        engine.update(DT, v, 1);
        assert(engine.rpm < redline * 0.95, `${type} at the limit after ${t.toFixed(1)} s`);
        if (engine.gear === gear) continue;
        assert(engine.gear === gear + 1 && rpm > redline * 0.85, `${type} leaves gear ${gear} at ${(rpm / redline).toFixed(2)} of the redline`);
        times.push(t);
      }
      assert(times[0] < 3 && times[2] < 8 && engine.gear === gears.length, `${type}: ${times.map((t) => t.toFixed(1))}, ends in gear ${engine.gear}`);
      assert(engine.rpm < redline * 0.75, `${type} screams at top speed: ${(engine.rpm / redline).toFixed(2)} of the redline`);
      assert(engine.pull > 0.4 && engine.pull < 0.6, `${type} pulls ${engine.pull.toFixed(2)} at top speed`);
    }
  });

  await test('the engine starts once someone sits down, runs only while they do, and one car at a time', async () => {
    let seen = 0;
    const data = await drive(5, (t) => (t < 0.5 ? null : t < 2 ? car('saloon', 0, 0) : t < 3.5 ? car('offroader', 0, 0) : null), (sounds, t, mixer) => {
      const on = sounds.engine !== null;
      if (t < 0.5 || t > 3.6) assert(!on, `an engine at ${t.toFixed(2)} s`);
      if (t > 0.6 + GEARBOX.crank && t < 1.9) assert(on && mixer.looping === 1, 'the saloon');
      if (t > 2.6 + GEARBOX.off && t < 3.4) assert(on && mixer.looping === 1, `the offroader alone, not ${mixer.looping}`);
      if (t > 3.7 + GEARBOX.off) assert(mixer.looping === 0, 'left running');
      seen += on;
    });
    assert(seen > 60);
    const most = (from, to) => data.subarray(from * RATE, to * RATE).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert(most(0, 0.49) === 0 && most(0.55, 0.8) > 0.003, 'the starter');
    assert(most(1.2, 1.9) > 0.002 && most(3.7 + GEARBOX.off, 5) === 0, 'silence after leaving');
  });

  /** A slow vehicle is heard at a share of these speeds, never beyond what it can do. */
  const pace = (type, kmh) => Math.min(kmh, (HANDLING[type].topSpeed * kmh) / 100);
  await test('an engine at cruise stays below a walking step and far below a crash, and can be told from idling and pulling', async () => {
    const [step, crash] = [await single('step-asphalt', 0.4), await single('hit-car-crash', 1)];
    const under = (a, b, least, what) => {
      for (const i of [0, 1]) assert(b[i] - a[i] >= least, `${what}${i ? ' on a laptop' : ''}: ${a[i].toFixed(1)} and ${b[i].toFixed(1)} dB`);
    };
    for (const type of TYPES) {
      const cruises = { '50 km/h': car(type, pace(type, 50), 0.25), '80 km/h': car(type, pace(type, 80), 0.25), 'top speed': car(type, HANDLING[type].topSpeed, 1) };
      const idle = await steady(car(type, 0, 0));
      const pull = await steady(car(type, pace(type, 60), 1, ENGINE_ONLY));
      for (const [speed, state] of Object.entries(cruises)) {
        const cruise = await steady({ ...state, ...ENGINE_ONLY });
        under(cruise, step, 0.5, `${type} at ${speed} and a step`);
        under(cruise, crash, 18, `${type} at ${speed} and a crash`);
        under(idle, cruise, 1, `${type} idling and at ${speed}`);
      }
      under(await steady({ ...cruises['50 km/h'], ...ENGINE_ONLY }), pull, 3, `${type} cruising and pulling`);
      under(pull, crash, 12, `${type} pulling and a crash`);
      assert(idle[1] > -55, `${type} cannot be heard idling on a laptop: ${idle[1].toFixed(1)} dB`);
    }
  });

  const louderBy = (a, b, least, what) => assert(a[1] - b[1] >= least, `${what}: ${a[1].toFixed(1)} and ${b[1].toFixed(1)} dB`);

  await test('top speed with the throttle held sounds like pulling, not like coasting, and is not tiring', async () => {
    const sprint = await single('step-asphalt', 0.85);
    await Promise.all(TYPES.map(async (type) => {
      const top = HANDLING[type].topSpeed;
      const [held, lifted, whole] = await Promise.all([[1, ENGINE_ONLY], [0, ENGINE_ONLY], [1, {}]].map(async ([throttle, over]) => {
        const data = (await drive(5, () => car(type, top, throttle, over))).subarray(4 * RATE);
        return { all: loudness(data, RATE) + 3, bright: loudness(data, RATE, 1500) };
      }));
      assert(held.all > lifted.all + 3 && held.bright > lifted.bright + 4, `${type}: held ${JSON.stringify(held)}, lifted ${JSON.stringify(lifted)}`);
      const pull = await steady(car(type, pace(type, 60), 1, ENGINE_ONLY));
      assert(held.all < pull[0] - 3, `the engine of the ${type} at top speed: ${held.all.toFixed(1)} dB, pulling at 60 ${pull[0].toFixed(1)}`);
      assert(whole.all < sprint[0] - 3, `${type} at top speed: ${whole.all.toFixed(1)} dB, a sprinting step ${sprint[0].toFixed(1)}`);
    }));
  });

  await test('driving as a whole stays below a walking step in town, and below a sprinting one at top speed', async () => {
    const [walk, sprint] = [await single('step-asphalt', 0.4), await single('step-asphalt', 0.85)];
    await Promise.all(TYPES.map(async (type) => {
      for (const kmh of [50, 80]) louderBy(walk, await steady(car(type, kmh, 0.25)), 0.3, `a step and the ${type} at ${kmh} km/h`);
      louderBy(sprint, await steady(car(type, HANDLING[type].topSpeed, 1)), 1, `a sprinting step and the ${type} at top speed`);
    }));
  });

  await test('tyres: rolling grows with speed and changes with the surface, a slide is heard above it and below a crash', async () => {
    const at = (kmh, over) => steady(car('saloon', kmh, 0, over));
    const slow = await at(30);
    const asphalt = await at(80);
    louderBy(asphalt, slow, 2, 'rolling at 80 and at 30');
    for (const surface of ['planks', 'grass', 'soil', 'sand']) louderBy(await at(80, { surface }), asphalt, 1.5, `${surface} and asphalt`);
    louderBy(await at(80, { surface: 'soil' }), await at(80, { surface: 'grass' }), 2, 'gravel and grass');
    const crash = await single('hit-car-crash', 1);
    for (const surface of ['asphalt', 'soil']) {
      const roll = await at(50, { surface });
      louderBy(roll, await at(50, { surface, slip: TYRES.slide.from }), -0.3, 'an ordinary corner is not a slide');
      const slide = await at(50, { surface, slip: 40 });
      louderBy(slide, roll, 6, `sliding on ${surface} and rolling`);
      louderBy(await at(50, { surface, locked: true }), roll, 3, `the handbrake on ${surface} and rolling`);
      louderBy(crash, slide, 8, `a crash and sliding on ${surface}`);
    }
    louderBy(await at(50, { slip: 40 }), await at(50, { slip: 40, grounded: 0 }), 10, 'on the ground and in the air');
  });

  await test('wind begins at 60 km/h and grows', async () => {
    const levels = [];
    await drive(3, (t) => car('coupe', [50, 100, 190][Math.floor(t)], 0), (sounds, t) => {
      if (Math.abs((t % 1) - 0.9) < 0.005) levels.push(sounds.levels[sounds.levels.length - 1]);
    });
    assert(levels[0] === 0 && levels[1] > 0 && levels[2] > levels[1] * 2, levels.join());
  });

  await test('the three engines differ: the offroader deepest, the coupe brightest', async () => {
    const depth = {}; // dB that a small speaker loses
    const bright = {}; // dB between everything and what is above 1500 Hz
    for (const type of TYPES) {
      const data = (await drive(3, () => car(type, 60, 0.6, ENGINE_ONLY))).subarray(2 * RATE);
      const all = loudness(data, RATE);
      depth[type] = all - loudness(data, RATE, LAPTOP);
      bright[type] = all - loudness(data, RATE, 1500);
    }
    const text = JSON.stringify({ depth, bright });
    assert(depth.offroader > Math.max(depth.saloon, depth.coupe) + 1, text);
    assert(bright.coupe < bright.saloon - 2 && bright.saloon < bright.offroader, text);
  });

  await test('a car driven hard through everything never reaches the ceiling, and never clicks', async () => {
    const wild = (t) => car(TYPES[Math.floor(t / 2) % 3], 120 * Math.abs(Math.sin(t * 3)), Math.sign(Math.sin(t * 7)), {
      grounded: t % 1 < 0.8 ? 4 : 0, slip: 60 * Math.abs(Math.sin(t * 5)), locked: t % 3 < 1, surface: ['asphalt', 'soil', 'planks'][Math.floor(t * 4) % 3],
    });
    const data = await drive(6, wild);
    let most = 0;
    for (const v of data) most = Math.max(most, Math.abs(v));
    assert(most > 0.02 && most < LIMITER.ceiling * 0.7, `reaches ${most.toFixed(2)}`);
  });
  assert(Object.keys(ENGINE).every((type) => (ENGINE[type].recording ?? type) in ENGINES) && Object.keys(ENGINES).every((type) => type in ENGINE));
}
