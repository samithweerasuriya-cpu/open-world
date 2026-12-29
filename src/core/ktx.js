import * as THREE from 'three';
import { assetAddress, BASIS_FOLDER, twice } from './assets.js';

let loader = null;

/**
 * Fetch and decode a compressed picture. The decoder is only fetched by players who need one.
 * @param {THREE.WebGLRenderer} renderer
 * @param {string} name path in assets/
 * @returns {Promise<THREE.CompressedArrayTexture>}
 */
export async function loadPicture(renderer, name) {
  loader ??= import('../../lib/three-addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) => {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => assetAddress(url));
    return new KTX2Loader(manager).setTranscoderPath(BASIS_FOLDER).setWorkerLimit(1).detectSupport(renderer);
  });
  const pictures = await loader;
  return twice(() => pictures.loadAsync(name));
}

/** Send one layer to the graphics chip; all at once would hold up a frame. */
export function uploadLayer(renderer, texture, layer) {
  texture.addLayerUpdate(layer);
  texture.needsUpdate = true;
  renderer.initTexture(texture);
}
