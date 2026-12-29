import * as THREE from 'three';
import { WEATHER } from '../config.js';
import { createRng } from '../core/rng.js';
import { NIGHT_GLSL, shared, SHARED_GLSL } from './shader-kit.js';

const { most, least, area, speed, slant, length, splash } = WEATHER.rain;
const FALL = new THREE.Vector3(slant, -1, slant * 0.4).normalize();
const wrap = (v) => v - Math.floor(v);

/**
 * Falling rain: short lines in a box around the camera that repeats in every direction, so the drops stand still in
 * the world while the camera moves through them. They end at what lies below them (see cover.js) and splash there. The
 * graphics chip moves them; one draw call for the drops and one for the splashes, none when it is dry.
 * @param {ReturnType<typeof import('./cover.js').createCover>} cover
 */
export function createRain(scene, cover) {
  const rng = createRng('rain');
  const seeds = new Float32Array(most * 2 * 3);
  const ends = new Float32Array(most * 2);
  for (let i = 0; i < most; i++) {
    for (let k = 0; k < 3; k++) seeds[i * 6 + k] = seeds[i * 6 + 3 + k] = rng.next();
    ends[i * 2 + 1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute('end', new THREE.BufferAttribute(ends, 1));
  const offset = new THREE.Vector3();
  const strength = { value: 0 };
  const shelter = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { offset: { value: offset }, strength, shelter, ...cover.uniforms, uNight: shared.uNight, uHorizon: shared.uHorizon, uGrade: shared.uGrade },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float end;
      uniform vec3 offset;
      uniform float shelter;
      varying float vFade;
      ${cover.glsl}
      void main() {
        const vec3 box = vec3(${area.map((v) => v.toFixed(1)).join(', ')});
        vec3 p = (fract(position + offset) - 0.5) * box;
        float away = length(p.xz);
        vFade = smoothstep(shelter, shelter + 1.2, away) * smoothstep(0.5, 0.36, away / box.x) * (1.0 - end);
        vec3 there = cameraPosition + p;
        if (there.y < coverAt(there.xz)) vFade = 0.0;
        p -= vec3(${[FALL.x, FALL.y, FALL.z].map((v) => v.toFixed(4)).join(', ')}) * ${length.toFixed(2)} * end;
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + p, 1.0);
      }`,
    fragmentShader: `
      varying float vFade;
      uniform float strength, uNight;
      uniform vec3 uHorizon;
      void main() {
        vec3 drop = uHorizon * 1.25 + mix(vec3(0.06), vec3(0.16, 0.13, 0.1), uNight);
        gl_FragColor = vec4(drop, vFade * strength);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const drops = new THREE.LineSegments(geometry, material);
  drops.frustumCulled = false;
  drops.visible = false;
  drops.renderOrder = 55;
  scene.add(drops);
  const splashes = createSplashes(scene, cover);
  let share = 1;
  let time = 0;

  return {
    /** @param {number} life share of small things drawn on this level */
    setShare(life) {
      share = Math.max(least / most, life);
      splashes.setShare(life);
    },
    /** @param {number} rain 0 to 1 @param {number} metres kept dry around the camera, inside a car */
    update(dt, rain, camera, metres, pixelHeight) {
      splashes.update(rain, pixelHeight);
      drops.visible = rain > 0.02;
      if (!drops.visible) return;
      time += dt;
      const { x, y, z } = camera.position;
      offset.set(
        wrap((FALL.x * speed * time - x) / area[0]),
        wrap((FALL.y * speed * time - y) / area[1]),
        wrap((FALL.z * speed * time - z) / area[2]),
      );
      strength.value = 0.22 + 0.3 * rain;
      shelter.value = metres;
      geometry.setDrawRange(0, Math.round(most * share * Math.min(1, 0.25 + rain * 0.75)) * 2);
    },
  };
}

/** Where drops land: each splash lives for a moment, then its point starts again at another place near the camera. */
function createSplashes(scene, cover) {
  const rng = createRng('splashes');
  const seeds = Float32Array.from({ length: splash.most * 3 }, () => rng.next());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const height = { value: 720 };
  const strength = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { height, strength, ...cover.uniforms, ...shared },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float height, strength;
      ${SHARED_GLSL}
      ${NIGHT_GLSL}
      ${cover.glsl}
      varying vec4 vColor;
      varying float vAge;
      void main() {
        float turn = uTime * ${(1 / splash.lasts).toFixed(3)} + position.z * 31.0;
        vAge = fract(turn);
        float round = mod(floor(turn), 512.0);
        vec2 spot = vec2(hash1(position.xy * 91.0 + round), hash1(position.yx * 57.0 + round * 1.7));
        vec2 at = cameraPosition.xz + (fract(spot - cameraPosition.xz / ${splash.span.toFixed(1)}) - 0.5) * ${splash.span.toFixed(1)};
        float ground = coverAt(at);
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 1.0;
        vColor = vec4(0.0);
        if (uCoverArea.w < 0.5 || ground < -0.7) return;
        float size = ${splash.size.toFixed(2)} * (0.6 + 0.8 * position.x);
        vec3 p = vec3(at.x, ground + size * 0.42, at.y);
        vec4 view = viewMatrix * vec4(p, 1.0);
        if (view.z > -0.4) return;
        gl_Position = projectionMatrix * view;
        gl_PointSize = size * projectionMatrix[1][1] * height * 0.5 / -view.z;
        vec3 light = vec3(0.15 + 0.7 * uDaylight * (1.0 - 0.9 * uNight)) + nightLight(p, vec3(0.0, 1.0, 0.0)) * 0.7;
        vColor = vec4(light, strength * smoothstep(${(splash.span / 2).toFixed(1)}, ${(splash.span / 4).toFixed(1)}, -view.z) * min(1.0, gl_PointSize * 0.4));
      }`,
    fragmentShader: `
      varying vec4 vColor;
      varying float vAge;
      void main() {
        // A flat ring that spreads, and a few drops thrown up out of it.
        vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
        float ring = length(vec2(p.x, (p.y + 0.8) * 3.6));
        float shown = smoothstep(0.16, 0.0, abs(ring - vAge * 0.85)) * (1.0 - vAge) * 0.7;
        for (int i = -1; i <= 1; i++) {
          float side = float(i);
          vec2 drop = vec2(side * vAge * 0.75, -0.8 + (3.4 - abs(side)) * vAge - 3.6 * vAge * vAge);
          shown = max(shown, smoothstep(0.15, 0.04, length(p - drop)) * smoothstep(1.0, 0.7, vAge));
        }
        gl_FragColor = vec4(vColor.rgb, vColor.a * shown);
        if (gl_FragColor.a < 0.004) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 54;
  scene.add(points);
  let share = 1;
  return {
    setShare(life) {
      share = life;
    },
    update(rain, pixelHeight) {
      points.visible = rain > 0.02 && cover.uniforms.uCoverArea.value.w > 0;
      height.value = pixelHeight;
      strength.value = 0.35 + 0.35 * rain;
      geometry.setDrawRange(0, Math.round(splash.most * share * Math.min(1, 0.3 + 0.7 * rain)));
    },
  };
}
