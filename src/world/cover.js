import * as THREE from 'three';
import { COVER } from '../config.js';

const { size, span, step, top, bottom } = COVER;

/**
 * What the rain falls on: a small picture of the city from above that holds only heights, drawn again when the camera
 * has moved some metres. Rain stops at that height, so it stays dry under awnings, roofs and piers, and it splashes there.
 * Drawn only while it rains. The chunks around the camera are drawn once more for it, with nothing but their depth.
 */
export function createCover() {
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0, top - bottom);
  camera.up.set(0, 0, -1);
  const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  const target = new THREE.WebGLRenderTarget(size, size, { depthTexture, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const plain = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const stage = new THREE.Scene();
  stage.overrideMaterial = plain;
  stage.matrixWorldAutoUpdate = false;
  const drawn = { x: Infinity, z: Infinity, groups: -1 };
  /** Middle of the picture, and its size upside down; w: 0 until there is a picture. */
  const uCoverArea = { value: new THREE.Vector4(0, 0, 1 / span, 0) };

  return {
    uniforms: { uCover3: { value: depthTexture }, uCoverArea },
    glsl: `
      uniform sampler2D uCover3;
      uniform vec4 uCoverArea;
      /** Height of the highest thing at a place; far below where the picture ends. */
      float coverAt(vec2 at) {
        vec2 spot = (at - uCoverArea.xy) * uCoverArea.z;
        if (uCoverArea.w < 0.5 || max(abs(spot.x), abs(spot.y)) > 0.49) return ${bottom.toFixed(1)};
        return ${top.toFixed(1)} - texture2D(uCover3, vec2(spot.x, -spot.y) + 0.5).r * ${(top - bottom).toFixed(1)};
      }`,
    /**
     * @param {THREE.Group[]} groups what can keep rain off, of the chunks on show
     * @param {number} stamp changes when a chunk came or went
     */
    update(renderer, eye, groups, stamp) {
      const x = Math.round(eye.x / step) * step;
      const z = Math.round(eye.z / step) * step;
      if (x === drawn.x && z === drawn.z && stamp === drawn.groups) return false;
      Object.assign(drawn, { x, z, groups: stamp });
      camera.position.set(x, top, z);
      camera.lookAt(x, 0, z);
      camera.updateMatrixWorld();
      uCoverArea.value.set(x, z, 1 / span, 1);
      const parents = groups.map((group) => group.parent);
      stage.children = groups; // borrowed: their own place in the scene stays as it is
      const before = renderer.getRenderTarget();
      const { autoUpdate } = renderer.shadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(stage, camera);
      renderer.setRenderTarget(before);
      renderer.shadowMap.autoUpdate = autoUpdate;
      stage.children = [];
      groups.forEach((group, i) => (group.parent = parents[i]));
      return true;
    },
    /** Forget the picture: rain falls everywhere again. */
    clear() {
      drawn.x = Infinity;
      uCoverArea.value.w = 0;
    },
    dispose() {
      target.dispose();
      depthTexture.dispose();
      plain.dispose();
    },
  };
}
