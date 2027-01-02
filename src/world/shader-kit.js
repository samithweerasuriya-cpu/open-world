import * as THREE from 'three';
import { createRng } from '../core/rng.js';
import { CITY_LIGHTS } from '../config.js';
import { PHOTO_GLSL } from './photo-surfaces.js';
import { STREET_GLSL } from './street-picture.js';

/** Uniforms every world shader shares. atmosphere.js owns the sky values. */
export const shared = {
  uTime: { value: 0 },
  uSignals: { value: 0 }, // where the traffic lights are in their cycle, 0 to 1
  uNoise: { value: null },
  uGrain: { value: null },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSkinLight: { value: 0 },
  uGlint: { value: 0 }, // a low sun in a clear sky: panes and water flash where they face it
  uAir: { value: new THREE.Vector2() }, // horizontal sun direction scaled by visibility
  uSunColor: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uCloudLight: { value: new THREE.Color() },
  uCloudDark: { value: new THREE.Color() },
  uCover: { value: 0.7 },
  uDaylight: { value: 1 },
  uNight: { value: 0 }, // 0 by day, 1 when every lamp is on
  uWet: { value: 0 }, // how wet the ground is
  uRain: { value: 0 }, // how hard it rains
  uFlash: { value: 0 }, // lightning, read by the sky only
  uMist: { value: 0 }, // haze that hides the sky too
  uWindows: { value: 0.13 }, // share of windows with a light behind them
  uCityLight: { value: null }, // see city-lights.js
  uCityArea: { value: new THREE.Vector3() }, // corner of that picture, and its size upside down
  uBeam: { value: new THREE.Vector4() }, // the headlamps of the player's car: place and strength
  uBeamDir: { value: new THREE.Vector3(0, 0, -1) },
  uStreet: { value: null }, // see street-picture.js
  uGrade: { value: new THREE.Vector3(1, 1, 0.1) }, // see tone-curve.js
};

// Added in display space, after the same tone curve on the sky and the fog.
export const AIR_GLSL = /* glsl */ `
uniform vec2 uAir;
vec3 airTint(vec3 ray) {
  return vec3(0.095, 0.027, -0.084) * dot(ray.xz, uAir);
}`;

// The animated view-space normal is available after skinning.
export const SKIN_GLSL = /* glsl */ `
  uniform float uSkinLight;
  vec3 skinRim(vec3 view, vec3 n, float ear) {
    float back = max(dot(-view, mat3(viewMatrix) * uSunDir), 0.0);
    float edge = 1.0 - abs(dot(n, view));
    return vec3(0.24, 0.055, 0.018) * uSkinLight * back * (edge * edge + ear * 0.5);
  }
`;

export const SHARED_GLSL = /* glsl */ `
uniform float uTime;
uniform sampler2D uNoise;
uniform sampler2D uGrain;
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uCloudLight, uCloudDark;
uniform float uCover, uDaylight, uNight, uWindows, uWet, uRain, uMist, uGlint;
float hash1(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
#ifdef DETAIL
  #if DETAIL > 0
    #define STREET_PICTURE
    ${STREET_GLSL}
  #endif
#endif
/** What a shiny surface sees: sky above, the darker city near the horizon. */
vec3 envColor(vec3 d) {
#ifdef STREET_PICTURE
  vec4 street = streetLight(d);
  return street.rgb + uSunColor * 0.25 * pow(max(dot(d, uSunDir), 0.0), 10.0) * street.a;
#else
  float up = max(d.y, 0.0);
  vec3 sky = mix(uHorizon, uZenith, sqrt(up));
  vec2 p = d.xz / (up + 0.18);
  float cloud = texture2D(uNoise, p * 0.09 + uTime * 0.0012).r;
  sky = mix(sky, mix(uCloudDark, uCloudLight, cloud), 0.75 * uCover);
  sky += uSunColor * 0.25 * pow(max(dot(d, uSunDir), 0.0), 10.0);
  return mix(uHorizon * 0.22, sky, smoothstep(0.02, 0.42, d.y));
#endif
}
`;

