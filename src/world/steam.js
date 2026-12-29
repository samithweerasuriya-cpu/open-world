import * as THREE from 'three';
import { shared } from './shader-kit.js';

const VENTS = 8;
const PUFFS = 14;
const RANGE = 95;

/** Drifting steam over the street vents closest to the camera. One draw call. */
export function createSteam(scene, vents) {
  const count = VENTS * PUFFS;
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const look = new THREE.BufferAttribute(new Float32Array(count * 2), 2); // size, opacity
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('look', look);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { height: { value: 720 }, uNight: shared.uNight, uGrade: shared.uGrade },
    vertexShader: `
      attribute vec2 look;
      uniform float height;
      varying float opacity;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = look.x * projectionMatrix[1][1] * height * 0.5 / max(0.5, -view.z);
        opacity = look.y * smoothstep(0.6, 3.0, -view.z);
      }`,
    fragmentShader: `
      varying float opacity;
      uniform float uNight;
      void main() {
        float soft = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(mix(vec3(0.62, 0.64, 0.66), vec3(0.2, 0.17, 0.14), uNight), soft * opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let time = 0;
  let sinceSort = 1;
  const near = [];

  return {
    update(dt, camera, pixelHeight) {
      time += dt;
      sinceSort += dt;
      material.uniforms.height.value = pixelHeight;
      if (sinceSort > 0.5) {
        sinceSort = 0;
        near.length = 0;
        for (const vent of vents) {
          const distance = Math.hypot(vent.x - camera.x, vent.z - camera.z);
          if (distance < RANGE) near.push({ vent, distance });
        }
        near.sort((a, b) => a.distance - b.distance);
        near.length = Math.min(near.length, VENTS);
      }
      let i = 0;
      for (const { vent, distance } of near) {
        const fade = 1 - distance / RANGE;
        for (let k = 0; k < PUFFS; k++, i++) {
          const age = (time * 0.21 + k / PUFFS + vent.phase) % 1;
          const sway = Math.sin(time * 0.7 + k * 1.9 + vent.phase * 9) * 0.35;
          position.setXYZ(i, vent.x + age * 1.5 + sway * age, 0.15 + age * 4.2, vent.z + sway * age * 1.4);
          look.setXY(i, 0.7 + age * 2.6, fade * 0.42 * Math.min(1, age * 7) * (1 - age));
        }
      }
      geometry.setDrawRange(0, i);
      position.needsUpdate = true;
      look.needsUpdate = true;
    },
  };
}
