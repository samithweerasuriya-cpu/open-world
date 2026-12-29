/**
 * What each part of the picture costs on the graphics chip. Open
 * ./?debug=1&quality=high&size=1920x1080 in Chrome, then:
 *   await (await import('./tests/gpu-cost.js')).breakdown()
 * Every part is switched off in turn, next to a fresh full picture. The chip lowers its clock
 * when it has little to do, which hides savings, so a fixed extra load outside the timer keeps
 * it at full speed. The times are therefore lower than `bench=1` reports, but they repeat to
 * about 0.1 ms. Needs a visible window.
 */
import * as THREE from 'three';
import { createBallast } from '../src/debug/ballast.js';
import { DOWNTOWN_ROUTE } from '../src/debug/benchmark.js';
import { SINGLES } from '../src/core/single-settings.js';

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

/** Driver's-eye views along the benchmark roads. */
export function views(game = window.openWorld, count = 10) {
  const { x, z, radius } = DOWNTOWN_ROUTE;
  const lanes = game.plan.network.graph.edges.filter((e) => {
    const a = e.points[0];
    const b = e.points[e.points.length - 1];
    return Math.hypot(b.x - a.x, b.z - a.z) > 35 && Math.hypot(a.x - x, a.z - z) < radius * 0.8;
  });
  return Array.from({ length: count }, (_, i) => {
    const lane = lanes[Math.floor(((i + 0.5) * lanes.length) / count)];
    const a = lane.points[0];
    const b = lane.points[lane.points.length - 1];
    return { from: [a.x, 2.4, a.z], at: [b.x, 1.6, b.z] };
  });
}

function hold(game, { from, at }) {
  game.loop.paused = true;
  game.cameraRig.update = () => {
    game.camera.position.set(...from);
    game.camera.lookAt(...at);
    game.camera.updateMatrixWorld();
    game.cameraRig.hidesPlayer = false;
  };
  game.world.preload(from[0], from[2]);
  game.player.teleport(from[0] + 1, 0.2, from[2]);
  document.getElementById('overlay').hidden = true;
}

/** Median GPU time of the next frames. */
async function sample(game, frames = 9, skip = 7) {
  const list = [];
  for (let i = 0; i < skip; i++) await nextFrame();
  game.profiler.onGpu = (ms) => list.push(ms);
  while (list.length < frames) await nextFrame();
  game.profiler.onGpu = null;
  return median(list);
}

/** Things that can be taken away. Each returns a function that puts it back. */
function parts(game) {
  const { scene, renderer, world } = game;
  const { materials } = world;
  const hide = (test) => () => {
    const hidden = [];
    scene.traverse((o) => {
      if (o.isMesh || o.isPoints) if (o.visible && test(o)) hidden.push(o);
    });
    const layers = hidden.map((o) => o.layers.mask);
    for (const o of hidden) o.layers.mask = 0;
    return () => hidden.forEach((o, i) => (o.layers.mask = layers[i]));
  };
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
  const swap = (...from) => () => {
    const changed = [];
    scene.traverse((o) => {
      if (!from.includes(o.material)) return;
      changed.push([o, o.material]);
      o.material = plain;
    });
    return () => changed.forEach(([o, m]) => (o.material = m));
  };
  const touch = () => scene.traverse((o) => {
    if (o.material) o.material.needsUpdate = true;
  });
  const detail = (level) => () => {
    const { DETAIL: was, MIRRORS } = materials.walls.defines;
    const mirrors = MIRRORS !== undefined; // ultra: without it the reflections would stay off
    const set = (to) => {
      materials.setDetail(to, mirrors);
      game.vehicles.visuals.setDetail?.(to, mirrors); // older versions have none
    };
    set(level);
    return () => set(was);
  };
  const effect = (...names) => () => {
    const { effects } = game.lastPass;
    const was = { ...effects };
    for (const name of names) effects[name] = false;
    return () => Object.assign(effects, was);
  };
  // Only ultra has a last pass.
  const lastPass = game.lastPass && {
    'contact shade': effect('shade'),
    'screen reflections': effect('mirror'),
    ...(game.lastPass.effects.bloom && { bloom: effect('bloom') }),
    'all effects': effect('shade', 'mirror', 'bloom'),
  };
  return {
    ...lastPass,
    'shadow map drawing': () => {
      renderer.shadowMap.autoUpdate = false;
      return () => (renderer.shadowMap.autoUpdate = true);
    },
    'shadows entirely': () => {
      renderer.shadowMap.enabled = false;
      touch();
      return () => {
        renderer.shadowMap.enabled = true;
        touch();
      };
    },
    'shader detail 1': detail(1),
    'shader detail 0': detail(0),
    'wall shader': swap(materials.walls),
    'ground shader': swap(materials.ground, materials.terrain),
    'plain grime': swap(materials.plain),
    'street props': hide((o) => o.isInstancedMesh),
    decals: hide((o) => o.material === materials.decals),
    'road paint': hide((o) => o.material === materials.markings),
    'plain meshes': hide((o) => o.material === materials.plain && !o.isInstancedMesh),
    sky: hide((o) => o.renderOrder === 50),
    sea: hide((o) => o.renderOrder === 2 && o.material.isShaderMaterial),
    steam: hide((o) => o.isPoints),
    'relief in shadows': () => {
      const list = [];
      scene.traverse((o) => {
        if (o.castShadow && o.userData.reach) list.push(o);
      });
      for (const o of list) o.castShadow = false;
      return () => list.forEach((o) => (o.castShadow = true));
    },
    'relief and street level': hide((o) => o.userData.reach),
    'relief only': hide((o) => o.userData.reach === 'mid' || o.userData.reach === 'fine'),
    'roof edges and masts': hide((o) => o.material === materials.plain && !o.isInstancedMesh && !o.userData.reach),
    foliage: hide((o) => o.material === materials.foliage),
    poles: hide((o) => o.material === materials.poles || o.material === materials.signals),
    walls: hide((o) => o.material === materials.walls),
    ground: hide((o) => o.material === materials.ground || o.material === materials.terrain),
    cars: hide((o) => Object.values(game.vehicles.visuals.materials).includes(o.material)),
    everything: hide(() => true),
  };
}