const vec3 = (values) => `vec3(${values.map((v) => v.toFixed(3)).join(', ')})`;
const { lamp, beam } = CITY_LIGHTS;
/** Light from street lamps and the player's headlamps. By day it costs one comparison. */
export const NIGHT_GLSL = `
uniform sampler2D uCityLight;
uniform vec3 uCityArea, uBeamDir;
uniform vec4 uBeam;
vec3 nightLight(vec3 at, vec3 n) {
  // Read a little in front of a wall: its own side of the street counts, not the one behind it.
  vec2 spot = (at.xz + n.xz * 2.0 - uCityArea.xy) * uCityArea.z;
  float pool = texture2D(uCityLight, spot).r * 2.0;
  vec2 rim = abs(spot - 0.5);
  // The tall yard lamps reach the hoist. Keep the ordinary cutoff elsewhere.
  vec2 yard = abs(at.xz - vec2(1310.0, -378.0));
  float height = at.y - 6.8 * (1.0 - smoothstep(16.0, 24.0, max(yard.x, yard.y)));
  pool *= smoothstep(0.5, 0.44, max(rim.x, rim.y)) * smoothstep(${(lamp.height + 1.5).toFixed(1)}, ${(lamp.height - 3).toFixed(1)}, height);
  vec3 light = ${vec3(lamp.light)} * pool * (0.38 + 0.62 * max(n.y, 0.0)) * uNight;
  if (uBeam.w > 0.0) {
    vec3 ray = at - uBeam.xyz;
    float dist = length(ray);
    ray /= max(dist, 0.01);
    float aim = dot(ray, uBeamDir);
    float cone = smoothstep(0.86, 0.985, aim) * 0.8 + smoothstep(0.55, 0.95, aim) * 0.2;
    float facing = 0.4 + 0.6 * clamp(-dot(ray, n) * 3.0, 0.0, 1.0);
    light += ${vec3(beam.light)} * uBeam.w * cone * facing * smoothstep(${beam.reach.toFixed(1)}, 4.0, dist) / (1.0 + dist * dist * 0.0025);
  }
  return light;
}
/** Street lamps mirrored in wet ground: where a ray from it reaches the height of the lamps, there is one or not. */
vec3 lampMirror(vec3 at, vec3 ray, float spread) {
  float up = max(ray.y, 0.03);
  vec2 spot = (at.xz + ray.xz * (${lamp.height.toFixed(1)} - at.y) / up - uCityArea.xy) * uCityArea.z;
  float near = min(1.0, texture2D(uCityLight, spot).r * 2.0);
  vec2 rim = step(abs(spot - 0.5), vec2(0.5));
  near = mix(near * near, near, 0.6 * spread);
  return ${vec3(lamp.mirror)} * near * near * uNight * rim.x * rim.y;
}
`;

/**
 * MIRROR(x) says how much of envColor a surface shows. Only with MIRRORS defined, on ultra, does an
 * opaque material leave 1 - x in alpha for render/last-pass.js: on the page itself, alpha would let the
 * page show through. Whatever is drawn over it by normal blending then covers its share by the right amount.
 */
const MIRROR_GLSL = `
#ifdef MIRRORS
  float mirrorShare = 0.0;
  #define MIRROR(x) mirrorShare = x;
#else
  #define MIRROR(x)
#endif
`;
const MIRROR_ALPHA_GLSL = `
#if defined(MIRRORS) && defined(OPAQUE)
  gl_FragColor.a = 1.0 - clamp(mirrorShare, 0.0, 1.0);
#endif
`;

/**
 * Extend a built-in material. Bodies run where noted, with vWorld and vWorldNormal ready.
 * @param {THREE.Material} material
 * @param {{ key: string, uniforms?: object, vertexHead?: string, vertexBody?: string,
 *   fragmentHead?: string, color?: string, normal?: string, photos?: boolean }} parts
 *   vertexBody: may move `transformed`. color: edits diffuseColor and totalEmissiveRadiance;
 *     call MIRROR(share) where it adds envColor.
 *   normal: edits `normal` (view space). photos: may use what photo-surfaces.js offers, with its uniforms.
 */
