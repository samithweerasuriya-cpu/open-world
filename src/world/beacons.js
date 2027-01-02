import * as THREE from 'three';
import { shared } from './shader-kit.js';

const RED = new THREE.Color(1, 0.12, 0.06);
const WARM = new THREE.Color(1, 0.86, 0.58);
/** Metres across, and colour, by kind. */
const KINDS = { red: [2.4, RED], light: [8, WARM], work: [3.4, new THREE.Color(0.9, 0.88, 0.8)], window: [3.2, new THREE.Color(0.62, 0.4, 0.17)] };
const TURN = 9; // seconds for one round of the light
const REACH = 210; // metres of its beam

/** Red lights on cranes, masts and the bridge, and the beam of the harbour light. All drawn in two calls, and only while it is dark. */
export function createBeacons(scene, places) {
  const red = places.filter((p) => p.kind === 'red');
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(places.flatMap(({ x, y, z }) => [x, y, z]), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(places.flatMap(({ kind }) => KINDS[kind][1].toArray()), 3));
  geometry.setAttribute('size', new THREE.Float32BufferAttribute(places.map(({ kind }) => KINDS[kind][0]), 1));
  const uniforms = { ...shared, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uHigh: { value: 1 } };
  const dots = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float size; attribute vec3 color; uniform float uHigh, uNight, uTime; varying vec3 vColor;
      void main() {
        vec4 at = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * at;
        float beat = size > 2.5 ? 1.0 : 0.55 + 0.45 * smoothstep(-0.2, 0.3, sin(uTime * 2.4 + position.x * 0.02));
        gl_PointSize = clamp(size * uHigh * projectionMatrix[1][1] * 0.5 / -at.z, 3.0, 90.0);
        vColor = color * beat * uNight * smoothstep(1400.0, 500.0, -at.z);
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (smoothstep(0.35, 0.1, d) * 1.6 + 0.5 * pow(max(0.0, 1.0 - d), 2.0)), 1.0);
      }`,
  }));
  dots.frustumCulled = false;
  dots.renderOrder = 6;
  scene.add(dots);
  const light = places.find((p) => p.kind === 'light');
  const cone = new THREE.ConeGeometry(9, REACH, 20, 1, true).translate(0, -REACH / 2, 0).rotateX(Math.PI / 2); // tip at the lamp, along -z
  const beam = new THREE.Mesh(cone, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float vFar; void main() { vFar = -position.z / 210.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uNight; varying float vFar; void main() { float a = 1.0 - clamp(vFar, 0.0, 1.0); gl_FragColor = vec4(vec3(1.0, 0.9, 0.66) * 0.11 * a * a * uNight, 1.0); }',
  }));
  beam.renderOrder = 6;
  if (light) {
    beam.position.set(light.x, light.y, light.z);
    scene.add(beam);
  }
  return {
    count: red.length,
    update(dt, camera, pixelHeight) {
      const dark = shared.uNight.value > 0.02;
      dots.visible = dark;
      beam.visible = dark && Boolean(light) && Math.hypot(camera.position.x - light.x, camera.position.z - light.z) < 1300;
      uniforms.uHigh.value = pixelHeight;
      beam.rotation.y += (dt * Math.PI * 2) / TURN;
    },
  };
}
