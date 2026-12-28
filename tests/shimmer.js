/**
 * How much distant things shimmer while the camera moves. Open ./?debug=1&quality=high in Chrome, then:
 *   await (await import('./tests/shimmer.js')).shimmer()
 * The camera goes forward in small steps. Every frame is compared with a clean picture of the same moment:
 * the average of 16 frames, each shifted by less than a pixel. A steady difference is only a rougher
 * picture; shimmer is how much the difference changes from step to step, in brightness levels of 0 to 255.
 * Only the far part counts, and each pixel is booked on the surface it shows: "inside" when the whole
 * pixel shows that surface, "edge" when its outline crosses it.
 */
import * as THREE from 'three';
import { FACADE, GROUND } from '../src/world/surfaces.js';

/** From, and the direction of walking. At eye height, along the longest views. */
export const SHIMMER_VIEWS = {
  street: { from: [-78, 2, 32], to: [0, -0.004, -1] },
  shore: { from: [-248.5, 2, -40], to: [0, -0.004, 1] },
  boardwalk: { from: [-262, 2, -40], to: [0, -0.004, 1] },
};
const SHIFTS = 4; // by 4
const CORNERS = [[0, 0], [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]];

/** Put the player beside the view and wait until the city around it stands. */
export async function settle(game, { from, to }, wait = 2500) {
  document.getElementById('overlay').hidden = true;
  game.loop.paused = true;
  game.world.preload(from[0], from[2]);
  game.player.teleport(from[0] + 1, 0.2, from[2] - to[2] * 4);
  for (let k = 0; k < 20; k++) game.fixedStep(1 / 60);
  game.cameraRig.update = () => place(game, { from, to }, 0);
  game.loop.paused = false;
  await new Promise((done) => setTimeout(done, wait));
  game.loop.paused = true;
  await new Promise((done) => setTimeout(done, 150));
}

function place(game, { from, to }, metres) {
  const { camera } = game;
  camera.position.set(from[0] + to[0] * metres, from[1], from[2] + to[2] * metres);
  camera.lookAt(camera.position.x + to[0], camera.position.y + to[1], camera.position.z + to[2]);
  camera.updateMatrixWorld();
  game.cameraRig.hidesPlayer = false;
}

/** Draws surface numbers instead of colours: number, kind, distance. */
function createSurfaceMap(game) {
  const { renderer, scene, camera, world, canvas } = game;
  const target = new THREE.WebGLRenderTarget(canvas.width, canvas.height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const names = ['sky'];
  const known = new Map(Object.entries(world.materials).map(([name, material]) => [material, name]));
  const made = new Map();
  const flat = (mesh) => {
    const { material } = mesh;
    if (made.has(material)) return made.get(material);
    const name = known.get(material) ?? (material.name || mesh.name || material.type);
    const blended = material.transparent && !['markings', 'decals'].includes(name);
    let own = null;
    if (material.isShaderMaterial ? name.includes('sea') : !blended) {
      const id = names.indexOf(name) >= 0 ? names.indexOf(name) : names.push(name) - 1;
      own = new THREE.MeshBasicMaterial({
        map: material.map, alphaTest: material.alphaTest || (name === 'decals' ? 0.3 : 0), side: material.side, fog: false, toneMapped: false,
        polygonOffset: material.polygonOffset, polygonOffsetFactor: material.polygonOffsetFactor, polygonOffsetUnits: material.polygonOffsetUnits,
      });
      const kind = { walls: 'attribute vec4 facade;', ground: 'attribute float surface;', terrain: 'attribute float surface;' }[name];
      own.customProgramCacheKey = () => `surface-map-${kind}`;
      own.onBeforeCompile = (shader) => {
        shader.uniforms.uId = { value: id };
        shader.vertexShader = `${kind ?? ''}\nvarying float vKind;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvKind = ${!kind ? '0.0' : name === 'walls' ? 'facade.x' : 'surface'};`)}`;
        shader.fragmentShader = `uniform float uId;\nvarying float vKind;\n${shader.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor = vec4(uId, floor(vKind + 0.5), min(255.0, 0.5 / gl_FragCoord.w), 255.0) / 255.0;')}`;
      };
    }
    made.set(material, own);
    return own;
  };
  const clear = new THREE.Color();
  return {
    names,
    /** @returns {Uint8Array} four bytes a pixel, bottom row first */
    read(into) {
      const back = [];
      scene.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const own = Array.isArray(o.material) ? null : flat(o);
        back.push([o, o.material]);
        if (own) o.material = own;
        else o.visible = false;
      });
      renderer.getClearColor(clear);
      const alpha = renderer.getClearAlpha();
      const { background } = scene;
      const shadows = renderer.shadowMap.autoUpdate;
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, into);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
      renderer.shadowMap.autoUpdate = shadows;
      scene.background = background;
      for (const [o, material] of back) {
        o.material = material;
        o.visible = true;
      }
      return into;
    },
    dispose() {
      target.dispose();
      for (const own of made.values()) own?.dispose();
    },
  };
}

