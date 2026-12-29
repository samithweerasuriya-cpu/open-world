import { centreOf } from '../src/world/polygon.js';
import { Object3D, Quaternion, Vector3 } from 'three';
import { createAudioSystem } from '../src/audio/audio.js';
import { createBreath } from '../src/audio/breath.js';
import { createDoors } from '../src/audio/doors.js';
import { createFootsteps } from '../src/audio/footsteps.js';
import { createImpacts, solidPropAt, strengthOf } from '../src/audio/impacts.js';
import { createMixer } from '../src/audio/mixer.js';
import { makeLoops } from '../src/audio/loops.js';
import { startMakingSounds } from '../src/audio/make-sounds.js';
import { makeSounds, SOUNDS } from '../src/audio/sounds.js';
import { AROUND, AUDIO, BREATH, HITS, LIMITER, PROP_MATERIAL, PROP_THUMP } from '../src/audio/spec.js';
import { PLAYER } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createBoarding } from '../src/player/boarding.js';
import { BODIES } from '../src/vehicles/car-models.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { PROP_BEHAVIOUR } from '../src/world/prop-behaviour.js';
import { SURFACES } from '../src/world/underfoot.js';
import { LAPTOP, loudness } from './loudness.js';
import { assert } from './run.js';

const RATE = 48000;
const cityPlan = createCityPlan(1);
const FULL = { master: 1, effects: 1, ambience: 1, muted: false };

const tone = (seconds, size = 1, hz = 440) => {
  const buffer = new AudioBuffer({ length: seconds * RATE, sampleRate: RATE });
  buffer.getChannelData(0).forEach((_, i, data) => (data[i] = size * Math.sin((i / RATE) * hz * Math.PI * 2)));
  return buffer;
};
const peak = (buffer, from = 0, to = buffer.duration) => {
  let most = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    for (const v of buffer.getChannelData(c).subarray(from * RATE, to * RATE)) most = Math.max(most, Math.abs(v));
  }
  return most;
};
/** Plays into memory. `at` holds what to do at which second. */
const record = (seconds, sounds, buffers, at) => {
  const context = new OfflineAudioContext(2, seconds * RATE, RATE);
  const mixer = createMixer(context, sounds, buffers, () => 0.5);
  for (const [time, act] of Object.entries(at)) {
    if (Number(time) === 0) act(mixer);
    else context.suspend(Number(time)).then(() => {
      act(mixer);
      context.resume();
    });
  }
  return context.startRendering();
};

