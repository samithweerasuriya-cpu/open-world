import * as THREE from 'three';
import { shared } from '../src/world/shader-kit.js';
import { applyToneCurve, installToneCurve } from '../src/world/tone-curve.js';
import { assert } from './run.js';

export default async function (test) {
  await test('haze gets the same tone curve as the materials', () => {
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
    const before = shared.uGrade.value.clone();
    try {
      renderer.setSize(4, 4, false);
      installToneCurve(renderer);
      const material = new THREE.MeshBasicMaterial();
      const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      for (const grade of [[0.8, 1.1, 0.12], [1.6, 0.7, 0.3]]) {
        for (const light of [[0.02, 0.05, 0.1], [0.5, 0.4, 0.3], [3, 0.2, 1]]) {
          shared.uGrade.value.set(...grade);
          material.color.setRGB(...light);
          renderer.render(scene, camera);
          gl.readPixels(2, 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const own = applyToneCurve(new THREE.Color().setRGB(...light)).convertLinearToSRGB();
          [own.r, own.g, own.b].forEach((v, i) => assert(Math.abs(v * 255 - pixel[i]) < 2, `${light} drawn as ${pixel}, expected ${v * 255} at ${i}`));
        }
      }
    } finally {
      shared.uGrade.value.copy(before);
      renderer.dispose();
    }
  });
}
