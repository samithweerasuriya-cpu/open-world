import * as THREE from 'three';
import { CITY_LIGHTS } from '../config.js';
import { shared } from './shader-kit.js';
import { doorLamps } from './shop-fronts.js';
import { createWetStreaks } from './wet-streaks.js';

const { size, span, lamp, door, step, glows } = CITY_LIGHTS;
const TEXEL = span / size;
const HALF = span / 2;
const FULL = 127; // a light of 1 in the picture; twice as much still fits
const CAR_GLOWS = CITY_LIGHTS.carGlows;
/** Light on the ground by the square of the distance to the lamp's foot, 1 at its radius. Looked up, as it is needed often. */
const POOL = Float32Array.from({ length: 512 }, (_, i) => {
  const d2 = i / 512;
  return (1 - d2) ** 2 * (1 + (d2 * lamp.radius ** 2) / lamp.spread ** 2) ** -1.5;
});

/**
 * Light at night without a single light source: street lamps paint their pools into a small picture of the ground
 * seen from above, which every material reads (`cityLight` in shader-kit.js), and each lamp shows as a glowing
 * point, drawn all at once. The car's beam is worked out in the same place.
 * @param {{ x: number, y: number, z: number, glow: number[], wide: number }[]} [signs] neon, which only glows
 */
