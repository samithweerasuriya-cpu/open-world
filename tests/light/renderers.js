import * as THREE from 'three';
import { createProfiler } from '../../src/debug/profiler.js';

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ antialias?: boolean, halfFloat?: boolean }} options halfFloat: 16 bits per colour for
 *   the off-screen target. Eight bits is the game's own path: straight to the screen.
 * @returns {{ renderer: THREE.WebGLRenderer, backend: string, frame: (draw: () => void) => void,
 *   gpuTimes: number[], canTime: boolean }} `frame` draws and times one picture
 */
export function createTestRenderer(canvas, { antialias = true, halfFloat = true } = {}) {
  const gpuTimes = [];
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias, powerPreference: 'high-performance', ...(halfFloat && { outputBufferType: THREE.HalfFloatType }),
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Changes no colour at strength 1. Without a tone curve the renderer ignores `outputBufferType`
  // and draws straight to the screen, which would flatter its times.
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1;
  const profiler = createProfiler(renderer);
  profiler.onGpu = (ms) => gpuTimes.push(ms);
  return {
    renderer, gpuTimes, canTime: profiler.hasGpu, backend: 'WebGL 2',
    frame(draw) {
      profiler.beginGpu();
      draw();
      profiler.endGpu();
    },
  };
}