export function extend(material, { key, uniforms = {}, vertexHead = '', vertexBody = '', fragmentHead = '', color = '', normal = '', photos = false }) {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, uniforms);
    const varyings = 'varying vec3 vWorld;\nvarying vec3 vWorldNormal;\n';
    shader.vertexShader = `${varyings}uniform float uTime;\n` + vertexHead + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 kitNormal = objectNormal;
        #ifdef USE_INSTANCING
          kitNormal = mat3(instanceMatrix) * kitNormal;
        #endif
        vWorldNormal = normalize(mat3(modelMatrix) * kitNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${vertexBody}
        vec4 kitWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          kitWorld = instanceMatrix * kitWorld;
        #endif
        vWorld = (modelMatrix * kitWorld).xyz;`);
    shader.fragmentShader = varyings + SHARED_GLSL + NIGHT_GLSL + MIRROR_GLSL + (photos ? PHOTO_GLSL : '') + fragmentHead + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ ${color} }`)
      .replace('#include <roughnessmap_fragment>', photos ? 'float roughnessFactor = photoRough;' : '#include <roughnessmap_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${normal} }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (uNight > 0.0) reflectedLight.indirectDiffuse += diffuseColor.rgb * nightLight(vWorld, normalize(vWorldNormal));`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${MIRROR_ALPHA_GLSL}`);
  };
  return material;
}

/** Tileable value noise with several octaves, stretched to fill 0..1. */
function noiseField(size, cells, octaves, rng) {
  const out = new Float32Array(size * size);
  let amplitude = 1;
  for (let o = 0; o < octaves; o++, cells *= 2, amplitude *= 0.5) {
    const lattice = Float32Array.from({ length: cells * cells }, () => rng.next());
    const ease = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const y0 = Math.floor(fy);
      const v = ease(fy - y0);
      const rowA = (y0 % cells) * cells;
      const rowB = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const x0 = Math.floor(fx);
        const u = ease(fx - x0);
        const x1 = (x0 + 1) % cells;
        const top = lattice[rowA + x0] * (1 - u) + lattice[rowA + x1] * u;
        const low = lattice[rowB + x0] * (1 - u) + lattice[rowB + x1] * u;
        out[y * size + x] += (top * (1 - v) + low * v) * amplitude;
      }
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of out) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  return out.map((v) => (v - min) / (max - min));
}

function dataTexture(size, channels) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round((channels[c]?.[i] ?? 1) * 255);
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Soft noise: four independent fields. */
export function createNoiseTexture() {
  const rng = createRng('texture', 'noise');
  return dataTexture(256, [[4, 5], [6, 5], [10, 4], [3, 6]].map(([cells, octaves]) => noiseField(256, cells, octaves, rng)));
}

/** Close-up surface detail. r: stone chips, g: fine grit, b: hairline cracks, a: long fibres. */
export function createGrainTexture() {
  const size = 512;
  const rng = createRng('texture', 'grain');
  const chips = new Float32Array(size * size).fill(0.45);
  const wrap = (v) => ((v % size) + size) % size;
  for (let i = 0; i < 26000; i++) {
    const x = rng.int(0, size - 1);
    const y = rng.int(0, size - 1);
    const v = rng.range(0.1, 1);
    const r = rng.chance(0.3) ? 2 : 1;
    for (let a = 0; a < r; a++) for (let b = 0; b < r; b++) chips[wrap(y + a) * size + wrap(x + b)] = v;
  }
  const grit = noiseField(size, 64, 3, rng);
  const cracks = new Float32Array(size * size).fill(1);
  for (let i = 0; i < 16; i++) {
    let x = rng.range(0, size);
    let y = rng.range(0, size);
    let angle = rng.range(0, 6.28);
    const length = rng.int(40, 190);
    for (let k = 0; k < length; k++) {
      angle += rng.range(-0.42, 0.42);
      x += Math.cos(angle);
      y += Math.sin(angle);
      cracks[wrap(Math.floor(y)) * size + wrap(Math.floor(x))] = 0.15 + 0.5 * (k / length);
    }
  }
  const streak = noiseField(size, 128, 2, rng);
  const fibres = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let k = 0; k < 14; k++) sum += streak[y * size + wrap(x + k * 3)];
      fibres[y * size + x] = Math.max(0, Math.min(1, (sum / 14 - 0.5) * 2.6 + 0.5));
    }
  }
  return dataTexture(size, [chips, grit, cracks, fibres]);
}
