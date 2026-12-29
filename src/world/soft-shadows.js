import * as THREE from 'three';

const FROM = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';
const SAMPLE = /vogelDiskSample\( (\d), 5, phi \)/g;
/** A square turned by 27 degrees, and its middle: from any side, the samples lie less than a shadow pixel or so apart. */
const PATTERN = ['vec2( 0.0 )', 'vec2( 0.894, 0.447 )', 'vec2( -0.447, 0.894 )', 'vec2( -0.894, -0.447 )', 'vec2( 0.447, -0.894 )'];

/**
 * Soft shadow edges without grain. Three.js turns its five samples by a random angle in every pixel, which shows as
 * dots in strong sun. The same pattern everywhere costs no more, because each sample is already smoothed by the
 * graphics chip. Call before anything is drawn.
 */
export function installSoftShadows() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes(PATTERN[1])) return;
  const fixed = chunk.replace(FROM, '').replace(SAMPLE, (_, i) => PATTERN[i]);
  if (!chunk.includes(FROM) || PATTERN.some((p) => !fixed.includes(p))) throw new Error('This Three.js draws its soft shadows in another way');
  THREE.ShaderChunk.shadowmap_pars_fragment = fixed;
}
