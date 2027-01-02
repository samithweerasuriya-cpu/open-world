import * as THREE from 'three';
import { CITY_LIGHTS } from '../config.js';
import { lampAt } from '../roads/junction-rules.js';
import { shared } from './shader-kit.js';
import { doorLamps } from './shop-fronts.js';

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
  const reflections = createWetGlints(scene, plan, props, signs);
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
      reflections(camera.position, detail, place, tint, car);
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

const SIGNAL_TINT = { red: [1, 0.07, 0.03], amber: [1, 0.48, 0.04], green: [0.05, 1, 0.47] };
const GLINT_RANGE = 62;

/** One pool of strips on the road plane. The pavement and cars occlude
 * them by depth. Their broken edges stay fixed to the tarmac as we move. */
export function createWetGlints(scene, plan, props, signs) {
  const signals = [];
  for (const chunk of plan.chunks.values()) {
    for (const p of chunk.props) if (p.type === 'signalLamps') {
      const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
      signals.push({ p, x: p.x - sin * 4.4, z: p.z - cos * 4.4, sin, cos });
    }
  }
  const capacity = CAR_GLOWS + signals.length + signs.length;
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(2, 2);
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.attributes.position);
  const attribute = (key) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    geometry.setAttribute(key, a.setUsage(THREE.DynamicDrawUsage));
    return a;
  };
  const source = attribute('source'), hue = attribute('hue');
  const material = new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec4 source, hue;
      varying vec2 vPoint, vStrip;
      varying vec3 vHue;
      uniform float uWet;
      void main() {
        vec2 delta = cameraPosition.xz - source.xz;
        float dist = max(length(delta), 0.01);
        vec2 dir = delta / dist;
        float share = source.y / (source.y + max(cameraPosition.y, 0.5));
        float reach = min(10.0, dist * share * 1.5);
        vStrip = position.xy;
        vPoint = source.xz + dir * reach * (0.55 + 0.5 * position.y)
          + vec2(-dir.y, dir.x) * source.w * position.x;
        vHue = hue.rgb * hue.a * uWet * (1.0 - smoothstep(32.0, ${GLINT_RANGE.toFixed(1)}, dist));
        gl_Position = projectionMatrix * viewMatrix * vec4(vPoint.x, 0.009, vPoint.y, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uCityLight, uGrain, uNoise;
      uniform vec3 uCityArea;
      varying vec2 vPoint, vStrip;
      varying vec3 vHue;
      void main() {
        float lamp = texture2D(uCityLight, (vPoint - uCityArea.xy) * uCityArea.z).r;
        vec2 grit = texture2D(uGrain, vPoint * 0.41).rg;
        float patchiness = texture2D(uNoise, vPoint * 0.075).r;
        float w = abs(vStrip.x + 0.55 * (grit.g - 0.5));
        float streak = (1.0 - smoothstep(0.0, 0.72, w)) * (1.0 - vStrip.y * vStrip.y);
        float broken = smoothstep(0.31, 0.74, grit.r * 0.7 + patchiness * 0.3);
        gl_FragColor = vec4(vHue * streak * broken * (0.92 - 0.55 * lamp), 0.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 58;
  scene.add(mesh);
  let count = 0;
  const add = (x, y, z, width, r, g, b, power) => {
    source.setXYZW(count, x, y, z, width);
    hue.setXYZW(count++, r, g, b, power);
  };
  return (eye, detail, place, tint, cars) => {
    mesh.visible = false;
    if (!detail || shared.uWet.value <= 0 || eye.y < 0.1 || eye.y > 40) return;
    count = 0;
    for (let i = 0; i < cars; i++) {
      const x = place.getX(i), z = place.getZ(i);
      if ((x - eye.x) ** 2 + (z - eye.z) ** 2 < GLINT_RANGE ** 2) {
        add(x, Math.max(0.3, place.getY(i)), z, 0.64, tint.getX(i), tint.getY(i), tint.getZ(i), 0.57);
      }
    }
    for (const s of signals) {
      const dx = eye.x - s.x, dz = eye.z - s.z;
      if (dx * dx + dz * dz > GLINT_RANGE ** 2 || props.isKnockedOver(s.p)) continue;
      const face = (dz * s.sin - dx * s.cos) / Math.max(1, Math.sqrt(dx * dx + dz * dz));
      if (face <= 0) continue;
      const phase = (shared.uSignals.value + (s.p.scale >= 0.999 ? 0.5 : 0)) % 1;
      const rgb = SIGNAL_TINT[lampAt(phase)];
      add(s.x, 5, s.z, 0.85, rgb[0], rgb[1], rgb[2], face * 0.42);
    }
    for (const s of signs) {
      if ((eye.x - s.x) ** 2 + (eye.z - s.z) ** 2 > GLINT_RANGE ** 2) continue;
      add(s.x, s.y, s.z, 1.45, s.glow[0], s.glow[1], s.glow[2], shared.uNight.value * 1.35);
    }
    if (!count) return;
    for (const a of [source, hue]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * 4);
      a.needsUpdate = true;
    }
    geometry.instanceCount = count;
    mesh.visible = true;
  };
}
