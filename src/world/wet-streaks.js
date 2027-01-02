import * as THREE from 'three';
import { CITY_LIGHTS, PAVEMENT_HEIGHT, WET_STREAKS } from '../config.js';
import { createRng } from '../core/rng.js';
import { lampAt } from '../roads/junction-rules.js';
import { SHOP_UNITS } from './atlases.js';
import { shared } from './shader-kit.js';
import { bayCount, groundUnits, OPEN_SHOPS, wallPlane } from './shop-fronts.js';
import { housesOf, lineCovered } from './sight.js';

const SIGNAL_TINT = { red: [1, 0.07, 0.03], amber: [1, 0.48, 0.04], green: [0.05, 1, 0.47] };
const { range, sizes, powers, window: pane, near: NEAR, ease } = WET_STREAKS;
const CAR_GLOWS = CITY_LIGHTS.carGlows;

/** The same number as `hash1` in shader-kit.js, which decides there whether a shop has its light on. */
function hash1(x, y) {
  const fract = (v) => v - Math.floor(v);
  const [a, b, c] = [fract(x * 0.1031), fract(y * 0.1031), fract(x * 0.1031)];
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  return fract((a + b + 2 * d) * (c + d));
}

/** Shop windows with a light on at night: { x, y, z, sin, cos, half }, sin and cos pointing away from the wall. */
export function litWindows(plan) {
  const found = [];
  for (const chunk of plan.chunks.values()) for (const b of chunk.buildings ?? []) {
    const t = b.tiers[0];
    const style = createRng('look', b.x.toFixed(2), b.z.toFixed(2)).next() * 0.98;
    for (const side of b.fronts ?? []) {
      const { width, at } = wallPlane(b, t, side);
      const count = bayCount(width);
      groundUnits(b, t, side, count).forEach((unit, i) => {
        if (!OPEN_SHOPS.has(unit)) return;
        const seed = (style + i * 0.137) % 0.98;
        if (hash1(Math.floor(seed * 500 + 0.5), SHOP_UNITS[unit]) < pane.open) return;
        const s = ((i + 0.5) * width) / count - width / 2;
        const [x, y, z] = at(s, pane.height, 0.15);
        const [x1, , z1] = at(s, pane.height, 1.15);
        found.push({ x, y, z, sin: x1 - x, cos: z1 - z, half: (width / count) * pane.share });
      });
    }
  }
  return found;
}

/**
 * Lamps, signals, neon, lit shops and car lamps mirrored in a wet road: one pool of strips on the road plane, each from
 * where the light would be mirrored toward the camera and a little beyond it, as long as rough tarmac draws it.
 * They lie level with the pavement, so that a sign's strip is not cut off at the kerb.
 * A light shows only if nothing stands between it, its mirrored place and the eye: houses are checked here, cars hide a strip by depth.
 * Its broken edges stay fixed to the tarmac as we move.
 * @returns {(eye: THREE.Vector3, detail: number, place: object, tint: object, cars: number) => void}
 */
