import * as THREE from 'three';
import { createStreetPicture, streetLight, STREET_GLSL } from '../src/world/street-picture.js';
import { assert } from './run.js';

const sky = () => ({
  uSunDir: { value: new THREE.Vector3(0.6, 0.64, 0.48) },
  uSunColor: { value: new THREE.Color(1, 0.8, 0.6) },
  uZenith: { value: new THREE.Color(0.1, 0.25, 0.6) },
  uHorizon: { value: new THREE.Color(0.5, 0.55, 0.45) },
  uCloudLight: { value: new THREE.Color(0.7, 0.65, 0.6) },
  uCloudDark: { value: new THREE.Color(0.1, 0.15, 0.2) },
  uCover: { value: 0.5 },
});

export default async function (test) {
  await test('the street picture is redrawn only when the sky changes', () => {
    const picture = createStreetPicture();
    const s = sky();
    assert(picture.update(s), 'first drawing');
    assert(!picture.update(s), 'nothing changed');
    s.uCover.value = 0.9;
    assert(picture.update(s), 'other clouds');
    s.uSunDir.value.x = -0.6;
    assert(picture.update(s), 'other sun');
    picture.texture.dispose();
  });

  await test('shaders read the same street as the function gives', () => {
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
    const picture = createStreetPicture();
    const s = sky();
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      uniforms: { uStreet: { value: picture.texture }, uHorizon: s.uHorizon, uDir: { value: new THREE.Vector3() }, uAlpha: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform vec3 uHorizon, uDir; uniform float uAlpha; ${STREET_GLSL}
        void main() { vec4 seen = streetLight(uDir); gl_FragColor = vec4(mix(seen.rgb, seen.aaa, uAlpha), 1.0); }`,
    });
    try {
      renderer.setSize(4, 4, false);
      picture.update(s);
      const scene = new THREE.Scene().add(new THREE.Mesh(geometry, material));
      const camera = new THREE.Camera();
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const read = (alpha) => {
        material.uniforms.uAlpha.value = alpha;
        renderer.render(scene, camera);
        gl.readPixels(2, 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return [...pixel];
      };
      const expected = [0, 0, 0, 0];
      const d = material.uniforms.uDir.value;
      for (const y of [-1, -0.4, -0.1, -0.02, 0, 0.05, 0.2, 0.3, 0.45, 0.8, 1]) {
        for (let k = 0; k < 12; k++) {
          const turn = -3.1 + k * 0.56;
          const flat = Math.sqrt(1 - y * y);
          d.set(Math.sin(turn) * flat, y, Math.cos(turn) * flat);
          streetLight(expected, d.x, d.y, d.z, s);
          const [r, g, b] = read(0);
          const got = [r, g, b, read(1)[0]];
          got.forEach((v, i) => assert(Math.abs(v - expected[i] * 255) < 4, `y ${y}, turn ${turn.toFixed(2)}, part ${i}: drawn ${v}, expected ${(expected[i] * 255).toFixed(1)}`));
        }
      }
    } finally {
      picture.texture.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    }
  });
}
