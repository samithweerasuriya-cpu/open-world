import * as THREE from 'three';
import { AIR_GLSL, shared } from './shader-kit.js';

/** Brings light of any strength into what a screen can show. x: exposure, y: saturation, z: how open the shadows are. */
export const CURVE_GLSL = `
uniform vec3 uGrade;
vec3 CustomToneMapping(vec3 color) {
  color *= uGrade.x;
  color = clamp(color * (2.51 * color + uGrade.z) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
  return clamp(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, uGrade.y), 0.0, 1.0);
}`;
/** The way back, for ultra's passes: from a finished colour to the light that gave it. Needs CURVE_GLSL. */
export const PLAIN_LIGHT_GLSL = `
vec3 plainLight(vec3 color) {
  color = clamp(color, 0.0, 1.0);
  color = clamp(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.0 / uGrade.y), 0.0, 1.0);
  vec3 a = 2.51 - 2.43 * color, b = uGrade.z - 0.59 * color, root = sqrt(b * b + 0.56 * a * color);
  // Two forms of one root: each loses precision where the other is used.
  return mix((root - b) / (2.0 * a), 0.28 * color / max(b + root, 1e-6), step(0.0, b)) / uGrade.x;
}`;
const PLACEHOLDER = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

/**
 * Give every material the curve, built-in ones too. Call before anything is drawn. A ShaderMaterial
 * also needs `tonemapping_fragment` before `colorspace_fragment`; `toneMapped: false` leaves one out.
 */
export function installToneCurve(renderer) {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (!chunk.includes('uGrade')) {
    if (!chunk.includes(PLACEHOLDER)) throw new Error('This Three.js has no place for the tone curve');
    THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(PLACEHOLDER, CURVE_GLSL);
    // Use radial distance like the lamp glows. Recover the ray from the final
    // view position so instances, wings and animated characters follow it too.
    const chunks = THREE.ShaderChunk;
    chunks.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vAirRay;\n#endif';
    chunks.fog_vertex = '#ifdef USE_FOG\nvAirRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
    chunks.fog_pars_fragment = `#ifdef USE_FOG
      varying vec3 vAirRay;
      uniform vec3 fogColor;
      uniform float fogNear, fogFar;
      ${AIR_GLSL}
      #endif`;
    chunks.fog_fragment = `
      #ifdef USE_FOG
        float rangeAir = max(length(vAirRay), 0.001);
        float groundAir = clamp(1.0 - (cameraPosition.y + vAirRay.y) / 24.0, 0.0, 1.0);
        float veil = smoothstep(fogNear, fogFar, rangeAir * (1.0 + groundAir * 0.09));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + airTint(vAirRay / rangeAir), veil);
      #endif`;
  }
  // Materials from extend() get the uniform there.
  THREE.Material.prototype.onBeforeCompile = (shader) => {
    shader.uniforms.uGrade = shared.uGrade;
    shader.uniforms.uAir = shared.uAir;
  };
  renderer.toneMapping = THREE.CustomToneMapping;
}

/** The same curve for one colour, in place: Three.js mixes haze in after the curve. @param {THREE.Color} color */
export function applyToneCurve(color) {
  const { x: exposure, y: saturation, z: shadows } = shared.uGrade.value;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const [r, g, b] = [color.r, color.g, color.b].map((v) => {
    const c = v * exposure;
    return clamp((c * (2.51 * c + shadows)) / (c * (2.43 * c + 0.59) + 0.14));
  });
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return color.setRGB(...[r, g, b].map((v) => clamp(grey + (v - grey) * saturation)));
}