export function createWetStreaks(scene, plan, props, signs, lamps = []) {
  const lights = []; // { x, y, z, half, power, rgb, seen } and, where they shine one way only, sin and cos
  for (const chunk of plan.chunks.values()) {
    for (const p of chunk.props) if (p.type === 'signalLamps') {
      const [sin, cos] = [-Math.cos(p.yaw), Math.sin(p.yaw)];
      lights.push({ kind: 'signal', prop: p, x: p.x - Math.sin(p.yaw) * 4.4, y: 5, z: p.z - Math.cos(p.yaw) * 4.4, sin, cos, half: sizes.signal, power: powers.signal, rgb: null, seen: 0 });
    }
  }
  for (const s of signs) lights.push({ kind: 'sign', x: s.x, y: s.y, z: s.z, half: sizes.sign, power: powers.sign, rgb: s.glow, seen: 0 });
  for (const w of litWindows(plan)) lights.push({ kind: 'window', ...w, power: powers.window, rgb: pane.color, seen: 0 });
  const houses = housesOf(plan);
  const nearLights = [];
  const nearLamps = [];
  const nearHouses = [];
  const lampsSeen = new Map(); // lamp: how much of it shows
  const drawnAt = { x: Infinity, z: Infinity, lamps: 0 };

  const capacity = CAR_GLOWS + WET_STREAKS.most;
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
      varying vec2 vPoint, vDir;
      varying vec2 vShape;
      varying vec3 vHue;
      uniform float uWet;
      void main() {
        vec2 delta = source.xz - cameraPosition.xz;
        float dist = max(length(delta), 0.5);
        vDir = delta / dist;
        float eye = max(cameraPosition.y, 0.4);
        float mirrored = dist * eye / (eye + source.y); // metres from the eye to where the light is mirrored
        float angle = source.w / dist + 0.011;
        vShape = vec2(mirrored, angle);
        float away = position.y > 0.0 ? mirrored / ${WET_STREAKS.long.toFixed(2)} : min(mirrored / 0.55, dist * 0.99);
        vPoint = cameraPosition.xz + vDir * away + vec2(-vDir.y, vDir.x) * position.x * angle * 1.5 * away;
        float flatness = eye / mirrored;
        vHue = hue.rgb * hue.a * uWet * (0.4 + 0.6 * smoothstep(0.7, 0.12, flatness)) * (1.0 - smoothstep(${(range * 0.6).toFixed(1)}, ${range.toFixed(1)}, dist));
        gl_Position = projectionMatrix * viewMatrix * vec4(vPoint.x, ${(PAVEMENT_HEIGHT + 0.016).toFixed(3)}, vPoint.y, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uGrain, uNoise;
      varying vec2 vPoint, vDir;
      varying vec2 vShape;
      varying vec3 vHue;
      void main() {
        vec2 way = vPoint - cameraPosition.xz;
        float away = length(way);
        vec2 grit = texture2D(uGrain, vPoint * 0.41).rg;
        float patchiness = texture2D(uNoise, vPoint * 0.075).r;
        float side = (way.x * vDir.y - way.y * vDir.x) / (away * vShape.y);
        side += 0.75 * (grit.g - 0.5);
        float s = vShape.x / away - 1.0; // 0 where it is mirrored, above 0 nearer
        float along = s > 0.0 ? 1.0 - s / ${(WET_STREAKS.long - 1).toFixed(2)} : 1.0 + s / 0.45;
        along = clamp(along, 0.0, 1.0);
        float streak = exp(-2.6 * side * side) * along * along * (1.0 + 0.9 * smoothstep(0.75, 1.0, along));
        float broken = smoothstep(0.28, 0.72, grit.r * 0.62 + patchiness * 0.38);
        gl_FragColor = vec4(vHue * streak * (0.1 + 0.9 * broken), 0.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 58;
  scene.add(mesh);

  let count = 0;
  /** Is the light mirrored where the eye sees it, with no house in the way? */
  const clear = (eye, x, y, z) => {
    const share = y / (y + eye.y); // of the way from the light to the eye
    const mx = x + (eye.x - x) * share;
    const mz = z + (eye.z - z) * share;
    return !lineCovered(nearHouses, x, y, z, mx, 0, mz) && !lineCovered(nearHouses, mx, 0, mz, eye.x, eye.y, eye.z);
  };
  const add = (x, y, z, half, rgb, power) => {
    if (count >= capacity || power <= 0.002) return;
    source.setXYZW(count, x, y, z, half);
    hue.setXYZW(count++, rgb[0], rgb[1], rgb[2], power);
  };
  const within = (one, eye, far) => (one.x - eye.x) ** 2 + (one.z - eye.z) ** 2 < far * far;
  /** What is near enough to matter, looked up again only after a few metres. */
  const gather = (eye) => {
    Object.assign(drawnAt, { x: eye.x, z: eye.z, lamps: lamps.length });
    const far = range + NEAR;
    nearLights.length = nearLamps.length = nearHouses.length = 0;
    for (const one of lights) if (within(one, eye, far)) nearLights.push(one);
    for (const one of lamps) if (within(one, eye, far)) nearLamps.push(one);
    for (const one of lampsSeen.keys()) if (!within(one, eye, far)) lampsSeen.delete(one);
    for (const h of houses) if (h.x1 > eye.x - far && h.x0 < eye.x + far && h.z1 > eye.z - far && h.z0 < eye.z + far) nearHouses.push(h);
  };
  const fade = (from, to) => (Math.abs(to - from) < ease ? to : from + Math.sign(to - from) * ease);
  const carRgb = [0, 0, 0];

  return (eye, detail, place, tint, cars) => {
    mesh.visible = false;
    if (!detail || shared.uWet.value <= 0 || eye.y < 0.1 || eye.y > 40) return;
    // After a jump nothing fades in.
    const jumped = Math.abs(eye.x - drawnAt.x) + Math.abs(eye.z - drawnAt.z) > 30;
    if (jumped || Math.abs(eye.x - drawnAt.x) > NEAR || Math.abs(eye.z - drawnAt.z) > NEAR || lamps.length !== drawnAt.lamps) gather(eye);
    count = 0;
    const night = shared.uNight.value;
    for (let i = 0; i < cars; i++) {
      const [x, y, z] = [place.getX(i), Math.max(0.3, place.getY(i)), place.getZ(i)];
      if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > range * range || !clear(eye, x, y, z)) continue;
      carRgb[0] = tint.getX(i);
      carRgb[1] = tint.getY(i);
      carRgb[2] = tint.getZ(i);
      add(x, y, z, sizes.car, carRgb, powers.car);
    }
    for (const s of nearLights) {
      const [dx, dz] = [eye.x - s.x, eye.z - s.z];
      const gone = dx * dx + dz * dz > range * range || (s.kind !== 'signal' && night <= 0) || (s.prop && props.isKnockedOver(s.prop));
      const face = gone ? 0 : s.sin === undefined ? 1 : Math.min(1, (dx * s.sin + dz * s.cos) / Math.max(1, Math.sqrt(dx * dx + dz * dz)) * 1.6);
      const to = face > 0 && clear(eye, s.x, s.y, s.z) ? 1 : 0;
      s.seen = jumped ? to : fade(s.seen, to);
      if (gone || face <= 0 || s.seen <= 0) continue;
      let { rgb } = s;
      if (s.prop) rgb = SIGNAL_TINT[lampAt((shared.uSignals.value + (s.prop.scale >= 0.999 ? 0.5 : 0)) % 1)];
      add(s.x, s.y, s.z, s.half * (s.kind === 'window' ? face : 1), rgb, s.power * face * s.seen * (s.prop ? 1 : night));
    }
    if (night > 0) for (const l of nearLamps) {
      if (!within(l, eye, range) || props.isKnockedOver(l.prop)) continue;
      const to = clear(eye, l.x, l.y, l.z) ? 1 : 0;
      const seen = jumped ? to : fade(lampsSeen.get(l) ?? to, to);
      lampsSeen.set(l, seen);
      if (seen > 0) add(l.x, l.y, l.z, sizes.lamp, CITY_LIGHTS.lamp.color, powers.lamp * night * seen);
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
