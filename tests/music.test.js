import { createMixer } from '../src/audio/mixer.js';
import { createMusic, createMusicMaker, musicFor } from '../src/audio/music.js';
import { PIECES, VERSIONS } from '../src/audio/music-pieces.js';
import { makePiece } from '../src/audio/music-synth.js';
import { makeSounds, SOUNDS } from '../src/audio/sounds.js';
import { MUSIC } from '../src/audio/spec.js';
import { createSettings } from '../src/save/settings.js';
import { loudness } from './loudness.js';
import { assert } from './run.js';

const RATE = 48000;
const FULL = { master: 1, effects: 1, ambience: 1, music: 1, muted: false };
const steady = (seconds) => {
  const buffer = new AudioBuffer({ length: seconds * 32000, sampleRate: 32000 });
  buffer.getChannelData(0).forEach((_, i, d) => (d[i] = 0.5 * Math.sin((i * 2 * Math.PI * 330) / 32000)));
  return buffer;
};
const record = (seconds, buffers, at) => {
  const context = new OfflineAudioContext(1, seconds * RATE, RATE);
  const mixer = createMixer(context, SOUNDS, buffers, () => 0.5);
  for (const [time, act] of Object.entries(at)) {
    if (Number(time) === 0) act(mixer);
    else context.suspend(Number(time)).then(() => {
      act(mixer);
      context.resume();
    });
  }
  return context.startRendering();
};
const peak = (buffer, from, to) => buffer.getChannelData(0).subarray(from * RATE, to * RATE).reduce((most, v) => Math.max(most, Math.abs(v)), 0);

