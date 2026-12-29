import * as THREE from 'three';
import { CITY_LIGHTS, LAMP_CONES } from '../config.js';
import { shared } from './shader-kit.js';

const { lamp } = CITY_LIGHTS;
const { most, seen, step, width, beam } = LAMP_CONES;
const SIDES = 14;

/** An open cone of height 1 below the origin, with a radius of 1 at the bottom. */
function coneGeometry() {
  const position = [];
  const index = [];
  for (let i = 0; i <= SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2;
    for (const [r, y] of [[0.07, 0], [1, -1]]) position.push(Math.cos(a) * r, y, Math.sin(a) * r);
    if (i < SIDES) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Light that shows in the air at night, in fog and rain: a cone under each street lamp nearby and two before the
 * player's car. One draw call and no light source; none by day or in clear air.
 */
export function createLampCones(scene, lamps, props) {
  const capacity = most + 2;
  const geometry = coneGeometry();
  const attribute = (name, size) => {
    const made = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, made);
    return made;
  };
  const place = attribute('place', 4); // the lamp, and how wide the cone gets
  const way = attribute('way', 4); // to the other end, and strength
  const tint = attribute('tint', 3);
  const strength = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { strength, uGrade: shared.uGrade, uTime: shared.uTime, uNoise: shared.uNoise },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, // as the glows in city-lights.js
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec4 place, way;
      attribute vec3 tint;
      varying vec3 vTint, vAt;
      varying float vDown, vEdge;
      void main() {
        vec3 along = normalize(way.xyz);
        vec3 right = normalize(cross(along, abs(along.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(right, along);
        vec3 round = right * position.x + up * position.z;
        vec3 p = place.xyz - way.xyz * position.y + round * place.w;
        vec3 n = normalize(round / max(length(position.xz), 0.001));
        vec3 eye = p - cameraPosition;
        float dist = length(eye);
        // Seen from the side the light is as deep as the cone is wide there; along its edge there is none.
        vec3 across = eye / dist - along * dot(eye / dist, along);
        vEdge = abs(dot(n, across)) / max(length(across), 0.25);
        vDown = -position.y;
        vAt = p;
        vTint = tint * way.w * smoothstep(${seen.toFixed(1)}, ${(seen * 0.6).toFixed(1)}, dist) * smoothstep(0.5, 4.0, dist);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float strength, uTime;
      uniform sampler2D uNoise;
      varying vec3 vTint, vAt;
      varying float vDown, vEdge;
      void main() {
        float drift = 0.7 + 0.6 * texture2D(uNoise, vAt.xz * 0.05 + vec2(uTime * 0.01, vAt.y * 0.04)).r;
        float far = 1.0 - vDown;
        gl_FragColor = vec4(vTint * strength * vEdge * vEdge * far * far * drift, 1.0);
      }`,
  });
  const cones = new THREE.Mesh(geometry, material);
  cones.frustumCulled = false;
  cones.visible = false;
  cones.renderOrder = 58;
  scene.add(cones);

  let allowed = true;
  let count = 0;
  let changes = -1;
  const at = { x: Infinity, z: Infinity };
  const near = [];
  const collect = (x, z) => {
    Object.assign(at, { x, z });
    near.length = 0;
    for (const one of lamps) if (Math.hypot(one.x - x, one.z - z) < seen + step && !props.isKnockedOver(one.prop)) near.push(one);
    near.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    count = Math.min(most, near.length);
    for (let i = 0; i < count; i++) {
      const { x: lx, y, z: lz } = near[i];
      place.setXYZW(i + 2, lx, y - 0.1, lz, width * lamp.height);
      way.setXYZW(i + 2, 0, -lamp.height, 0, 1);
      tint.setXYZ(i + 2, lamp.light[0], lamp.light[1], lamp.light[2]);
    }
    for (const part of [place, way, tint]) {
      part.clearUpdateRanges();
      part.needsUpdate = true;
    }
  };
  return {
    mesh: cones,
    setOn(on) {
      allowed = on;
    },
    /** @param {number} air 0 to 1: how much fog and rain there is to light up */
    update(camera, air) {
      const night = shared.uNight.value;
      cones.visible = allowed && night > 0.05 && air > 0.05;
      if (!cones.visible) return;
      const { x, z } = camera.position;
      strength.value = LAMP_CONES.strength * night * air;
      const moved = changes !== props.lampChanges || Math.abs(x - at.x) > step || Math.abs(z - at.z) > step;
      if (moved) {
        changes = props.lampChanges;
        collect(x, z);
      }
      const { value: lit } = shared.uBeam;
      const { value: dir } = shared.uBeamDir;
      for (let i = 0; i < 2; i++) {
        const side = (i * 2 - 1) * beam.apart;
        place.setXYZW(i, lit.x - dir.z * side, lit.y, lit.z + dir.x * side, beam.width);
        way.setXYZW(i, dir.x * beam.length, dir.y * beam.length, dir.z * beam.length, lit.w * beam.strength);
        tint.setXYZ(i, CITY_LIGHTS.beam.light[0], CITY_LIGHTS.beam.light[1], CITY_LIGHTS.beam.light[2]);
      }
      for (const part of [place, way, tint]) {
        if (!moved) part.addUpdateRange(0, 2 * part.itemSize); // else all of it goes to the graphics chip
        part.needsUpdate = true;
      }
      geometry.instanceCount = count + 2;
    },
  };
}
