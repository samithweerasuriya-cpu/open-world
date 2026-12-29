import * as THREE from 'three';
import { PARTICLES } from '../config.js';
import { shared, SHARED_GLSL, NIGHT_GLSL } from './shader-kit.js';

const { kinds, most } = PARTICLES;
const SHAPES = { puff: 0, streak: 1, flat: 2, glow: 3 };
const between = ([least, greatest]) => least + (greatest - least) * Math.random();
const SPECS = Object.fromEntries(Object.entries(kinds).map(([id, kind]) => [id, { ...kind, shape: SHAPES[kind.shape], rgb: new THREE.Color(kind.color) }]));

/**
 * Everything small that flies: one ring of points in one draw call, shared by all effects. A particle is written once
 * when it starts; the graphics chip moves it from there, so what is under way costs the processor nothing. The oldest
 * make room for new ones, and with none alive nothing is drawn.
 */
export function createParticles(scene) {
  const attribute = (width) => new THREE.BufferAttribute(new Float32Array(most * width), width).setUsage(THREE.DynamicDrawUsage);
  const start = attribute(4); // place, and when
  const move = attribute(4); // speed, and how long
  const look = attribute(4); // size at the start and at the end, strength, shape
  const tint = attribute(4); // colour, and a number of its own
  const pull = attribute(3); // downwards, held back by the air, height of the ground
  const parts = [start, move, look, tint, pull];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', start); // only so that three.js knows how many there are
  for (const [name, part] of Object.entries({ start, move, look, tint, pull })) geometry.setAttribute(name, part);
  geometry.setDrawRange(0, 0);
  for (let i = 0; i < most; i++) start.setW(i, -1e6);

  const height = { value: 720 };
  const material = new THREE.ShaderMaterial({
    uniforms: { height, ...shared },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 start, move, look, tint;
      attribute vec3 pull;
      uniform float height;
      ${SHARED_GLSL}
      ${NIGHT_GLSL}
      varying vec4 vColor;
      varying vec3 vShape; // shape, and which way it points
      void main() {
        float age = uTime - start.w;
        float at = age / move.w;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 1.0;
        vColor = vec4(0.0);
        vShape = vec3(look.w, 1.0, 0.0);
        if (at < 0.0 || at >= 1.0) return;
        float k = pull.y;
        float slowed = (1.0 - exp(-k * age)) / k;
        vec3 fall = vec3(0.0, -pull.x, 0.0);
        vec3 p = start.xyz + move.xyz * slowed + fall * (age - slowed) / k;
        vec3 v = move.xyz * exp(-k * age) + fall * slowed;
        if (look.w > 1.5 && look.w < 2.5) { // leaves and paper sail from side to side
          float swing = sin(age * 2.3 + tint.w * 40.0);
          p.xz += vec2(swing, cos(age * 1.7 + tint.w * 23.0)) * 0.35;
          p.y += max(0.0, sin(age * 1.9 + tint.w * 11.0)) * 0.5 * (1.0 - at);
        }
        float size = mix(look.x, look.y, sqrt(at));
        p.y = max(p.y, pull.z + (look.w < 0.5 ? size * 0.42 : 0.0)); // or the ground would cut a puff off
        vec4 view = viewMatrix * vec4(p, 1.0);
        float dist = -view.z;
        if (dist < 0.15) return;
        gl_Position = projectionMatrix * view;
        float unit = projectionMatrix[1][1] * height * 0.5 / dist;
        float strength = look.z * smoothstep(0.0, 0.06, at);
        if (look.w < 0.5) strength *= (1.0 - at) * smoothstep(0.4, 2.2, dist); // soft in front of the eye
        else strength *= smoothstep(1.0, 0.75, at);
        if (look.w > 0.5 && look.w < 1.5 || look.w > 2.5) { // drawn along its way
          vec2 along = (viewMatrix * vec4(v, 0.0)).xy;
          float fast = length(along);
          size = max(size, min(fast * 0.03, size * 14.0));
          vShape.yz = fast > 0.01 ? along / fast : vec2(0.0, 1.0);
        } else vShape.yz = vec2(age * (0.6 + tint.w * 2.4) + tint.w * 6.0, cos(age * (2.0 + 3.0 * tint.w)));
        gl_PointSize = min(size * unit, 0.45 * height);
        strength *= min(1.0, gl_PointSize * 0.7);
        vec3 light = look.w > 2.5 ? vec3(1.0) : vec3(0.18 + 0.82 * uDaylight * (1.0 - 0.85 * uNight)) + nightLight(p, vec3(0.0, 1.0, 0.0)) * 0.55;
        vColor = vec4(tint.rgb * light, strength);
      }`,
    fragmentShader: `
      varying vec4 vColor;
      varying vec3 vShape;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
        float shown;
        if (vShape.x < 0.5) shown = pow(max(0.0, 1.0 - dot(p, p)), 1.5);
        else if (vShape.x > 1.5 && vShape.x < 2.5) {
          float c = cos(vShape.y), s = sin(vShape.y);
          vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          q.y /= max(0.18, abs(vShape.z)); // turned over in the wind
          shown = step(abs(q.x), 0.62) * step(abs(q.y), 0.5 - 0.3 * q.x * q.x);
        } else {
          float across = abs(p.x * vShape.z - p.y * vShape.y);
          shown = smoothstep(0.16, 0.0, across) * smoothstep(1.0, 0.5, abs(dot(p, vShape.yz)));
        }
        gl_FragColor = vec4(vColor.rgb, vColor.a * shown);
        if (gl_FragColor.a < 0.004) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 56; // after the sky and the rain
  points.visible = false;
  scene.add(points);

  let room = most; // of this level
  let next = 0;
  let used = 0;
  let until = -1; // when the last one is gone
  return {
    points,
    /** How many could be in the air now. */
    get used() {
      return points.visible ? used : 0;
    },
    /** @param {number} share of all particles that this level keeps */
    setShare(share) {
      room = Math.max(1, Math.round(most * Math.min(1, share)));
      next = used = 0;
      for (let i = 0; i < most; i++) start.setW(i, -1e6);
      for (const part of parts) {
        part.clearUpdateRanges();
        part.needsUpdate = true;
      }
    },
    /**
     * @param {string} id one of PARTICLES.kinds
     * @param {number} strength how clearly it shows, 0 to 1 @param {number} [scale] of its size
     * @param {number} [ground] it falls no lower than this @param {THREE.Color} [color] instead of its own
     */
    emit(id, x, y, z, vx, vy, vz, strength, scale = 1, ground = -100, color = null) {
      const spec = SPECS[id];
      const now = shared.uTime.value;
      const life = between(spec.life);
      const i = next;
      next = (next + 1) % room;
      used = Math.max(used, i + 1);
      until = Math.max(until, now + life);
      const { r, g, b } = color ?? spec.rgb;
      start.setXYZW(i, x, y, z, now);
      move.setXYZW(i, vx, vy, vz, life);
      look.setXYZW(i, spec.size[0] * scale, spec.size[1] * scale, spec.strength * strength, spec.shape);
      tint.setXYZW(i, r, g, b, Math.random());
      pull.setXYZ(i, spec.falls, spec.air, ground);
      for (const part of parts) {
        part.addUpdateRange(i * part.itemSize, part.itemSize);
        part.needsUpdate = true;
      }
    },
    update(pixelHeight) {
      height.value = pixelHeight;
      points.visible = until > shared.uTime.value;
      if (!points.visible) next = used = 0;
      geometry.setDrawRange(0, used);
    },
  };
}