export default async function musicTests(test) {
  const made = {};
  await test('each piece of music is made in two ways that differ, without clicks, and phones hold half the samples', () => {
    for (const id in PIECES) {
      made[id] = [];
      for (let v = 0; v < VERSIONS; v++) {
        const { data, rate } = makePiece(PIECES[id], id, v);
        made[id].push({ data, rate });
        let most = 0;
        let jump = 0;
        for (let i = 1; i < data.length; i++) {
          most = Math.max(most, Math.abs(data[i]));
          jump = Math.max(jump, Math.abs(data[i] - data[i - 1]));
        }
        assert(most > 0.4 && most <= 0.8, `${id} ${v}: peak ${most}`);
        assert(jump < 0.35 && Math.abs(data[0]) < 0.1 && Math.abs(data[data.length - 1]) < 1e-6, `${id} ${v}: clicks, ${jump}`);
        const phone = makePiece(PIECES[id], id, v, MUSIC.by.phone);
        assert(phone.data.length * 2 <= data.length + 2 && phone.rate === rate / 2 && phone.data.byteLength < 2.5e6, `${id}: ${phone.data.byteLength}`);
        assert(data.byteLength < 5e6, `${id}: ${data.byteLength}`);
      }
      const [a, b] = made[id].map((m) => m.data);
      let same = 0;
      let one = 0;
      let two = 0;
      for (let i = 0; i < a.length; i += 7) {
        same += a[i] * b[i];
        one += a[i] ** 2;
        two += b[i] ** 2;
      }
      assert(Math.abs(same) / Math.sqrt(one * two) < 0.5, `${id}: both versions sound alike, ${same / Math.sqrt(one * two)}`);
    }
  });

  await test('a worker makes the same music, and without one there is none', async () => {
    const buffer = await createMusicMaker(null, 1)('grey-water', 1);
    const { data } = made['grey-water'][1];
    assert(buffer.length === data.length && buffer.getChannelData(0).subarray(40000, 41000).every((v, i) => v === data[40000 + i]));
    assert(await createMusicMaker(null, 1, () => { throw new Error('no workers'); })('grey-water', 0) === null);
    assert(await createMusicMaker(null, 1, () => ({ terminate() {}, postMessage() { this.onerror({}); } }))('grey-water', 0) === null);
  });

  /** A player that is over after `long` seconds of `pass`. */
  const stage = (long = 30) => {
    const heard = [];
    const orders = [];
    const track = {
      play(buffer) {
        const player = {
          id: buffer, held: false, ended: false, left: long, stopped: null, go() { player.held = false; }, hold(s) { player.held = true; player.faded = s; }, level(v) { player.loud = v; },
          stop(s) { player.stopped = s; player.ended = true; },
        };
        heard.push(player);
        return player;
      },
    };
    const music = createMusic(track, async (id, version) => {
      orders.push(`${id} ${version}`);
      return `${id} ${version}`;
    }, () => 0.5);
    const now = { id: null, held: false, rain: 0 };
    const pass = async (seconds) => {
      for (let t = 0; t < seconds; t += 0.25) {
        const last = heard[heard.length - 1];
        if (last && !last.held && !last.ended && (last.left -= 0.25) <= 0) last.ended = true;
        music.update(0.25, now);
        await null;
        await null;
      }
    };
    return { heard, orders, music, now, pass };
  };

  await test('in the city a piece plays through, then it is quiet for minutes, and the next is the other version', async () => {
    const { heard, orders, music, now, pass } = stage();
    now.id = 'grey-water';
    await pass(MUSIC.first['grey-water'] - 8);
    assert(orders.length === 0, 'made long before it is needed');
    await pass(9);
    assert(heard.length === 1 && music.playing === 'grey-water');
    await pass(31);
    assert(music.playing === null && music.wait > 200 && music.wait <= 210, `quiet for ${music.wait}`);
    await pass(212);
    assert(heard.map((p) => p.id).join() === 'grey-water 0,grey-water 1');
    assert(MUSIC.quiet['grey-water'][0] >= 120 && MUSIC.quiet['grey-water'][1] <= 300);
  });

  await test('a pause holds the music where it is, a race ends it slowly, and the menu has its own piece', async () => {
    const { heard, music, now, pass } = stage();
    now.id = 'last-ferry';
    await pass(3);
    assert(music.playing === 'last-ferry');
    now.id = 'grey-water';
    await pass(1);
    assert(heard[0].stopped === MUSIC.fade.out && MUSIC.fade.out >= 2 && MUSIC.fade.out <= 4, 'the menu fades out');
    await pass(30);
    const piece = heard[1];
    now.held = true;
    await pass(0.25);
    const { left } = piece;
    await pass(100);
    assert(music.playing === null && piece.held && piece.left === left && piece.faded === MUSIC.fade.pause);
    now.held = false;
    now.rain = 1;
    await pass(1);
    assert(music.playing === 'grey-water' && heard.length === 2 && piece.loud === 1 - MUSIC.rain, 'goes on, softer in the rain');
    now.id = null;
    await pass(5);
    assert(piece.stopped === MUSIC.fade.out && music.playing === null);
    now.id = 'grey-water';
    await pass(100);
    assert(heard.length === 2, 'after a race it is quiet first');
    await pass(120);
    assert(heard.length === 3);
  });

  await test('music belongs to the evening, on foot and at calm driving, and to nothing that counts', () => {
    const car = { speed: 0 };
    const ctx = { loop: { paused: false }, clock: { minutes: 21 * 60 }, weather: { now: { rain: 0 } }, player: { state: { vehicleId: null } }, entities: { get: () => car }, race: { phase: 'idle', active: false }, runs: { active: false }, vitals: { down: false }, photo: { open: false } };
    const out = { id: null };
    const look = (at = { started: true, hidden: false }, dt = 0.25) => musicFor(out, ctx, at, dt).id;
    assert(look({ started: false, hidden: false }) === 'last-ferry' && !out.held);
    assert(look() === 'grey-water');
    for (const [hour, expected] of [[12, null], [19, null], [20, 'grey-water'], [2, 'grey-water'], [5.9, 'grey-water'], [6.1, null]]) {
      ctx.clock.minutes = hour * 60;
      assert(look() === expected, `at ${hour}`);
    }
    ctx.clock.minutes = 22 * 60;
    ctx.player.state.vehicleId = 1;
    car.speed = 15;
    assert(look() === 'grey-water', 'calm driving');
    car.speed = -30;
    assert(look() === 'grey-water', 'fast for a moment');
    for (let t = 0; t < 7; t += 0.25) look();
    assert(out.id === null, 'fast for long');
    car.speed = 20;
    assert(look() === null, 'must slow down first');
    car.speed = 5;
    assert(look() === 'grey-water');
    for (const [part, change] of [['race', { phase: 'countdown' }], ['race', { active: true }], ['runs', { active: true }], ['vitals', { down: true }]]) {
      const before = ctx[part];
      ctx[part] = { ...before, ...change };
      assert(look() === null, part);
      ctx[part] = before;
      look();
    }
    ctx.loop.paused = true;
    assert(look() && out.held && !out.slowly);
    ctx.photo.open = true;
    assert(look() && out.held && out.slowly);
    ctx.loop.paused = false;
    look({ started: true, hidden: true });
    assert(out.held, 'hidden tab');
  });

  await test('music passes the closed gate of the menu, fades both ways, has its own slider, and follows mute', async () => {
    const buffer = steady(8);
    let player;
    const play = (levels) => record(8, {}, {
      0(mixer) {
        mixer.setVolumes({ ...FULL, ...levels });
        player = mixer.playMusic(buffer, 2.5);
      },
      3: () => player.hold(1),
      5: () => player.go(0.5),
      6: () => player.stop(1),
    });
    const plain = await play({});
    const full = peak(plain, 2.6, 3);
    assert(full > 0.08 && full < 0.2, `level ${full}`);
    assert(peak(plain, 0, 0.1) < full * 0.4 && peak(plain, 4.1, 5) < 1e-4 && peak(plain, 5.6, 6) > full * 0.9 && peak(plain, 7.1, 8) < 1e-4, 'fades');
    for (const levels of [{ music: 0 }, { muted: true }, { master: 0 }]) assert(peak(await play(levels), 0.2, 8) < 1e-5, JSON.stringify(levels));
    assert(Math.abs(peak(await play({ effects: 0, ambience: 0 }), 2.6, 3) - full) < 1e-4);
  });

  await test('at first music is softer than a walking step, and can be heard', async () => {
    const steps = {};
    for (const _ of makeSounds(steps));
    const { values } = createSettings({ get: () => null, set() {} });
    const levels = { master: 1, effects: values.effects, ambience: values.ambience, music: values.music, muted: false };
    const step = await record(1, steps, { 0(mixer) { mixer.setVolumes(levels); mixer.setOpen(true); }, 0.3(mixer) { mixer.play('step-asphalt', 0.4); } });
    const loud = loudness(step.getChannelData(0).subarray(0.3 * RATE), RATE);
    const heardAt = [];
    for (const id in PIECES) for (const { data, rate } of made[id]) {
      const buffer = new AudioBuffer({ length: rate * 12, sampleRate: rate });
      buffer.copyToChannel(data.subarray(rate * 8, rate * 20), 0);
      const heard = await record(12, {}, { 0(mixer) { mixer.setVolumes(levels); mixer.playMusic(buffer, 0.1); } });
      const own = loudness(heard.getChannelData(0).subarray(0.3 * RATE), RATE);
      heardAt.push(own - loud);
      assert(own < loud + 1 && own > loud - 14, `${id}: ${own.toFixed(1)} dB, a step ${loud.toFixed(1)} dB`);
    }
    console.info(`Music against a walking step: ${heardAt.map((v) => v.toFixed(1)).join(', ')} dB`);
  });
}