export default async function (test) {
  await test('a car door is heard once when it opens and once when it falls shut, in step with the climbing', () => {
    for (const kind of ['enter', 'exit']) {
      const boarding = createBoarding();
      const heard = [];
      let shown = 0;
      const doors = createDoors({ player: { climbing: boarding.view, character: { root: { position: null } } } }, (id) => heard.push({ id, shown }));
      const pose = { position: new Vector3(), rotation: new Quaternion() };
      const visuals = { setDoor: (slot, side, open) => (shown = open) };
      const root = new Object3D();
      const feet = new Vector3(-1.5, 0, 0);
      const climb = (frames, dt = 1 / 60) => {
        for (let i = 0; i < frames && boarding.active; i++) {
          boarding.update(dt, root, 'saloon', pose, visuals, feet, 0);
          doors.update();
        }
      };
      boarding[kind]({ slot: 0 }, pose, feet, 0);
      climb(200);
      assert(heard.map(({ id }) => id).join() === 'car-door-open,car-door-shut', `${kind}: ${JSON.stringify(heard)}`);
      assert(heard[0].shown > 0 && heard[0].shown < 0.2 && heard[1].shown === 0, `${kind}: out of step, ${JSON.stringify(heard)}`);
      heard.length = 0;
      boarding[kind]({ slot: 0 }, pose, feet, 0);
      climb(24);
      boarding.cancel(visuals);
      doors.update();
      assert(heard.length === 1, `${kind}: a climb that was broken off shuts no door`);
      boarding[kind]({ slot: 0 }, pose, feet, 0);
      climb(50, 0.1); // a slow computer
      assert(heard.length === 3, `${kind} in long frames: ${JSON.stringify(heard)}`);
    }
  });

  await test('the mixer plays a quiet sound as it is, and no pile of sounds passes the ceiling', async () => {
    const sounds = { a: { level: 1 } };
    const play = (size, count) => record(1, sounds, { a: [tone(1, size)] }, {
      0(mixer) {
        mixer.setVolumes(FULL);
        mixer.setOpen(true);
        for (let i = 0; i < count; i++) assert(mixer.play('a', 1));
      },
    });
    // The pan of a mono sound in the middle takes 3 dB from each side.
    const quiet = peak(await play(0.1, 1), 0.5) / (0.1 * Math.SQRT1_2);
    assert(quiet > 0.89 && quiet < 1.12, `a quiet sound changes by a factor of ${quiet.toFixed(2)}`);
    const pile = peak(await play(1, AUDIO.voices));
    assert(pile > 0.3 && pile <= LIMITER.ceiling, `${AUDIO.voices} sounds at once reach ${pile.toFixed(3)}`);
  });

  await test('sound is silent when closed or muted, and fades instead of cutting', async () => {
    const start = (levels, open) => (mixer) => {
      mixer.setVolumes(levels);
      mixer.setOpen(open);
      mixer.play('a', 1);
    };
    const render = (at) => record(2, { a: { level: 1 } }, { a: [tone(2, 0.3)] }, at);
    assert(peak(await render({ 0: start(FULL, false) })) === 0, 'closed from the start');
    assert(peak(await render({ 0: start({ ...FULL, muted: true }, true) }), 0.1) === 0, 'muted');
    assert(peak(await render({ 0: start({ ...FULL, master: 0 }, true) }), 0.1) === 0, 'master at 0');
    assert(peak(await render({ 0: start({ ...FULL, effects: 0 }, true) }), 0.1) === 0, 'effects at 0');
    assert(peak(await render({ 0: start({ ...FULL, ambience: 0 }, true) }), 0.1) > 0.1, 'ambience at 0 leaves effects');
    const paused = await render({ 0: start(FULL, true), 0.5: (m) => m.setOpen(false), 1.5: (m) => m.setOpen(true) });
    assert(peak(paused, 0.4, 0.5) > 0.1, 'playing before the pause');
    assert(peak(paused, 0.51, 0.53) > 0.05, 'the pause must not cut');
    assert(peak(paused, 0.52 + AUDIO.fade, 1.5) === 0, 'silent while paused');
    assert(peak(paused, 1.52 + AUDIO.fade, 2) > 0.1, 'back after the pause');
  });

  await test('never more than 32 sounds: near and loud ones win', async () => {
    const context = new OfflineAudioContext(2, RATE, RATE);
    const mixer = createMixer(context, { a: { level: 1 } }, { a: [tone(1)] }, () => 0.5);
    mixer.setOpen(true);
    const at = (x) => ({ x, y: 0, z: 0 });
    assert(!mixer.play('a', 1, at(AUDIO.far + 1)), 'too far away to hear');
    for (let i = 0; i < AUDIO.voices; i++) assert(mixer.play('a', 0.6, at(40)), `sound ${i}`);
    assert(mixer.playing === AUDIO.voices);
    assert(!mixer.play('a', 0.6, at(90)), 'a sound further away waits for room');
    assert(!mixer.play('a', 0.2, at(40)), 'and so does a quieter one');
    assert(mixer.play('a', 0.6, at(5)) && mixer.play('a', 1, at(40)), 'nearer or louder takes a place');
    assert(mixer.playing === AUDIO.voices, `${mixer.playing} at once`);
  });

  await test('equal sounds keep their pause, unless the next is clearly harder', async () => {
    let played = 0;
    const hit = (strength, expected) => (mixer) => {
      const plays = mixer.play('a', strength);
      assert(plays === expected, `strength ${strength}: ${plays}`);
      played += plays;
    };
    await record(1, { a: { level: 1, gap: 0.2 } }, { a: [tone(0.1)] }, {
      0(mixer) {
        mixer.setOpen(true);
        hit(0.5, true)(mixer);
        for (let i = 0; i < 10; i++) hit(0.55, false)(mixer);
      },
      0.1: hit(0.5, false), 0.15: hit(0.9, true), 0.25: hit(0.9, false), 0.5: hit(0.5, true),
    });
    assert(played === 3);
  });

  const made = {};
  for (const _ of makeSounds(made));

  await test('a worker makes the same sounds, and without a working one the game makes them itself', async () => {
    const reach = { reach: async () => {} };
    const loops = {};
    for (const _ of makeLoops(loops));
    const all = { ...made, ...loops };
    const check = (buffers, how) => {
      assert(Object.keys(buffers).length === Object.keys(all).length, `${how}: ${Object.keys(buffers).length} sounds`);
      for (const [id, list] of Object.entries(all)) {
        assert(buffers[id].length === list.length, `${how}: ${id}`);
        list.forEach((buffer, i) => {
          const other = buffers[id][i].getChannelData(0);
          assert(buffer.getChannelData(0).every((v, n) => v === other[n]), `${how}: ${id} ${i} differs`);
        });
      }
    };
    const fake = (behave) => () => {
      const worker = { terminate() {} };
      setTimeout(() => behave(worker));
      return worker;
    };
    let real = null;
    let failed = false;
    const buffers = {};
    await startMakingSounds(buffers, () => {
      real = new Worker(new URL('../src/audio/sound-worker.js', import.meta.url), { type: 'module' });
      real.addEventListener('error', () => (failed = true));
      return real;
    }).finish({ reach: () => assert(false, 'the worker left work to the game') });
    assert(real && !failed);
    check(buffers, 'worker');
    for (const [how, open] of Object.entries({
      none: () => { throw new Error('no workers here'); },
      'a file that does not load': fake((w) => w.onerror({})),
      'an old file': fake((w) => {
        w.onmessage({ data: { id: 'step-asphalt', data: new Float32Array(9) } });
        w.onmessage({ data: null });
      }),
    })) {
      const own = {};
      await startMakingSounds(own, open).finish(reach);
      check(own, how);
    }
  });

  await test('every sound is made, the same on every start, neither silent nor clipped, with variants that differ', async () => {
    let bytes = 0;
    const again = {};
    for (const _ of makeSounds(again));
    for (const [id, { variants, level, exact }] of Object.entries(SOUNDS)) {
      assert(made[id].length === variants && (variants > 1 || exact || ['ship-horn', 'far-siren', 'tower-bell'].includes(id)) && level > 0 && level <= 1, id);
      const seen = new Set();
      made[id].forEach((buffer, i) => {
        const data = buffer.getChannelData(0);
        bytes += data.byteLength * buffer.numberOfChannels;
        let most = 0;
        let sum = 0;
        for (const v of data) {
          most = Math.max(most, Math.abs(v)); // NaN makes this NaN, and the check below fails
          sum += v;
        }
        assert(most > 0.5 && most < 1, `${id} ${i}: peak ${most}`);
        assert(Math.abs(sum / data.length) < 0.01, `${id} ${i}: off centre`);
        assert(Math.abs(data[0]) < 0.2 && Math.abs(data[data.length - 1]) < 0.001, `${id} ${i}: starts or ends with a click`);
        const print = data.slice(100, 400).join();
        seen.add(print);
        assert(print === again[id][i].getChannelData(0).slice(100, 400).join(), `${id} ${i}: differs between two starts`);
      });
      assert(seen.size === variants, `${id}: two variants are equal`);
    }
    assert(bytes < 20e6, `${(bytes / 1e6).toFixed(1)} MB of sound`);
  });

  await test('every sound can be heard at the volume the game starts with, soft and hard', async () => {
    for (const id of Object.keys(SOUNDS)) {
      const loud = [];
      const ambient = SOUNDS[id].bus === 'ambience'; // never softer than this, see around.js
      for (const strength of [ambient ? AROUND.strength[0] : 0.15, 1]) {
        const out = await record(0.5, SOUNDS, made, {
          0(mixer) {
            mixer.setVolumes({ ...FULL, master: 0.5 });
            mixer.setOpen(true);
            assert(mixer.play(id, strength), id);
          },
        });
        loud.push(peak(out));
      }
      assert(loud[0] > 0.0005 && loud[1] < LIMITER.ceiling, `${id}: ${loud}`);
      assert(loud[1] > loud[0] * (ambient ? 1.3 : 3), `${id}: hard must be louder than soft: ${loud}`);
    }
  });

  /** How loud these are together at the player, as [everything, what a laptop's speakers play, only its lower part]. */
  const loudnessOf = async (list) => {
    const from = 0.2; // the volume has settled
    const sums = [0, 0, 0];
    const rounds = 3;
    for (let n = 0; n < rounds; n++) {
      const out = await record(0.8, SOUNDS, made, {
        0(mixer) {
          mixer.setVolumes(FULL);
          mixer.setOpen(true);
        },
        [from](mixer) {
          for (const [id, strength] of list) mixer.play(id, strength, null, n % made[id].length);
        },
      });
      const data = out.getChannelData(0).subarray(from * RATE);
      [[0], [LAPTOP], [LAPTOP, 800]].forEach((range, i) => (sums[i] += 10 ** (loudness(data, RATE, ...range) / 10)));
    }
    return sums.map((sum) => 10 * Math.log10(sum / rounds) + 3); // the pan takes 3 dB from each side
  };
  const louder = (a, b, least, what) => {
    for (const i of [0, 1]) assert(a[i] - b[i] >= least, `${what}${i ? ' on a laptop' : ''}: ${a[i].toFixed(1)} and ${b[i].toFixed(1)} dB`);
  };

  await test('loudness is measured as the ear hears it', () => {
    const at = (hz, ...range) => loudness(tone(0.5, 1, hz).getChannelData(0), RATE, ...range);
    for (const [hz, expected] of [[1000, -3], [100, -22.1], [250, -11.6], [4000, -2]]) {
      assert(Math.abs(at(hz) - expected) < 0.3, `${hz} Hz: ${at(hz).toFixed(1)} dB`);
    }
    assert(at(100, LAPTOP) < -40 && Math.abs(at(1000, LAPTOP) + 3) < 0.3, 'without the lows');
  });

  await test('hard ground is at least as loud as soft, and a hard landing about 6 dB louder than a step', async () => {
    const steps = {};
    for (const surface of SURFACES) {
      steps[surface] = await loudnessOf([[`step-${surface}`, 1]]);
      const land = await loudnessOf([[`land-${surface}`, 1]]);
      louder(land, steps[surface], 5.5, `landing on ${surface} and a step`);
      assert(land[0] - steps[surface][0] < 8, `landing on ${surface} is ${(land[0] - steps[surface][0]).toFixed(1)} dB above a step`);
    }
    for (const hard of ['asphalt', 'pavement', 'planks']) {
      for (const soft of ['grass', 'soil', 'sand']) louder(steps[hard], steps[soft], 0, `${hard} and ${soft}`);
    }
  });

  await test('the heavier the thing a car hits, the louder', async () => {
    const alone = {};
    for (const material of ['tin', 'iron', 'pole', 'trunk']) alone[material] = await loudnessOf([[`hit-${material}`, 1]]);
    louder(alone.iron, alone.tin, 1, 'iron and tin');
    louder(alone.pole, alone.iron, 0.5, 'pole and iron');
    louder(alone.trunk, alone.pole, -0.6, 'trunk and pole');

    const loose = [];
    const solid = [];
    for (const type in PROP_MATERIAL) {
      const { kind, shapes } = PROP_BEHAVIOUR[type];
      const list = [];
      if (kind === 'solid') list.push(['hit-car-crash', 1], [`hit-${PROP_MATERIAL[type]}`, 1]); // as `collided` plays them
      else createImpacts({}, (...sound) => list.push(sound)).propHit({ type, vehicleId: 1, strength: HITS.prop.to, position: null });
      const mass = kind === 'solid' ? Infinity : shapes.reduce((sum, shape) => sum + shape.mass, 0);
      (kind === 'solid' ? solid : loose).push({ type, mass, heard: await loudnessOf(list) });
    }
    const slack = -0.2; // less than anyone hears
    for (const a of loose) {
      for (const b of loose) if (a.mass > b.mass) louder(a.heard, b.heard, slack, `${a.type} and ${b.type}`);
      for (const b of solid) louder(b.heard, a.heard, 1, `${b.type}, which stands fast, and ${a.type}`);
    }
  });

  await test('a door is louder than a step and quieter than a hit, the starter between a walking and a sprinting step', async () => {
    const step = await loudnessOf([['step-asphalt', 0.4]]);
    const open = await loudnessOf([['car-door-open', 1]]);
    const shut = await loudnessOf([['car-door-shut', 1]]);
    louder(shut, step, 5, 'shutting a door and a step');
    louder(shut, open, 3, 'shutting and opening a door');
    louder(await loudnessOf([['hit-car-bump', 0.8]]), shut, 1, 'a hit and shutting a door');
    louder(await loudnessOf([['step-asphalt', 0.85]]), await loudnessOf([['car-starter', 1]]), 1, 'a sprinting step and the starter');
    louder(await loudnessOf([['car-starter', 1]]), step, 0, 'the starter and a step');
  });

  await test('every hit and landing keeps its thump on speakers without bass', async () => {
    for (const id of Object.keys(SOUNDS).filter((s) => /^(hit|land)-/.test(s))) {
      const [all, small, thump] = await loudnessOf([[id, 1]]);
      assert(all - small < 1.5, `${id} loses ${(all - small).toFixed(1)} dB`);
      assert(small - thump < 8, `${id}: the thump is ${(small - thump).toFixed(1)} dB below the rest`);
    }
  });

  await test('steps follow the gait and the surface; none in the air, in a car or while getting in', () => {
    const plan = createCityPlan(1);
    const { cityRect, blocks } = plan.network;
    const heard = [];
    const player = {
      boarding: false, character: { phase: 0 },
      state: { vehicleId: null, grounded: true, placements: 1, velocity: { x: 0, y: 0, z: 0 } },
      transform: { render: { position: { x: 0, y: 0, z: 0 } } },
    };
    const { state, character, transform: { render: { position } } } = player;
    const steps = createFootsteps({ player, plan }, (id, strength) => heard.push({ id, strength }));
    const run = (seconds, cycles, each = () => {}) => {
      heard.length = 0;
      for (let i = 0; i < seconds * 60; i++) {
        character.phase = (character.phase + cycles / 60) % 1;
        each(i / 60);
        steps.update(1 / 60);
      }
      return heard;
    };
    const stand = (x, z, y) => Object.assign(position, { x, z, y: y + PLAYER.halfHeight + PLAYER.radius });
    const green = blocks.find((b) => b.kind === 'promenade' && b.green).green.pieces[0].points;
    const lawn = centreOf(green);
    const road = plan.network.segments[0].points[0];
    const paved = blocks.find((b) => b.kind === 'block' && !b.place);
    const kerbside = { x: (paved.points[0].x + paved.inner[0].x) / 2, z: (paved.points[0].z + paved.inner[0].z) / 2 };
    const spots = {
      asphalt: [road.x, road.z, 0], pavement: [kerbside.x, kerbside.z, 0.15], planks: [cityRect.x0 - 5, 0, 0.04],
      grass: [lawn.x, lawn.z, 0.18], sand: [cityRect.x0 - 20, 60, -0.4],
      soil: [cityRect.x1 + 40, 60, plan.terrain.height(cityRect.x1 + 40, 60)],
    };
    state.velocity.x = PLAYER.walkSpeed;
    for (const surface of SURFACES) {
      if (!spots[surface]) continue;
      stand(...spots[surface]);
      const list = run(2, 1);
      assert(list.length >= 3 && list.length <= 5 && list.every(({ id }) => id === `step-${surface}`), `${surface}: ${JSON.stringify(list)}`);
    }
    const walking = run(2, 1)[0].strength;
    state.velocity.x = PLAYER.sprintSpeed;
    assert(run(2, 1)[0].strength > walking, 'running is louder');

    state.vehicleId = 3;
    assert(run(2, 1).length === 0, 'in a car');
    state.vehicleId = null;
    player.boarding = true;
    assert(run(2, 1).length === 0, 'getting in');
    player.boarding = false;
    state.velocity.x = 0;
    assert(run(1, 1).length === 0, 'standing still');

    state.velocity.x = PLAYER.walkSpeed;
    state.grounded = false;
    state.velocity.y = PLAYER.jumpSpeed;
    const jump = run(0.7, 1, (t) => (state.velocity.y = PLAYER.jumpSpeed - 18 * t));
    assert(jump.length === 1 && jump[0].id.startsWith('jump-'), `in the air: ${JSON.stringify(jump)}`);
    state.grounded = true;
    state.velocity.y = 0;
    const land = run(0.1, 1);
    assert(land.length === 1 && land[0].id.startsWith('land-'), `landing: ${JSON.stringify(land)}`);
    state.grounded = false;
    run(0.7, 1, (t) => (state.velocity.y = -18 * t));
    state.grounded = true;
    state.placements += 1;
    assert(run(0.1, 0).length === 0, 'put down by the game');
    state.grounded = false;
    state.velocity.y = -1;
    run(0.05, 0);
    state.grounded = true;
    assert(run(0.1, 0).length === 0, 'off a kerb');
  });

  await test('every prop that can be hit has a material with a sound', () => {
    for (const [type, { kind }] of Object.entries(PROP_BEHAVIOUR)) {
      const canBeHit = ['loose', 'breaks', 'solid'].includes(kind);
      assert(canBeHit === type in PROP_MATERIAL, `${type} is ${kind}`);
      if (canBeHit) assert(SOUNDS[`hit-${PROP_MATERIAL[type]}`]?.gap > 0, `${type}: no sound for ${PROP_MATERIAL[type]}, or no pause`);
    }
    for (const type in PROP_THUMP) assert(type in PROP_BEHAVIOUR, `${type} is not a prop`);
  });

  const listener = (type, pose = {}, plan = createCityPlan(1)) => {
    const heard = [];
    const parts = { vehicle: { type }, transform: { current: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, ...pose } } };
    const impacts = createImpacts({ plan, entities: { get: (_, part) => parts[part] } }, (id, strength) => heard.push({ id, strength }));
    const hit = (speed, otherId = 2) => impacts.collided({ vehicleId: 1, otherId, impulse: speed * HANDLING[type].mass, position: { x: 0, y: 0, z: 0 } });
    return { heard, impacts, hit };
  };

  await test('a collision is one hit however long it lasts, and harder ones are stronger', () => {
    const { heard, impacts, hit } = listener('saloon');
    for (let i = 0; i < 120; i++) { // scraping along a wall for two seconds
      hit(1.5);
      impacts.update(1 / 60);
    }
    assert(heard.length === 1 && heard[0].id === 'hit-car-bump', JSON.stringify(heard));
    hit(16); // and then into its corner
    assert(heard.length === 2 && heard[1].id === 'hit-car-crash');
    impacts.update(1);
    hit(1.5);
    assert(heard.length === 3, 'touching again later');
    impacts.update(1);
    hit(HITS.car.from * 0.9);
    assert(heard.length === 3, 'leaning on something');
    for (const range of [HITS.car, HITS.prop]) {
      let before = 0;
      for (let speed = range.from; speed < 40; speed += 1) {
        const strength = strengthOf(speed, range);
        assert(strength >= before && strength > 0 && strength <= 1, `${speed} m/s: ${strength}`);
        before = strength;
      }
      assert(before === 1 && strengthOf(NaN, range) === 0);
    }
  });

  await test('a car that runs into a tree sounds like a tree, and into a wall only like a car', () => {
    const plan = createCityPlan(1);
    let tree = null;
    for (const chunk of plan.chunks.values()) tree ??= chunk.props.find((p) => p.type === 'tree');
    const { length } = BODIES.saloon;
    const before = (gap) => ({ position: { x: tree.x, y: 0.5, z: tree.z + length / 2 + 0.2 * tree.scale + gap } }); // facing -z
    const { heard, hit } = listener('saloon', before(0.05), plan);
    hit(10, null);
    assert(heard.map(({ id }) => id).join() === 'hit-car-crash,hit-trunk', JSON.stringify(heard));
    const away = listener('saloon', before(1.5), plan);
    away.hit(10, null);
    assert(away.heard.length === 1, JSON.stringify(away.heard));
    assert(solidPropAt(plan, { position: { x: 9999, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, BODIES.saloon) === null, 'outside the map');
  });

  await test('a prop is heard by its material and speed, a heavy one also on the car', () => {
    const { heard, impacts } = listener('coupe');
    const knock = (type, strength, vehicleId = 1) => {
      heard.length = 0;
      impacts.propHit({ type, vehicleId, strength, position: { x: 0, y: 0, z: 0 } });
      return heard;
    };
    assert(knock('bin', 3)[0].strength < knock('bin', 20)[0].strength);
    assert(knock('bin', 20).length === 1 && heard[0].id === 'hit-tin');
    assert(knock('lamp', 20).length === 2 && heard[0].id === 'hit-pole' && heard[1].id === 'hit-car-bump');
    assert(knock('barrel', 2, null).length === 1, 'a person or another prop has no bodywork');
    heard.length = 0;
    impacts.propLanded({ type: 'lamp', strength: 5, position: { x: 0, y: 0, z: 0 } });
    impacts.propLanded({ type: 'lamp', strength: 0.5, position: { x: 0, y: 0, z: 0 } });
    assert(heard.length === 1 && heard[0].id === 'hit-pole' && heard[0].strength < knock('lamp', 16)[0].strength, 'it lands, softer than it was hit');
  });

  /** The game around the audio system, as far as it looks. */
  const game = () => ({ plan: cityPlan, entities: { get: () => ({ value: 1 }) }, events: createEventBus(), settings: { values: { volume: 0.5, effects: 1, ambience: 1, muted: false } }, loop: { paused: true }, camera: { matrixWorld: { elements: new Array(16).fill(0) } },
    player: { state: { vehicleId: 1, grounded: true, placements: 0, velocity: { x: 0, y: 0, z: 0 } }, transform: { render: { position: { x: 0, y: 0, z: 0 } } }, character: { phase: 0 }, climbing: { opened: 0, shut: 0 }, seated: false, boarding: false }, cameraRig: { view: 'third' } });
  const resume = (ctx) => {
    ctx.loop.paused = false;
    ctx.events.emit('game_resumed');
  };

  await test('it is duller inside: only in first person, in a car, with the door shut', async () => {
    const running = class extends OfflineAudioContext {
      constructor() { super(2, RATE, RATE); }
      get state() { return 'running'; }
      close() { return Promise.resolve(); }
    };
    const ctx = game();
    const audio = createAudioSystem(ctx, running);
    resume(ctx);
    for (const [view, vehicleId, boarding, expected] of [['third', 1, false, false], ['first', 1, false, true], ['first', 1, true, false], ['first', null, false, false], ['third', null, false, false]]) {
      ctx.cameraRig.view = view;
      ctx.player.state.vehicleId = vehicleId;
      ctx.player.boarding = boarding;
      audio.update(1 / 60);
      assert(audio.mixer.inside === expected, `${view}, car ${vehicleId}, climbing ${boarding}`);
    }
    audio.dispose();
  });

  await test('someone out of breath is heard, faster and louder the less is left, until enough is back', () => {
    const stamina = { value: 1 };
    const heard = [];
    let time = 0;
    const breath = createBreath({ player: { id: 1 }, entities: { get: () => stamina } }, (id, strength) => heard.push({ id, strength, time }));
    const run = (seconds, value) => {
      stamina.value = value;
      heard.length = 0;
      for (const end = time + seconds; time < end; time += 1 / 60) breath.update(1 / 60);
      return [...heard];
    };
    assert(run(10, 1).length === 0 && run(10, BREATH.from + 0.01).length === 0, 'with enough left');
    const tired = run(10, BREATH.from - 0.02);
    const spent = run(10, 0);
    for (const list of [tired, spent]) {
      list.forEach(({ id }, i) => assert(i === 0 || id !== list[i - 1].id, 'in and out must take turns'));
    }
    assert(tired[0].id === 'breath-in' && spent.length > tired.length * 1.2 && spent[3].strength > tired[3].strength, `${tired.length} and ${spent.length} in 10 s`);
    assert(spent.length >= 18 && spent.length <= 24, `${spent.length} half breaths in 10 s`);
    assert(run(5, BREATH.until - 0.05).length > 3, 'it takes a while to recover');
    assert(run(5, BREATH.until + 0.01).length === 0 && run(5, BREATH.from + 0.05).length === 0, 'recovered');
  });

  /** An audio context that says it is running and records nothing. */
  const Running = class extends OfflineAudioContext {
    constructor() { super(2, RATE, RATE); }
    get state() { return 'running'; }
    close() { return Promise.resolve(); }
  };

  await test('clicks are heard in the menu, and a race counts down, starts, passes and finishes', () => {
    const ctx = game();
    ctx.race = { phase: 'idle', countdown: 0 };
    const audio = createAudioSystem(ctx, Running);
    const button = document.createElement('button');
    const slider = Object.assign(document.createElement('input'), { type: 'range' });
    const plain = document.createElement('p');
    document.body.append(button, slider, plain);
    const heard = [];
    const listen = () => {
      const { play } = audio.mixer;
      audio.mixer.play = (id, ...rest) => {
        heard.push(id);
        return play(id, ...rest);
      };
    };
    try {
      button.click(); // the first click of all, before Play
      assert(audio.mixer && !audio.mixer.open, 'the menu must not start the city');
      listen();
      button.click();
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      plain.click();
      assert(heard.join() === 'ui-click,ui-click', heard.join());
      heard.length = 0;
      resume(ctx);
      ctx.race.phase = 'countdown';
      for (let left = 3; left > 0; left -= 1 / 60) {
        ctx.race.countdown = left;
        audio.update(1 / 60);
      }
      ctx.race.phase = 'running';
      ctx.events.emit('race_started');
      audio.update(1 / 60);
      ctx.events.emit('race_checkpoint_passed');
      ctx.events.emit('race_finished');
      const race = heard.filter((id) => id.startsWith('race-')).join();
      assert(race === 'race-count,race-count,race-count,race-go,race-checkpoint,race-finish', race);
      heard.length = 0;
      audio.dispose();
      button.click();
      ctx.events.emit('race_started');
      assert(heard.length === 0, 'still listening after the end');
    } finally {
      for (const e of [button, slider, plain]) e.remove();
    }
  });

  await test('a click passes a closed gate and is not dulled in a car, but follows volume, effects and mute', async () => {
    const buffers = { a: [tone(1, 0.3, 6000)] };
    const click = (levels, open, inside) => record(1, { a: { level: 1, bus: 'interface', exact: true } }, buffers, {
      0(mixer) {
        mixer.setVolumes({ ...FULL, ...levels });
        mixer.setOpen(open);
        mixer.setInside(inside);
        mixer.play('a', 1);
      },
    });
    const at = async (...how) => peak(await click(...how), 0.5, 0.9);
    const plain = await at({}, true, false);
    assert(plain > 0.15 && Math.abs(await at({}, false, true) - plain) < 0.001, 'paused, in a car');
    assert(await at({ muted: true }, false, false) === 0 && await at({ effects: 0 }, false, false) === 0 && await at({ master: 0 }, false, false) === 0, 'must be silent');
    assert(await at({ ambience: 0 }, false, false) === plain, 'ambience has nothing to do with it');
  });

  await test('the game runs on when sound is missing or blocked', async () => {
    const blocked = class {
      constructor() { throw new Error('blocked'); }
    };
    const refused = class extends OfflineAudioContext {
      constructor() { super(2, RATE, RATE); }
      resume() { return Promise.reject(new Error('not allowed')); }
      close() { return Promise.resolve(); }
    };
    for (const Context of [undefined, null, blocked, refused]) {
      const ctx = game();
      const audio = createAudioSystem(ctx, Context ?? null);
      audio.update(1);
      resume(ctx);
      audio.start();
      audio.update(1);
      document.body.click();
      ctx.events.emit('race_started');
      assert(audio.play('anything', 1) === false);
      ctx.loop.paused = true;
      ctx.events.emit('game_paused');
      audio.dispose();
    }
    await new Promise((resolve) => setTimeout(resolve)); // an unhandled refusal would show up as an error
  });

  await test('sound starts with play, and stops for a pause, the map and a hidden tab', async () => {
    const running = class extends OfflineAudioContext {
      constructor() { super(2, RATE, RATE); }
      get state() { return 'running'; }
      close() { return Promise.resolve(); }
    };
    const ctx = game();
    const audio = createAudioSystem(ctx, running);
    assert(audio.mixer === null, 'nothing is started before the click');
    resume(ctx);
    assert(audio.mixer.open);
    ctx.loop.paused = true;
    ctx.events.emit('game_paused'); // the map sends it too
    assert(!audio.mixer.open);
    resume(ctx);
    try {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      assert(!audio.mixer.open, 'hidden tab');
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      assert(audio.mixer.open === !document.hidden);
    } finally {
      delete document.hidden;
      audio.dispose();
    }
  });
}
