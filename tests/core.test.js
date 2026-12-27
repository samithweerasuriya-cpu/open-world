import * as THREE from 'three';
import { createEntityStore } from '../src/core/entities.js';
import { createEventBus } from '../src/core/events.js';
import { createLoop } from '../src/core/loop.js';
import { createPool } from '../src/core/pool.js';
import { createRng } from '../src/core/rng.js';
import { createViewCone } from '../src/core/view-cone.js';
import { createSave } from '../src/save/save.js';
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

  await test('save survives corrupt and blocked storage', () => {
    const corrupt = createSave({ getItem: () => '{nope', setItem() {} });
    assert(corrupt.get('q', 'd') === 'd');
    const blocked = createSave({ getItem() { throw new Error(); }, setItem() { throw new Error(); } });
    blocked.set('q', 1);
    assert(blocked.get('q') === 1);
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
