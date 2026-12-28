import { createMixer } from '../src/audio/mixer.js';
import { AUDIO, CABIN, LOOPING } from '../src/audio/spec.js';
import { assert } from './run.js';

const RATE = 48000;
const FULL = { master: 1, effects: 1, ambience: 1, muted: false };

/** Exactly 100 waves, so its end meets its start. */
const wave = (size, hz = 200) => {
  const buffer = new AudioBuffer({ length: RATE / 2, sampleRate: RATE });
  buffer.getChannelData(0).forEach((_, i, data) => (data[i] = size * Math.sin((i / RATE) * hz * Math.PI * 2)));
  return buffer;
};
const peak = (data, from, to) => {
  let most = 0;
  for (const v of data.subarray(from * RATE, to * RATE)) most = Math.max(most, Math.abs(v));
  return most;
};
/** The sharpest bend: a click bends far more than any slow wave. */
const bend = (data, from = 0, to = data.length / RATE) => {
  let most = 0;
  for (let i = Math.max(2, from * RATE); i < to * RATE; i++) most = Math.max(most, Math.abs(data[i] - 2 * data[i - 1] + data[i - 2]));
  return most;
};

/** Plays a group of loops into memory, with `frame(time, loops, mixer)` 60 times a second. */
const record = async (seconds, buffers, ids, frame) => {
  const context = new OfflineAudioContext(2, seconds * RATE, RATE);
  const mixer = createMixer(context, {}, buffers, () => 0.5);
  mixer.setVolumes(FULL);
  mixer.setOpen(true);
  const loops = mixer.createLoops(ids);
  for (let n = 1; n < seconds * 60; n++) {
    context.suspend(n / 60).then(() => {
      frame(n / 60, loops, mixer);
      loops.update();
      context.resume();
    });
  }
  return (await context.startRendering()).getChannelData(0);
};

export default async function (test) {
  await test('a loop goes on without end, outside the 32 voices, and stops when told', async () => {
    let seen = 0;
    const data = await record(3, { a: [wave(0.2)] }, ['a'], (t, loops, mixer) => {
      loops.set(0, 1, 1, 15000);
      if (t < 2) loops.start();
      else loops.stop();
      if (t > 0.5 && t < 2) {
        assert(mixer.looping === 1 && mixer.playing === 0, 'it must not take a voice');
        seen += 1;
      }
      if (t > 2.1 + LOOPING.fadeOut) assert(mixer.looping === 0, 'its source must end after the fade');
    });
    assert(seen > 0);
    for (let t = 0.6; t < 1.9; t += 0.1) assert(peak(data, t, t + 0.1) > 0.12, `silent at ${t.toFixed(1)} s`);
    assert(peak(data, 2.1 + LOOPING.fadeOut, 3) === 0, 'silent at the end');
  });

  await test('a loop never clicks: starting, stopping, starting again in the fade, and jumping between extremes', async () => {
    const steady = bend(await record(1.5, { a: [wave(0.2)] }, ['a'], (t, loops) => {
      loops.set(0, 1, 2, 15000);
      loops.start();
    }), 0.8, 1.4);
    const data = await record(4, { a: [wave(0.2)] }, ['a'], (t, loops) => {
      const up = Math.floor(t * 5) % 2 === 1; // a jump every fifth of a second
      loops.set(0, up ? 1 : 0.2, up ? 2 : 0.5, up ? 15000 : 1000);
      if (t < 1.5 || (t > 1.6 && t < 2.5) || t > 3.2) loops.start();
      else loops.stop();
    });
    assert(peak(data, 1, 1.4) > 0.05, 'nothing plays');
    assert(bend(data) < steady * 1.6, `bends ${bend(data).toFixed(5)}, a steady wave ${steady.toFixed(5)}`);
  });

  await test('loops are silent during a pause and come back as they were', async () => {
    const data = await record(3, { a: [wave(0.2)] }, ['a'], (t, loops, mixer) => {
      if (t < 1) {
        loops.set(0, 1, 1, 15000);
        loops.start();
      }
      mixer.setOpen(t < 1 || t > 2); // while paused the game sets nothing
    });
    assert(peak(data, 0.6, 0.95) > 0.12);
    assert(peak(data, 1.05 + AUDIO.fade, 2) === 0, 'heard during the pause');
    assert(peak(data, 2.1 + AUDIO.fade, 3) > 0.12, 'gone after the pause');
  });

  await test('inside a car the highs go and the lows stay, and the change is smooth', async () => {
    const switched = (hz, at) => record(2, { a: [wave(0.2, hz)] }, ['a'], (t, loops, mixer) => {
      loops.set(0, 1, 1, 15000);
      loops.start();
      mixer.setInside(at(t));
    });
    const [low, high] = [await switched(200, (t) => t > 1), await switched(6000, (t) => t > 1)];
    const after = 1.05 + CABIN.seconds;
    assert(peak(low, after, 2) > peak(low, 0.6, 1) * 0.85, 'the lows go too');
    assert(peak(high, after, 2) < peak(high, 0.6, 1) * 0.06, 'the highs stay');
    assert(peak(high, 0.6, 1) > 0.09, `outside, the highs are cut to ${peak(high, 0.6, 1).toFixed(3)}`);
    const half = peak(high, 1.02, 1.05);
    assert(half > peak(high, after, 2) * 2, 'it jumps');
    const often = bend(await switched(200, (t) => Math.floor(t * 8) % 2 === 1), 0.5);
    const never = bend(await switched(200, () => false), 0.5);
    assert(often < never * 1.3, `it clicks: ${often.toFixed(5)}, without a change ${never.toFixed(5)}`);
  });

  await test('loops of a group stay in step while their speed changes together', async () => {
    const half = new AudioBuffer({ length: RATE / 4, sampleRate: RATE });
    half.getChannelData(0).forEach((_, i, data) => (data[i] = -0.2 * Math.sin((i / RATE) * 400 * Math.PI * 2)));
    const data = await record(4, { a: [wave(0.2)], b: [half] }, ['a', 'b'], (t, loops) => {
      const speed = 1 + 0.8 * Math.sin(t * 3); // b is the same wave made twice as fast, upside down
      loops.set(0, 1, speed, 15000);
      loops.set(1, 1, speed / 2, 15000);
      loops.start();
    });
    assert(peak(data, 0.5, 4) < 0.02, `they drift apart: ${peak(data, 0.5, 4).toFixed(3)} is left`);
  });
}
