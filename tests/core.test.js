import * as THREE from 'three';
import { QUALITY, SINGLE_COST } from '../src/config.js';
import { readSingles, SINGLES, singleOfLevel, singlesFor, smoothsEdges, withSingles } from '../src/core/single-settings.js';
import { createEntityStore } from '../src/core/entities.js';
import { createEventBus } from '../src/core/events.js';
import { createFrameLimit } from '../src/core/frame-limit.js';
import { createLoop } from '../src/core/loop.js';
import { createPool } from '../src/core/pool.js';
import { createRng } from '../src/core/rng.js';
import { createViewCone } from '../src/core/view-cone.js';
import { pixelRatioFor } from '../src/core/pixel-ratio.js';
import { levelOf, needsReload, withParam } from '../src/core/reload.js';
import { createSave } from '../src/save/save.js';
import { QUALITY_CHOICES } from '../src/save/settings.js';
import { assert } from './run.js';

export default async function (test) {
  await test('rng repeats for the same keys and differs for others', () => {
    const draw = (...keys) => Array.from({ length: 20 }, createRng(...keys).next).join();
    assert(draw(1, 'a') === draw(1, 'a'));
    assert(draw(1, 'a') !== draw(2, 'a'));
    assert(draw(1, 'a') !== draw(1, 'b'));
  });

  await test('event bus delivers and unsubscribes', () => {
    const bus = createEventBus();
    let count = 0;
    const off = bus.on('x', (p) => (count += p.n));
    bus.emit('x', { n: 2 });
    off();
    bus.emit('x', { n: 2 });
    assert(count === 2);
  });

  await test('entity store indexes components and cleans up', () => {
    const store = createEntityStore();
    const id = store.create({ a: { v: 1 } });
    store.add(id, 'b', 5);
    assert(store.all('a').get(id).v === 1 && store.get(id, 'b') === 5);
    store.destroy(id);
    assert(store.all('a').size === 0 && store.all('b').size === 0 && store.size === 0);
  });

  await test('pool reuses released items', () => {
    const pool = createPool(() => ({}));
    const item = pool.acquire();
    pool.release(item);
    assert(pool.acquire() === item && pool.created === 1);
  });

  await test('loop runs fixed steps and reports alpha', () => {
    let steps = 0;
    let alpha = 0;
    const loop = createLoop({ fixed: () => steps++, render: (dt, a) => (alpha = a) });
    loop.paused = false;
    loop.advance(2.5 / 60);
    assert(steps === 2 && Math.abs(alpha - 0.5) < 1e-6, `${steps} ${alpha}`);
    loop.advance(10);
    assert(steps === 7, 'catch-up must be capped');
  });

  await test('frame limit draws evenly on every screen', () => {
    /** Frames per second drawn and the gaps between them, after the screen's rate is known. */
    const play = (limits, hz, { round = false, seconds = 4, from = 0 } = {}) => {
      const drawn = [];
      for (let i = 0; i < hz * seconds; i++) {
        const exact = from + (i * 1000) / hz;
        const now = round ? Math.round(exact) : exact;
        if (limits.due(now) && i > hz * seconds / 2) drawn.push(now);
      }
      const gaps = drawn.slice(1).map((now, i) => now - drawn[i]);
      return { fps: 1000 / (gaps.reduce((a, b) => a + b) / gaps.length), uneven: Math.max(...gaps) - Math.min(...gaps) };
    };
    const expected = [
      [60, 30, 30], [60, 60, 60], [59.94, 30, 29.97], [59.94, 60, 59.94], [75, 30, 37.5], [75, 60, 75], [90, 60, 90],
      [120, 30, 30], [120, 60, 60], [144, 30, 28.8], [144, 60, 72], [165, 60, 55], [240, 60, 60], [144, 'screen', 144],
    ];
    for (const [hz, limit, fps] of expected) {
      for (const round of [false, true]) {
        const got = play(createFrameLimit(limit), hz, { round });
        assert(Math.abs(got.fps - fps) < fps * 0.02 && got.uneven < 2.1, `${limit} at ${hz} Hz: ${got.fps} fps, uneven ${got.uneven}`);
      }
    }
    // The window moves to a faster screen, and then the limit changes.
    const moved = createFrameLimit(30);
    play(moved, 60);
    assert(Math.abs(play(moved, 120, { from: 5000 }).fps - 30) < 0.5 && moved.every === 4, `${moved.every}`);
    moved.limit = 60;
    assert(Math.abs(play(moved, 120, { from: 10000 }).fps - 60) < 1);
  });

  await test('frame limit is not fooled by slow frames', () => {
    // 60 Hz, and each picture takes so long that the refresh after it is missed.
    const limits = createFrameLimit(30);
    const gaps = [];
    let now = 0;
    let before = 0;
    for (let i = 0; i < 400; i++) {
      const draws = limits.due(now);
      if (draws) {
        if (i > 100) gaps.push(now - before);
        before = now;
      }
      now += (draws && i % 4 ? 2 : 1) * (1000 / 60);
    }
    assert(limits.every === 2 && Math.abs(limits.refresh - 1000 / 60) < 0.01, `${limits.every} ${limits.refresh}`);
    assert(gaps.every((gap) => Math.abs(gap - 1000 / 30) < 0.01), 'a late refresh must not cost another one');
  });

  await test('loop gives physics the time of skipped refreshes', async () => {
    let refreshes = 0;
    let time = 0;
    let frames = 0;
    const loop = createLoop({
      fixed() {},
      due: () => refreshes++ % 3 === 0,
      render(dt, alpha, rawDt) {
        time += rawDt;
        frames += 1;
      },
    });
    const from = performance.now();
    loop.start();
    while (frames < 6) await new Promise(requestAnimationFrame);
    const passed = (performance.now() - from) / 1000;
    assert(refreshes >= 16 && Math.abs(time - passed) < 0.1, `${time} of ${passed} s in ${frames} frames, ${refreshes} refreshes`);
  });

  await test('save survives corrupt and blocked storage', () => {
    const corrupt = createSave({ getItem: () => '{nope', setItem() {} });
    assert(corrupt.get('q', 'd') === 'd');
    const blocked = createSave({ getItem() { throw new Error(); }, setItem() { throw new Error(); } });
    assert(blocked.set('q', 1) === false && !blocked.canStore());
    assert(blocked.get('q') === 1);
    const none = createSave(null);
    assert(none.set('q', 1) === false && !none.canStore() && none.get('q') === 1);
  });

  await test('asking whether the browser stores anything changes nothing', () => {
    const items = new Map();
    const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, text) => items.set(key, text), removeItem: (key) => items.delete(key) };
    const save = createSave(storage);
    assert(save.canStore() && items.size === 0, 'an empty store must stay empty');
    assert(save.set('q', 1) === true);
    items.set('open-world:save', 'from a newer game');
    assert(save.canStore() && items.get('open-world:save') === 'from a newer game');
  });

  await test('medium is drawn at full size, within 1920x1080 and never smaller than before', () => {
    const FULL = 1920 * 1080;
    // Window in CSS pixels, scaling of the screen, pixels drawn across.
    const known = [[1536, 864, 1.25, 1920], [1536, 730, 1.25, 1920], [1920, 1080, 1, 1920], [1280, 720, 1.5, 1600], [1707, 960, 1.5, 1920],
      [2560, 1440, 1, 2560], [1280, 720, 1, 1280], [2048, 1152, 1.25, 2048], [960, 540, 2, 1200], [2400, 1350, 0.8, 1920]];
    for (const [width, height, screen, across] of known) {
      const drawn = Math.floor(width * pixelRatioFor(QUALITY.medium, width, height, screen));
      assert(Math.abs(drawn - across) <= 1, `${width}x${height} at ${screen}: ${drawn} across, not ${across}`);
    }
    let raised = 0;
    for (const screen of [0.5, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
      for (let width = 320; width <= 3840; width += 97) {
        for (let height = 240; height <= 2160; height += 71) {
          const ratio = pixelRatioFor(QUALITY.medium, width, height, screen);
          const before = Math.min(screen, 1);
          const pixels = Math.floor(width * ratio) * Math.floor(height * ratio);
          assert(ratio >= before && ratio <= Math.min(screen, 1.25), `${width}x${height} at ${screen}: ratio ${ratio}`);
          if (ratio > before) {
            raised += 1;
            assert(pixels <= FULL, `${width}x${height} at ${screen}: ${pixels} pixels`);
          }
        }
      }
    }
    assert(raised > 1000, `only ${raised} windows are drawn sharper`);
    assert(pixelRatioFor(QUALITY.low, 1536, 730, 1.25) === 0.8 && pixelRatioFor(QUALITY.high, 3840, 2160, 2) === 1.5, 'low and high stay as they were');
  });

  await test('a reload is needed only to and from ultra', () => {
    for (const now of Object.keys(QUALITY)) {
      for (const choice of QUALITY_CHOICES) {
        assert(levelOf(choice) === (choice === 'auto' ? 'medium' : choice));
        assert(needsReload(now, choice) === ((now === 'ultra') !== (choice === 'ultra')), `now ${now}, picked ${choice}`);
      }
    }
  });

  await test('a single setting changes only its own part of a level', () => {
    const parts = { resolution: 'pixelRatio,fullPixels', shadows: 'shadow', reflections: 'shaderDetail', distance: 'viewDistance,near,mid,fine,props,cars', life: 'life', textures: 'photos,people', crowd: 'crowd' };
    for (const level of Object.keys(QUALITY)) {
      assert(withSingles(QUALITY, level, {}) === QUALITY[level], 'nothing picked: the level itself');
      for (const key in parts) {
        assert(withSingles(QUALITY, level, { [key]: singleOfLevel(key, level) }) === QUALITY[level], `${level}: its own ${key} changes nothing`);
        for (const pick of SINGLES[key]) {
          const own = withSingles(QUALITY, level, { [key]: pick });
          for (const part of new Set([...Object.keys(QUALITY[level]), ...Object.keys(own)])) {
            const from = parts[key].split(',').includes(part) && own !== QUALITY[level] ? (pick === 'few' ? 'phone' : pick) : level;
            assert(own[part] === (from === 'off' ? null : QUALITY[from][part]), `${key} ${pick} on ${level}: ${part}`);
          }
          assert(SINGLE_COST[key][pick], `${key} ${pick} has no cost label`);
        }
      }
      assert(smoothsEdges(QUALITY, level, {}) === (level !== 'ultra') && !smoothsEdges(QUALITY, level, { edges: 'off' }));
    }
    assert(JSON.stringify(readSingles({ shadows: 'high', distance: 'far', other: 1 })) === '{"shadows":"high"}');
    assert(JSON.stringify(readSingles('high')) === '{}' && JSON.stringify(readSingles(undefined)) === '{}');
  });

  await test('phones begin with few cars and people on every level, and have only that single setting', () => {
    const few = QUALITY.phone.crowd;
    assert(few.cars === 5 && few.people === 6);
    for (const level of ['phone', 'low', 'medium']) {
      const own = withSingles(QUALITY, level, {}, true);
      assert(own.crowd === few && own.viewDistance === QUALITY[level].viewDistance, level);
      assert(withSingles(QUALITY, level, { crowd: 'off' }, true).crowd === null, `${level}: none`);
      assert(singleOfLevel('crowd', level, true) === 'few');
    }
    const stored = readSingles({ shadows: 'high', crowd: 'off', edges: 'off' });
    assert(JSON.stringify(singlesFor(stored, true)) === '{"crowd":"off"}');
    assert(JSON.stringify(singlesFor(stored, false)) === '{"shadows":"high","edges":"off","crowd":"off"}');
    assert(!('crowd' in singlesFor({ crowd: 'high' }, true)) && !('crowd' in singlesFor({ crowd: 'few' }, false)));
  });

  await test('one part of the address changes and the others stay as written', () => {
    const cases = [
      ['?seed=7&quality=high&debug', 'quality', null, '?seed=7&debug'],
      ['?quality=high', 'quality', null, ''],
      ['', 'quality', null, ''],
      ['', 'quality', 'ultra', '?quality=ultra'],
      ['?seed=7&x=a%20b,c&bad=%', 'limit', '30', '?seed=7&x=a%20b,c&bad=%&limit=30'],
      ['?limit=60&seed=7&limit=30', 'limit', 'screen', '?seed=7&limit=screen'],
      ['?myquality=1&quality', 'quality', null, '?myquality=1'],
    ];
    for (const [search, key, value, expected] of cases) assert(withParam(search, key, value) === expected, `${search}: ${withParam(search, key, value)}`);
  });

  await test('nothing in view is left out before the lists are sorted again', () => {
    const rng = createRng('view-cone');
    const STEP = 7;
    const cone = createViewCone(STEP);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 600);
    const point = new THREE.Vector3();
    const pose = (x, z, yaw, pitch) => {
      camera.position.set(x, 3, z);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
    };
    let checked = 0;
    let left = 0;
    for (let i = 0; i < 4000; i++) {
      const yaw = rng.range(-Math.PI, Math.PI);
      const pitch = rng.range(-0.9, 0.4);
      pose(0, 0, yaw, pitch);
      cone.aim(camera);
      const way = rng.range(0, Math.PI * 2);
      const far = rng.chance(0.5) ? STEP - 0.01 : rng.range(0, STEP);
      pose(Math.cos(way) * far, Math.sin(way) * far, yaw + rng.range(-0.12, 0.12), pitch + rng.range(-0.2, 0.2));
      if (cone.turned(camera)) continue;
      for (let k = 0; k < 40; k++) {
        const angle = rng.range(0, Math.PI * 2);
        const distance = rng.range(0, 90);
        const x = Math.cos(angle) * distance;
        const z = Math.sin(angle) * distance;
        point.set(x, rng.range(0, 6), z).project(camera);
        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue;
        checked += 1;
        // The thing itself may stand up to 5 m from the part that shows.
        const off = rng.range(0, Math.PI * 2);
        if (!cone.sees(x, z, 0, 0) || !cone.sees(x + Math.cos(off) * 5, z + Math.sin(off) * 5, 5, 0)) left += 1;
      }
    }
    assert(checked > 5000, `only ${checked} points were in view`);
    assert(left === 0, `${left} of ${checked} points in view were left out`);
    pose(0, 0, 0, 0);
    cone.aim(camera);
    assert(!cone.sees(0, 60, 5, 25), 'things behind the camera must be left out');
  });
}