/**
 * About a minute; raise `worst` for more spots, or name the parts to measure in `only`.
 * @returns {Promise<{ spots: object[], saved: Record<string, number> }>} ms saved by each part
 */
export async function breakdown({ game = window.openWorld, worst = 1, rounds = 2, only = null } = {}) {
  const ballast = createBallast(game.renderer);
  const { endGpu } = game.profiler;
  game.profiler.endGpu = () => {
    endGpu();
    ballast.draw();
  };
  const spots = [];
  for (const view of views(game)) {
    hold(game, view);
    await sample(game, 3, 25);
    spots.push({ view, ms: await sample(game) });
  }
  spots.sort((a, b) => b.ms - a.ms);
  const saved = {};
  for (const { view } of spots.slice(0, worst)) {
    hold(game, view);
    await sample(game, 3, 25);
    const list = parts(game);
    for (const name of only ?? Object.keys(list)) {
      for (let r = 0; r < rounds; r++) {
        const before = await sample(game);
        const restore = list[name]();
        await sample(game, 3, 6);
        const without = await sample(game);
        restore();
        await sample(game, 3, 6);
        (saved[name] ??= []).push((before + (await sample(game))) / 2 - without);
      }
    }
  }
  game.profiler.endGpu = endGpu;
  for (const name in saved) saved[name] = +median(saved[name]).toFixed(2);
  return { spots: spots.map((s) => ({ ...s, ms: +s.ms.toFixed(2) })), saved };
}

/**
 * What each single setting costs, in ms against its cheapest value, on the level of the page and at its worst
 * view. `SINGLE_COST` in config.js comes from this. `edges` needs a page load each: compare `all`.
 */
export async function singleCosts({ game = window.openWorld, rounds = 3, only = null } = {}) {
  const ballast = createBallast(game.renderer);
  const { endGpu } = game.profiler;
  game.profiler.endGpu = () => {
    endGpu();
    ballast.draw();
  };
  let worst = { ms: 0 };
  for (const view of views(game)) {
    hold(game, view);
    await sample(game, 3, 25);
    const ms = await sample(game);
    if (ms > worst.ms) worst = { view, ms };
  }
  const costs = { all: +worst.ms.toFixed(2) };
  for (const key of only ?? ['resolution', 'shadows', 'reflections', 'distance', 'life', 'textures', ...(game.lastPass ? ['effects'] : [])]) {
    const times = {};
    for (let r = 0; r < rounds; r++) {
      for (const value of SINGLES[key]) {
        game.singles = { [key]: value };
        game.setQuality(game.qualityName);
        if (key === 'textures') await game.world.photos.settled();
        hold(game, worst.view);
        await sample(game, 3, 40);
        (times[value] ??= []).push(await sample(game, 15));
      }
    }
    const [cheapest] = SINGLES[key];
    costs[key] = Object.fromEntries(Object.entries(times).map(([value, list]) => [value, +(median(list) - median(times[cheapest])).toFixed(2)]));
  }
  game.singles = {};
  game.setQuality(game.qualityName);
  game.profiler.endGpu = endGpu;
  return costs;
}