export function createCityLights(scene, plan, props, signs = []) {
  const lamps = []; // { x, y, z, prop }: under each lamp's head
  const doors = []; // { x, y, z }: over front doors
  for (const chunk of plan.chunks.values()) {
    for (const building of chunk.buildings) doors.push(...doorLamps(building, door));
    for (const prop of chunk.props) {
      if (prop.type !== 'lamp') continue;
      const arm = lamp.arm * prop.scale;
      lamps.push({ x: prop.x - Math.sin(prop.yaw) * arm, y: prop.y + lamp.height * prop.scale, z: prop.z - Math.cos(prop.yaw) * arm, prop });
    }
  }

  const streaks = createWetStreaks(scene, plan, props, signs, lamps);

  const data = new Uint8Array(size * size);
  const picture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  picture.magFilter = picture.minFilter = THREE.LinearFilter;
  picture.needsUpdate = true;
  shared.uCityLight.value = picture;
  const sum = new Float32Array(size * size);

  const capacity = glows + CAR_GLOWS;
  const attribute = (width) => {
    const made = new THREE.BufferAttribute(new Float32Array(capacity * width), width);
    made.setUsage(THREE.DynamicDrawUsage);
    return made;
  };
  const place = attribute(3);
  const tint = attribute(3);
  const wide = attribute(1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', place);
  geometry.setAttribute('tint', tint);
  geometry.setAttribute('wide', wide);
  const height = { value: 720 };
  const material = new THREE.ShaderMaterial({
    uniforms: { height, uHaze: { value: 380 }, uGrade: shared.uGrade },
    transparent: true,
    depthWrite: false,
    // Adds light and leaves alpha alone, which ultra keeps for its reflections.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 tint;
      attribute float wide;
      uniform float height, uHaze;
      varying vec3 vTint;
      void main() {
        vec4 view = viewMatrix * vec4(position, 1.0);
        float dist = length(view.xyz);
        view.xyz *= 1.0 - min(0.5, 0.45 / dist); // in front of the lamp's own housing
        gl_Position = projectionMatrix * view;
        float wanted = wide * projectionMatrix[1][1] * height * 0.5 / max(0.5, dist);
        gl_PointSize = clamp(wanted, 3.0, 0.3 * height);
        vTint = tint * min(1.0, wanted * wanted / 9.0 + 0.25) * smoothstep(1.0, 0.55, dist / uHaze);
        if (vTint.r + vTint.g + vTint.b < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float soft = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vTint * (soft * soft * soft * 0.55 + smoothstep(0.2, 0.08, d) * 1.6), 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 60; // after the sky, which is drawn over whatever shows no depth
  points.visible = false;
  scene.add(points);

  const drawnAt = { x: Infinity, z: Infinity };
  let count = 0; // lamps shown; in the buffers they follow the car's own glows
  let changes = 0; // as `props.lampChanges` was when last drawn

  /** Paint one pool of light into the picture, whose corner is at x0, z0. */
  const paint = (lx, lz, x0, z0, radius, strength) => {
    const ci = (lx - x0) / TEXEL - 0.5;
    const cj = (lz - z0) / TEXEL - 0.5;
    const reach = radius / TEXEL;
    for (let j = Math.max(0, Math.ceil(cj - reach)); j <= Math.min(size - 1, cj + reach); j++) {
      for (let i = Math.max(0, Math.ceil(ci - reach)); i <= Math.min(size - 1, ci + reach); i++) {
        const d2 = ((i - ci) ** 2 + (j - cj) ** 2) * TEXEL * TEXEL;
        if (d2 < radius ** 2) sum[j * size + i] += strength * POOL[Math.floor((d2 / radius ** 2) * POOL.length)];
      }
    }
  };
  const draw = (x, z) => {
    drawnAt.x = Math.round(x / TEXEL) * TEXEL;
    drawnAt.z = Math.round(z / TEXEL) * TEXEL;
    const x0 = drawnAt.x - HALF;
    const z0 = drawnAt.z - HALF;
    shared.uCityArea.value.set(x0, z0, 1 / span);
    sum.fill(0);
    count = 0;
    for (const { x: lx, y: ly, z: lz, prop } of lamps) {
      const far = Math.max(Math.abs(lx - x), Math.abs(lz - z));
      if (far > CITY_LIGHTS.seen || props.isKnockedOver(prop)) continue;
      if (count < glows) {
        const at = CAR_GLOWS + count;
        place.setXYZ(at, lx, ly, lz);
        tint.setXYZ(at, lamp.color[0], lamp.color[1], lamp.color[2]);
        wide.setX(at, lamp.glow);
        count += 1;
      }
      if (far > HALF + lamp.radius) continue;
      paint(lx, lz, x0, z0, lamp.radius, 1);
    }
    for (const sign of signs) {
      if (count >= glows || Math.max(Math.abs(sign.x - x), Math.abs(sign.z - z)) > CITY_LIGHTS.seen) continue;
      const at = CAR_GLOWS + count++;
      place.setXYZ(at, sign.x, sign.y, sign.z);
      tint.setXYZ(at, ...sign.glow);
      wide.setX(at, sign.wide);
    }
    for (const one of doors) {
      const far = Math.max(Math.abs(one.x - x), Math.abs(one.z - z));
      if (far > HALF + door.radius) continue;
      paint(one.x, one.z, x0, z0, door.radius, door.strength);
      if (count >= glows || far > door.seen) continue;
      const at = CAR_GLOWS + count++;
      place.setXYZ(at, one.x, one.y, one.z);
      tint.setXYZ(at, ...door.color);
      wide.setX(at, door.glow);
    }
    for (let i = 0; i < sum.length; i++) data[i] = Math.min(2, sum[i]) * FULL;
    picture.needsUpdate = true;
    for (const made of [place, tint, wide]) {
      made.clearUpdateRanges();
      made.needsUpdate = true;
    }
  };

  let car = 0; // glows of cars
  let hadCar = 0;
  return {
    lamps,
    addLamps(places) {
      for (const prop of places) if (prop.type === 'lamp') {
        const arm = lamp.arm * prop.scale;
        lamps.push({ x: prop.x - Math.sin(prop.yaw) * arm, y: prop.y + lamp.height * prop.scale, z: prop.z - Math.cos(prop.yaw) * arm, prop });
      }
    },
    doors,
    picture,
    get glowCount() {
      return count;
    },
    /** A glow at one of the car's lamps, for this frame only. Colours are 0 to 1 and more. */
    addCarGlow(x, y, z, r, g, b, metres) {
      if (car >= CAR_GLOWS) return;
      const at = car++;
      place.setXYZ(at, x, y, z);
      tint.setXYZ(at, r, g, b);
      wide.setX(at, metres);
    },
    update(camera, pixelHeight, detail = 0) {
      streaks(camera.position, detail, place, tint, car);
      height.value = pixelHeight;
      material.uniforms.uHaze.value = scene.fog.far;
      const on = shared.uNight.value > 0;
      const { x, z } = camera.position;
      if (on && (changes !== props.lampChanges || Math.abs(x - drawnAt.x) > step || Math.abs(z - drawnAt.z) > step)) {
        changes = props.lampChanges;
        draw(x, z);
      } else if (car || hadCar) for (const made of [place, tint, wide]) {
        made.addUpdateRange(0, Math.max(car, hadCar) * made.itemSize);
        made.needsUpdate = true;
      }
      for (let i = car; i < hadCar; i++) tint.setXYZ(i, 0, 0, 0);
      hadCar = car;
      points.visible = on || car > 0;
      geometry.setDrawRange(0, CAR_GLOWS + (on ? count : 0));
      car = 0;
    },
  };
}
