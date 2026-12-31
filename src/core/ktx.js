import * as THREE from 'three';
import { assetAddress, BASIS_FOLDER, twice } from './assets.js';

let loader = null;

/** One for all pictures. It keeps what became of its own files, so one that could not get them is thrown away, and the next try fetches them again. */
function decoder(renderer) {
  if (loader) return loader;
  const mine = import('../../lib/three-addons/loaders/KTX2Loader.js').then(async ({ KTX2Loader }) => {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => assetAddress(url));
    const pictures = new KTX2Loader(manager).setTranscoderPath(BASIS_FOLDER).setWorkerLimit(1).detectSupport(renderer);
    try {
      await pictures.init();
    } catch (error) {
      pictures.dispose();
      throw error;
    }
    return pictures;
  });
  loader = mine;
  mine.catch(() => {
    if (loader === mine) loader = null;
  });
  return mine;
}

/**
 * Fetch and decode a compressed picture. The decoder is only fetched by players who need one.
 * @param {THREE.WebGLRenderer} renderer
 * @param {string} name path in assets/
 * @returns {Promise<THREE.CompressedArrayTexture>}
 */
export async function loadPicture(renderer, name) {
  return twice(async () => (await decoder(renderer)).loadAsync(name));
}

/** Send one layer to the graphics chip; all at once would hold up a frame. */
export function uploadLayer(renderer, texture, layer) {
  texture.addLayerUpdate(layer);
  texture.needsUpdate = true;
  renderer.initTexture(texture);
}
