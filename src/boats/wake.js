import * as THREE from 'three';
import { SEA_LEVEL } from '../config.js';
import { shared, SHARED_GLSL } from '../world/shader-kit.js';
import { WAVES_GLSL } from '../world/sea-waves.js';

const POINTS = 56;
const STEP = 1.5; // metres between two of them
const LASTS = 11; // seconds

/**
 * The white trail behind a boat: a ribbon that widens and fades, lying on the waves. Its corners are moved in the vertex shader, so a
 * boat writes two of them every few frames and nothing else.
 * @param {{ uniforms: object }} sea
 */
export function createWake(scene, sea) {
  const at = new THREE.BufferAttribute(new Float32Array(POINTS * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage); // x, z, born, strength
  const out = new THREE.BufferAttribute(new Float32Array(POINTS * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage); // to the side, which side
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 2 * 3), 3));
  geometry.setAttribute('at', at);
  geometry.setAttribute('aside', out);
  const index = [];
  for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...sea.uniforms, uNow: { value: 0 } },
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    vertexShader: `
      attribute vec4 at;
      attribute vec3 aside;
      uniform float uShoreX, uNow;
      varying vec4 vFoam; // across, age, strength, along
      varying vec2 vOn;
      ${WAVES_GLSL}
      #include <fog_pars_vertex>
      void main() {
        float age = clamp((uNow - at.z) / ${LASTS.toFixed(1)}, 0.0, 1.0);
        vec2 p = at.xy + aside.xy * aside.z * (0.75 + 3.4 * sqrt(age));
        float close = smoothstep(115.0, 70.0, length(p - cameraPosition.xz));
        vFoam = vec4(aside.z, age, at.w, 0.0);
        vOn = p;
        vec4 mvPosition = viewMatrix * vec4(p.x, ${SEA_LEVEL.toFixed(3)} + seaWave(p).x * close + 0.05, p.y, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec4 vFoam;
      varying vec2 vOn;
      ${SHARED_GLSL}
      #include <fog_pars_fragment>
      void main() {
        float across = abs(vFoam.x);
        float lace = texture2D(uNoise, vOn * 0.31).b * 0.55 + texture2D(uNoise, vOn * 1.1 + uTime * 0.01).g * 0.45;
        // Two bright arms, and churned water between them that goes first.
        float arms = smoothstep(0.55, 0.85, across) * smoothstep(1.0, 0.88, across);
        float churn = smoothstep(0.55, 0.0, across) * (1.0 - smoothstep(0.1, 0.6, vFoam.y));
        float foam = smoothstep(0.3, 0.68, lace + 0.3 * churn - 0.32 * vFoam.y) * (arms * 0.85 + churn) * vFoam.z * (1.0 - vFoam.y) * (1.0 - vFoam.y);
        if (foam < 0.01) discard;
        gl_FragColor = vec4(vec3(0.62, 0.64, 0.63) * uDaylight * (1.0 - 0.8 * uNight), min(0.85, foam));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3; // on the sea
  mesh.visible = false;
  scene.add(mesh);
  let lastX = Infinity;
  let lastZ = 0;
  let filled = 0;
  let newest = -1e9;

  const write = (x, z, sx, sz, born, strength) => {
    for (const side of [0, 1]) {
      at.setXYZW((POINTS - 1) * 2 + side, x, z, born, strength);
      out.setXYZ((POINTS - 1) * 2 + side, sx, sz, side ? 1 : -1);
    }
    at.needsUpdate = out.needsUpdate = true;
  };
  return {
    mesh,
    /** @param {number} now seconds of the waves @param {number} x of the stern @param {number} ahead x of where the bow points @param {number} strength 0 to 1 */
    update(now, x, z, aheadX, aheadZ, strength) {
      material.uniforms.uNow.value = now;
      const gone = Math.hypot(x - lastX, z - lastZ);
      if (gone > 12 || now < newest) { // put somewhere else: no trail leads there
        for (let i = 0; i < at.array.length; i += 4) at.array.set([x, z, -1e6, 0], i);
        filled = 0;
        [lastX, lastZ] = [x, z];
        newest = now;
      } else if (gone > STEP && strength > 0.02) {
        at.array.copyWithin(0, 8);
        out.array.copyWithin(0, 6);
        filled = Math.min(POINTS, filled + 1);
        [lastX, lastZ] = [x, z];
        newest = now;
      }
      mesh.visible = filled > 1 && now - newest < LASTS;
      if (mesh.visible) write(x, z, -aheadZ, aheadX, now, strength);
    },
  };
}
