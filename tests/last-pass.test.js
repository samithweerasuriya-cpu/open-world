import * as THREE from 'three';
import { createLastPass } from '../src/render/last-pass.js';
import { extend, shared } from '../src/world/shader-kit.js';
import { createStreetPicture } from '../src/world/street-picture.js';
import { applyToneCurve, installToneCurve } from '../src/world/tone-curve.js';
import { assert } from './run.js';

const SIZE = 32;

/** Shows half of envColor, as windows and puddles do. */
const mirrorMaterial = () => {
  const material = extend(new THREE.MeshLambertMaterial({ color: 0x000000 }), {
    key: 'test-mirror',
    color: `totalEmissiveRadiance += vec3(0.05) + envColor(reflect(normalize(vWorld - cameraPosition), normalize(vWorldNormal))) * uDaylight * 0.5;
      MIRROR(0.5)`,
  });
  material.defines = { DETAIL: 2, MIRRORS: '' };
  return material;
};

export default async function (test) {
  await test('with its effects off, the last pass gives the picture of the other levels', () => {
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true });
    const before = shared.uGrade.value.clone();
    let post = null;
    try {
      renderer.setSize(SIZE, SIZE, false);
      installToneCurve(renderer);
      shared.uGrade.value.set(0.68, 1.1, 0.16);
      const scene = new THREE.Scene();
      scene.background = applyToneCurve(new THREE.Color(0.5, 0.55, 0.6));
      scene.fog = new THREE.Fog(scene.background, 2, 30);
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      // Dark, saturated and bright surfaces at several distances, then see-through ones and a marker over them.
      const add = (options, x, y, z, size) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial(options));
        mesh.position.set(x, y, z);
        scene.add(mesh);
      };
      [[0.001, 0.002, 0.004], [0.6, 0.01, 0.01], [0.3, 0.3, 0.25], [4, 3, 2]].forEach((c, i) =>
        add({ color: new THREE.Color(...c) }, (i - 1.5) * 1.5 * (i + 1), 0, -3 * (i + 1), 1.6 * (i + 1)));
      add({ color: 0x334455, transparent: true, opacity: 0.4 }, 0, 0.6, -2, 1);
      add({ color: 0xf0b04a, transparent: true, opacity: 0.6, toneMapped: false }, 0, -0.6, -2, 1);
      const gl = renderer.getContext();
      const read = () => {
        const out = new Uint8Array(SIZE * SIZE * 4);
        gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, out);
        return out;
      };
      renderer.render(scene, camera);
      const plain = read();
      post = createLastPass(renderer, scene, camera);
      post.resize();
      Object.assign(post.effects, { shade: false, mirror: false, shafts: false, bloom: false });
      post.render();
      const own = read();
      assert(new Set(plain).size > 8, 'nothing was drawn');
      plain.forEach((v, i) => assert(i % 4 === 3 || Math.abs(v - own[i]) <= 2, `${v} became ${own[i]} at ${i}`));
      assert(renderer.info.autoReset, 'the frame counters stay on hold');
    } finally {
      post?.dispose();
      shared.uGrade.value.copy(before);
      renderer.dispose();
    }
  });

  await test('reflections change only what mirrors, and only where a ray meets something', () => {
    const size = 128;
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true });
    const names = ['uGrade', 'uHorizon', 'uZenith', 'uCloudLight', 'uCloudDark', 'uStreet', 'uDaylight'];
    const before = names.map((n) => (n === 'uStreet' ? null : shared[n].value.clone?.()) ?? shared[n].value);
    const street = createStreetPicture();
    let post = null;
    try {
      renderer.setSize(size, size, false);
      installToneCurve(renderer);
      shared.uGrade.value.set(0.68, 1.1, 0.16);
      for (const n of ['uHorizon', 'uZenith', 'uCloudLight', 'uCloudDark']) shared[n].value.setRGB(0.5, 0.6, 0.7);
      shared.uDaylight.value = 0.8;
      street.update(shared);
      shared.uStreet.value = street.texture;
      const scene = new THREE.Scene();
      scene.background = applyToneCurve(new THREE.Color(0.5, 0.55, 0.6));
      scene.fog = new THREE.Fog(scene.background, 10, 60);
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      camera.position.set(0, 1.5, 4);
      camera.lookAt(0, 0.5, -3);
      camera.updateMatrixWorld();
      const add = (geometry, material, x, y, z) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        scene.add(mesh);
        return mesh;
      };
      const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
      add(flat(20, 20), mirrorMaterial(), 0, 0, -4);
      add(flat(1, 1.5), new THREE.MeshBasicMaterial({ color: 0x777777 }), -1.2, 0.01, 0); // dry
      add(flat(1, 1.5), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, depthWrite: false }), 0, 0.01, 0); // full paint
      add(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xf0b04a, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }), 0.7, 0.9, 1);
      add(flat(1, 1.5), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.7, depthWrite: false }), 2.4, 0.01, 0); // shadow
      const gl = renderer.getContext();
      const read = () => {
        const out = new Uint8Array(size * size * 4);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, out);
        return out;
      };
      const at = (pixels, x, y, z) => {
        const p = new THREE.Vector3(x, y, z).project(camera);
        const i = (Math.floor((p.y * 0.5 + 0.5) * size) * size + Math.floor((p.x * 0.5 + 0.5) * size)) * 4;
        return [...pixels.slice(i, i + 3)];
      };
      const apart = (a, b) => Math.max(...a.map((v, i) => (i % 4 === 3 ? 0 : Math.abs(v - b[i]))));
      renderer.render(scene, camera);
      const plain = read();
      post = createLastPass(renderer, scene, camera);
      post.resize();
      const draw = (mirror) => {
        Object.assign(post.effects, { shade: false, shafts: false, bloom: false, mirror });
        post.render();
        return read();
      };
      const none = draw(false);
      assert(apart(plain, none) <= 2, `with reflections off a pixel is ${apart(plain, none)} off`);
      assert(apart(none, draw(true)) <= 1, 'a mirror with nothing to show has changed');

      add(new THREE.PlaneGeometry(6, 5), new THREE.MeshBasicMaterial({ color: 0xcc1100 }), 0, 2.5, -3);
      const off = draw(false);
      const on = draw(true);
      const wet = [1.2, 0, 0];
      const [was, is] = [at(off, ...wet), at(on, ...wet)];
      assert(is[0] > was[0] && is[2] < was[2] - 5, `the floor should show the red wall: ${was} became ${is}`);
      const shadow = at(on, 2.4, 0, 0);
      assert(Math.max(...shadow) > 8, `a shadow on the mirror turned black: ${at(off, 2.4, 0, 0)} became ${shadow}`);
      for (const [name, ...spot] of [['dry floor', -1.2, 0.01, 0], ['paint over the mirror', 0, 0.01, 0], ['wall', 0, 2, -3]]) {
        const [a, b] = [at(off, ...spot), at(on, ...spot)];
        assert(a.every((v, i) => Math.abs(v - b[i]) <= 1), `${name}: ${a} became ${b}`);
      }
    } finally {
      post?.dispose();
      street.texture.dispose();
      names.forEach((n, i) => (shared[n].value?.copy && n !== 'uStreet' ? shared[n].value.copy(before[i]) : (shared[n].value = before[i])));
      renderer.dispose();
    }
  });

  await test('after compiling ahead, the first picture of the last pass needs no new shader', async () => {
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
    let post = null;
    try {
      renderer.setSize(SIZE, SIZE, false);
      installToneCurve(renderer);
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x808080, 2, 30);
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial()), new THREE.AmbientLight());
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      camera.position.z = 3;
      post = createLastPass(renderer, scene, camera);
      post.resize();
      await post.compile();
      const { programs } = renderer.info;
      const ready = programs.length;
      assert(ready >= 5 && renderer.getRenderTarget() === null, `${ready} shaders`);
      post.render();
      assert(programs.length === ready, `${programs.length - ready} more were made`);
    } finally {
      post?.dispose();
      renderer.dispose();
    }
  });
}