const kindName = (name, kind) => {
  const table = name === 'walls' ? FACADE : name === 'ground' || name === 'terrain' ? GROUND : null;
  const found = table && Object.keys(table).find((key) => table[key] === kind);
  return found ? `${name}: ${found}` : name;
};

/**
 * @param {object} view one of SHIMMER_VIEWS
 * @param {{ steps?: number, metres?: number, far?: number, wait?: number, ready?: boolean }} options far: metres; nearer pixels
 *   do not count. ready: `settle` was called already
 * @returns average change per far pixel, the share of far pixels that jump by more than 8, average
 *   brightness, the surfaces (strongest first), and `heat`: a picture of where it shimmers
 */
export async function measureView(game, view, { steps = 12, metres = 0.13, far = 25, wait = 2500, ready = false } = {}) {
  if (!ready) await settle(game, view, wait);
  const { camera, canvas } = game;
  const W = canvas.width;
  const H = canvas.height;
  const size = W * H;
  const paper = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  const grab = (dx, dy, add) => {
    camera.setViewOffset(W, H, dx, dy, W, H);
    game.draw();
    paper.drawImage(canvas, 0, 0);
    const d = paper.getImageData(0, 0, W, H).data;
    for (let i = 0, k = 0; i < size; i++, k += 4) add[i] += 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
  };
  const map = createSurfaceMap(game);
  const taps = CORNERS.map(() => new Uint8Array(size * 4));
  const heat = new Float32Array(size);
  const found = new Map();
  let last = null;
  let total = 0;
  let count = 0;
  let jumps = 0;
  let light = 0;
  for (let step = 0; step <= steps; step++) {
    place(game, view, step * metres);
    const now = new Float32Array(size);
    const clean = new Float32Array(size);
    grab(0, 0, now);
    for (let i = 0; i < SHIFTS * SHIFTS; i++) grab(((i % SHIFTS) + 0.5) / SHIFTS - 0.5, (Math.floor(i / SHIFTS) + 0.5) / SHIFTS - 0.5, clean);
    for (let i = 0; i < size; i++) now[i] -= clean[i] /= SHIFTS * SHIFTS;
    if (last) {
      CORNERS.forEach(([dx, dy], n) => {
        camera.setViewOffset(W, H, dx, dy, W, H);
        map.read(taps[n]);
      });
      for (let i = 0; i < size; i++) {
        const k = ((H - 1 - Math.floor(i / W)) * W + (i % W)) * 4;
        let id = 0;
        let kind = 0;
        let near = 999;
        let edge = false;
        for (const tap of taps) {
          if (tap[k] !== taps[0][k] || Math.abs(tap[k + 2] - taps[0][k + 2]) > 3 + 0.1 * taps[0][k + 2]) edge = true;
          if (tap[k] && tap[k + 2] < near) {
            near = tap[k + 2];
            id = tap[k];
            kind = tap[k + 1];
          }
        }
        if (!id || near * 2 < far) continue;
        const change = Math.abs(now[i] - last[i]);
        const key = id * 64 + kind * 2 + (edge ? 1 : 0);
        let own = found.get(key);
        if (!own) found.set(key, (own = { sum: 0, count: 0, light: 0, jumps: 0 }));
        own.sum += change;
        own.count++;
        own.light += clean[i];
        light += clean[i];
        heat[i] += change / steps;
        total += change;
        count++;
        if (change > 8) {
          jumps++;
          own.jumps++;
        }
      }
    }
    last = now;
    await new Promise((done) => setTimeout(done, 0));
  }
  camera.clearViewOffset();
  place(game, view, 0);
  map.dispose();
  const surfaces = [...found].map(([key, own]) => ({
    name: `${kindName(map.names[key >> 6], (key >> 1) & 31)}, ${key & 1 ? 'edge' : 'inside'}`,
    share: (own.sum / total) * 100, each: own.sum / own.count, pixels: (own.count / count) * 100, light: own.light / own.count,
    jumps: jumps ? (own.jumps / jumps) * 100 : 0,
  })).sort((a, b) => b.share - a.share);
  return { average: total / count, jumps: (jumps / count) * 100, light: light / count, surfaces, heat, width: W, height: H };
}

/** Every view, as text. */
export async function shimmer(game = window.openWorld, options = {}) {
  const lines = [];
  for (const [name, view] of Object.entries(SHIMMER_VIEWS)) {
    const r = await measureView(game, view, options);
    lines.push(`${name}: ${r.average.toFixed(3)}, jumps ${r.jumps.toFixed(2)}%, brightness ${r.light.toFixed(2)}`);
    for (const s of r.surfaces.filter((s) => s.share > 1)) lines.push(`  ${s.share.toFixed(1)}%  ${s.name}  (${s.jumps.toFixed(1)}% of the jumps, ${s.each.toFixed(2)} on ${s.pixels.toFixed(1)}% of the pixels, brightness ${s.light.toFixed(1)})`);
  }
  return lines.join('\n');
}
