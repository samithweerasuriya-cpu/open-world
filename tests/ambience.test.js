import { buzzingSigns, createAround } from '../src/audio/around.js';
import { createBeds, createSway, noPlace } from '../src/audio/beds.js';
import { makeLoops } from '../src/audio/loops.js';
import { createMixer } from '../src/audio/mixer.js';
import { createPlaces } from '../src/audio/places.js';
import { makeSounds, SOUNDS } from '../src/audio/sounds.js';
import { AROUND, AUDIO, BEDS, FEET } from '../src/audio/spec.js';
import { WEATHER } from '../src/config.js';
import { createRng } from '../src/core/rng.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { LAPTOP, loudness } from './loudness.js';
import { assert } from './run.js';

const RATE = 48000;
const FULL = { master: 1, effects: 1, ambience: 1, muted: false };
const TICK = AUDIO.update;

const peak = (data, from, to) => {
  let most = 0;
  for (const v of data.subarray(from * RATE, to * RATE)) most = Math.max(most, Math.abs(v));
  return most;
};

export default async function (test) {
  const made = {};
  for (const _ of makeLoops(made));
  const plan = createCityPlan(1);
  const places = createPlaces(plan);

  /** Beds alone, one ear; `around(time)` gives the shares of the place. */
  const listen = async (seconds, around, { volumes = FULL, look = () => {} } = {}) => {
    const context = new OfflineAudioContext(1, seconds * RATE, RATE);
    const mixer = createMixer(context, {}, made, () => 0.5);
    mixer.setVolumes(volumes);
    mixer.setOpen(true);
    const beds = createBeds(mixer, createRng('beds').next);
    for (let time = TICK; time < seconds - 0.01; time += TICK) {
      context.suspend(time).then(() => {
        beds.update(TICK, around(time));
        look(time, mixer, beds);
        context.resume();
      });
    }
    return (await context.startRendering()).getChannelData(0);
  };

  await test('every place has its own ambience, and none of them ends at a line', () => {
    const { cityRect } = plan.network;
    const at = (x, z) => places.at(x, z, noPlace());
    const downtown = at(-110, 20);
    assert(downtown.city === 1 && downtown.waves === 0 && downtown.wasteland === 0, JSON.stringify(downtown));
    const boardwalk = at(cityRect.x0 - 6, 20);
    assert(boardwalk.boardwalk > 0.7 && boardwalk.waves > 0.3 && boardwalk.city < 0.5 && boardwalk.wasteland === 0, JSON.stringify(boardwalk));
    const pier = at(places.water - 30, 20);
    assert(pier.waves === 1 && pier.boardwalk === 1 && pier.city === 0, JSON.stringify(pier));
    const works = at((places.strip.x0 + places.strip.x1) / 2, 20);
    assert(works.industry > 0.9 && works.wasteland > 0.9 && works.waves === 0 && works.city < 0.1, JSON.stringify(works));
    const far = at(0, cityRect.z0 - 110);
    assert(far.wasteland > 0.9 && far.industry < 0.1, JSON.stringify(far));

    const { terrain } = plan;
    assert(terrain.waterDepth(places.water, terrain.height(places.water, 90), 90) > 0 && terrain.waterDepth(places.water + 2, terrain.height(places.water + 2, 90), 90) === 0, 'the sea begins elsewhere');

    for (const line of [(t) => [t, 20], (t) => [t, -300], (t) => [40, t], (t) => [t, t]]) {
      let before = at(...line(-500));
      for (let t = -499; t <= 500; t++) {
        const now = at(...line(t));
        for (const place in now) {
          assert(now[place] >= 0 && now[place] <= 1, `${place} is ${now[place]}`);
          assert(Math.abs(now[place] - before[place]) < 0.06, `${place} jumps at ${line(t)}`);
        }
        before = now;
      }
    }
  });

  await test('no loop of the ambience holds a pattern, and two of a bed do not soon meet again', () => {
    for (const [place, parts] of Object.entries(BEDS)) {
      for (const { loop } of parts) {
        const [buffer] = made[loop];
        const data = buffer.getChannelData(0);
        const width = Math.round(buffer.sampleRate / 10);
        const levels = [];
        for (let i = 0; i + width <= data.length; i += width) {
          let sum = 0;
          for (let k = i; k < i + width; k++) sum += data[k] ** 2;
          levels.push(10 * Math.log10(sum / width));
        }
        const mean = levels.reduce((sum, v) => sum + v, 0) / levels.length;
        const spread = Math.sqrt(levels.reduce((sum, v) => sum + (v - mean) ** 2, 0) / levels.length);
        assert(spread < 1, `${loop} swells by ${spread.toFixed(2)} dB, which comes back every ${buffer.duration.toFixed(1)} s`);
      }
      const [a, b] = parts.map(({ loop, speed = 1 }) => made[loop][0].duration / speed);
      for (let time = a; time < 45; time += a) {
        const off = Math.abs(time - Math.round(time / b) * b);
        assert(off > 0.05, `${place} begins again after ${time.toFixed(1)} s`);
      }
    }
  });

  await test('the swells are slow, smooth and never the same twice', () => {
    for (const { loop, sway: pace } of Object.values(BEDS).flat()) {
      const sway = createSway(createRng('sway', loop).next, pace);
      const tops = [];
      let before = sway.value;
      let rising = 0;
      for (let time = 0; time < 600; time += TICK) {
        sway.update(TICK);
        const step = sway.value - before;
        assert(sway.value >= 0 && sway.value <= 1 && Math.abs(step) < 0.15, `${loop}: from ${before} to ${sway.value}`);
        if (step < 0 && rising > 0) tops.push(time);
        if (step !== 0) rising = step;
        before = sway.value;
      }
      const gaps = tops.slice(1).map((time, i) => time - tops[i]);
      assert(gaps.length > 20 && Math.max(...gaps) > 1.5 * Math.min(...gaps), `${loop}: a swell every ${gaps.slice(0, 5).map((g) => g.toFixed(1))} s`);
      assert(new Set(gaps.map((g) => g.toFixed(1))).size > gaps.length / 4, `${loop}: too regular`);
    }
  });

  await test('a new place blends in over a few seconds, and what is far away stops', async () => {
    const here = { ...noPlace(), city: 1 };
    const there = { ...noPlace(), waves: 1 };
    const seen = {};
    const data = await listen(18, (time) => (time < 4 ? here : there), {
      look(time, mixer, { shares }) {
        const second = Math.round(time * 2) / 2;
        seen[second] ??= { ...shares, looping: mixer.looping };
      },
    });
    assert(seen[5].waves > 0.2 && seen[5].waves < 0.6 && seen[5].city > 0.4, `after one second: ${JSON.stringify(seen[5])}`);
    assert(seen[10].waves > 0.95 && seen[10].city < 0.05, `after six: ${JSON.stringify(seen[10])}`);
    assert(seen[5].looping === 2 && seen[17].looping === 1, `${seen[17].looping} beds still run`);
    for (let time = 2; time < 17; time++) assert(peak(data, time, time + 1) > 0.0005, `silent at ${time} s`);
  });

  await test('the ambience slider moves the beds, down to silence', async () => {
    const all = { city: 1, waves: 1, boardwalk: 1, wasteland: 1, industry: 1, rain: 1 };
    const at = async (volumes) => peak(await listen(5, () => all, { volumes: { ...FULL, ...volumes } }), 3, 5);
    const [full, half, none, effects] = [await at({}), await at({ ambience: 0.5 }), await at({ ambience: 0 }), await at({ effects: 0 })];
    assert(Math.abs(half / full - 0.25) < 0.03, `half way leaves ${(half / full).toFixed(2)}`);
    assert(none === 0 && effects === full, `at 0: ${none}; without effects ${effects}, with them ${full}`);
  });

  /** What is heard in so many seconds of standing at a point: [id, time, x, y, z]. */
  const stand = (seconds, x, z, key = 'around') => {
    const heard = [];
    let time = 0;
    const around = createAround(plan, places, (id, strength, at) => {
      assert(SOUNDS[id].bus === 'ambience' && strength > 0 && strength <= 1, id);
      const { near, far, level } = SOUNDS[id];
      const away = Math.hypot(at.x - x, at.y - 2, at.z - z);
      const carried = level * 0.1 ** (1 - strength) * Math.min(1, near / away) * (1 - away / far); // as the mixer does
      if (carried < AUDIO.quietest) return false;
      heard.push([id, time, at.x, at.y, at.z]);
      return true;
    }, createRng(key, x, z).next);
    const shares = places.at(x, z, noPlace());
    for (; time < seconds; time += TICK) around.update(TICK, x, 2, z, shares);
    return heard;
  };
  const { cityRect } = plan.network;
  const HOUR = 3600;

  await test('gulls stay by the sea, the yard in the wasteland, signs and vents where they stand', () => {
    const only = (heard, ...ids) => heard.filter(([id]) => ids.some((name) => id.startsWith(name)));
    const boardwalk = stand(HOUR, cityRect.x0 - 6, 20);
    const gulls = only(boardwalk, 'gull');
    assert(gulls.length > 60 && gulls.every(([, , x, y]) => x <= cityRect.x0 && y > 5), `${gulls.length} gulls`);
    assert(only(boardwalk, 'far-clank').length === 0, 'a yard on the boardwalk');

    const { strip } = places;
    const yard = only(stand(HOUR, (strip.x0 + strip.x1) / 2, 0), 'far-clank', 'gull');
    assert(yard.length > 60 && yard.every(([id, , x, , z]) => id === 'far-clank' && x >= strip.x0 && x <= strip.x1 && z >= strip.z0 && z <= strip.z1), `${yard.length} in the yard`);

    const vent = plan.vents[0];
    const steam = only(stand(600, vent.x + 3, vent.z), 'steam');
    assert(steam.length > 50 && steam.some(([, , x, , z]) => x === vent.x && z === vent.z), `${steam.length} from the vent`);
    assert(steam.every(([, , x, , z]) => plan.vents.some((v) => v.x === x && v.z === z)), 'steam without a vent');

    const signs = buzzingSigns(plan);
    assert(signs.length > 5 && JSON.stringify(signs) === JSON.stringify(buzzingSigns(createCityPlan(1))), `${signs.length} signs buzz`);
    const buzz = only(stand(600, signs[0].x + 2, signs[0].z), 'sign-buzz');
    assert(buzz.length > 25 && buzz.every(([, , x, , z]) => signs.some((s) => s.x === x && s.z === z)), `${buzz.length} times`);

    for (const [id, , x] of [...boardwalk, ...stand(HOUR, 0, 0)]) {
      if (id === 'ship-horn') assert(x < places.water - 100, `a ship at ${x}`);
      if (id === 'far-siren') assert(x > cityRect.x0, `a siren at sea, ${x}`);
    }
  });

  await test('single sounds are rare and uneven, and none greets the player', () => {
    for (const [name, x, z, most] of [['downtown', -110, 20, 30], ['boardwalk', cityRect.x0 - 6, 20, 250], ['wasteland', 345, 0, 170]]) {
      const heard = stand(HOUR, x, z).filter(([id]) => id !== 'steam' && id !== 'sign-buzz');
      assert(heard.length > 8 && heard.length < most, `${heard.length} an hour, ${name}`);
      const horns = heard.filter(([id]) => id === 'ship-horn' || id === 'far-siren');
      assert(horns.length >= 5 && horns.length < 40, `${horns.length} horns and sirens an hour, ${name}`);
      assert(horns[0][1] > 60, `the first after ${horns[0][1].toFixed()} s`);
    }
    const times = stand(HOUR, 345, 0).filter(([id]) => id === 'far-clank').map(([, time]) => time);
    const gaps = times.slice(1).map((time, i) => time - times[i]);
    assert(Math.min(...gaps) >= AROUND.clank.every[0] - 0.1 && Math.max(...gaps) > 2 * Math.min(...gaps), 'the yard keeps time');
  });

  await test('a far sound carries over the city, and a near one only a few steps', () => {
    const mixer = createMixer(new OfflineAudioContext(1, RATE, RATE), SOUNDS, { 'ship-horn': [made.wind[0]], steam: [made.wind[0]], 'hit-tin': [made.wind[0]] }, () => 0.5);
    mixer.setOpen(true);
    const at = (x) => ({ x, y: 0, z: 0 });
    assert(mixer.play('ship-horn', 1, at(500)) && !mixer.play('ship-horn', 1, at(1200)), 'the horn');
    assert(mixer.play('steam', 1, at(4)) && !mixer.play('steam', 1, at(30)), 'steam');
    assert(mixer.play('hit-tin', 1, at(60)) && !mixer.play('hit-tin', 1, at(AUDIO.far + 1)), 'everything else as before');
  });

  /** As [everything, what a laptop's speakers play], in dB. */
  const heardIn = (data, pan = 0) => [loudness(data, RATE) + pan, loudness(data, RATE, LAPTOP) + pan];
  /** The loudest variant of a single sound at full strength, from so many metres straight ahead, or right here. */
  const single = async (id, strength = 1, away = 0) => {
    const loudest = [-Infinity, -Infinity];
    for (let variant = 0; variant < SOUNDS[id].variants; variant++) {
      const context = new OfflineAudioContext(2, Math.ceil((made[id][variant].duration + 0.4) * RATE), RATE);
      const mixer = createMixer(context, SOUNDS, made, () => 0.5);
      mixer.setVolumes(FULL);
      mixer.setOpen(true);
      context.suspend(0.3).then(() => {
        assert(mixer.play(id, strength, away ? { x: 0, y: 0, z: -away } : null, variant), id);
        context.resume();
      });
      const heard = heardIn((await context.startRendering()).getChannelData(0), 3); // the pan takes 3 dB from each side
      heard.forEach((v, i) => (loudest[i] = Math.max(loudest[i], v)));
    }
    return loudest;
  };
  for (const _ of makeSounds(made));
  const step = [Infinity, Infinity]; // the softest walking step
  for (const id of ['step-grass', 'step-sand', 'step-soil', 'step-asphalt', 'step-pavement', 'step-planks']) {
    (await single(id, FEET.walk)).forEach((v, i) => (step[i] = Math.min(step[i], v)));
  }
  const show = (heard) => heard.map((v) => v.toFixed(1)).join(' and ');
  const below = (heard, other, least, what) => {
    for (const i of [0, 1]) assert(other[i] - heard[i] >= least, `${what}${i ? ' on a laptop' : ''}: ${show(heard)} dB, a walking step ${show(step)}`);
  };

  await test('ambience stays well below a walking step at its loudest, in every place, and can still be heard', async () => {
    const spots = Object.fromEntries(Object.keys(BEDS).map((place) => [place, { ...noPlace(), [place]: 1, ...(place === 'wasteland' && { industry: 1 }) }]));
    for (const [name, x, z] of [['pier', places.water - 40, 20], ['the quay', cityRect.x0 - 3, 20], ['works', (places.strip.x0 + places.strip.x1) / 2, 0], ['ridge', 470, 300]]) spots[name] = places.at(x, z, noPlace());
    for (const [name, shares] of Object.entries(spots)) {
      const data = await listen(24, () => shares);
      const seconds = [];
      for (let time = 8; time < 23; time++) seconds.push(heardIn(data.subarray(time * RATE, (time + 1) * RATE)));
      const loudest = [0, 1].map((i) => Math.max(...seconds.map((heard) => heard[i])));
      below(loudest, step, 7.5, name);
      const usual = seconds.map(([all]) => all).sort((a, b) => a - b)[7];
      assert(usual > step[0] - 24, `${name} is lost: ${usual.toFixed(1)} dB, a walking step ${show(step)}`);
    }
  });

  await test('no single sound of the ambience startles: from as near as it comes, all are softer than a walking step', async () => {
    const nearest = { 'gull-0': 8, 'gull-1': 8, 'gull-2': 8, 'ship-horn': AROUND.horn.out - 60, 'far-siren': AROUND.siren.away[0], 'far-clank': AROUND.clank.away[0], 'sign-buzz': 1.5, steam: 1, 'tower-bell': 18 };
    for (const id of Object.keys(SOUNDS).filter((name) => SOUNDS[name].bus === 'ambience' && name !== 'thunder')) {
      assert(nearest[id] !== undefined, `${id}: how near does it come?`);
      const heard = await single(id, 1, nearest[id]);
      below(heard, step, 2, id);
      assert(heard[0] > step[0] - 14, `${id} is lost: ${show(heard)} dB`);
    }
  });

  await test('near thunder is clearly louder than a footstep and quieter than a hard crash, far thunder is soft', async () => {
    const { strength: [near, far] } = WEATHER.lightning.thunder;
    const loud = await single('thunder', near);
    const soft = await single('thunder', far);
    const run = await single('step-pavement', FEET.sprint);
    const crash = await single('hit-car-crash');
    assert(loud[0] - run[0] >= 5 && loud[1] - run[1] >= 3, `near ${show(loud)} dB, a sprinting step ${show(run)}`);
    assert(crash[0] - loud[0] >= 3 && crash[1] - loud[1] >= 3, `near ${show(loud)} dB, a crash ${show(crash)}`);
    below(soft, step, 0, 'far thunder');
    assert(soft[0] > step[0] - 10, `far thunder is lost: ${show(soft)} dB`);
  });

  await test('breath is softer than a sprinting step, a click softer than walking, and signals are heard over an engine but not like a hit', async () => {
    const sprint = await single('step-asphalt', FEET.sprint);
    for (const id of ['breath-in', 'breath-out']) below(await single(id), sprint, 4, `${id} and a sprinting step`);
    below(await single('ui-click'), step, 4, 'a click');
    const hit = await single('hit-car-crash');
    let before = -Infinity;
    for (const id of ['race-count', 'race-go', 'race-checkpoint', 'race-finish']) {
      const heard = await single(id);
      below(heard, hit, 8, `${id} and a crash`);
      assert(heard[0] > -37.5 && heard[0] > before, `${id}: ${show(heard)} dB, the signal before it ${before.toFixed(1)}`);
      [before] = heard;
    }
  });
}
