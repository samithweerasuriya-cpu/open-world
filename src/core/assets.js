/** Files of the game that are not code. tools/stamp.py writes their versions into index.html. */
let versions = null;

/** Where the decoder of the pictures lies. */
export const BASIS_FOLDER = 'lib/three-addons/libs/basis/';

/**
 * The address of a file, with its version, so players never mix old and new files.
 * @param {string} name path from the root of the site
 */
export function assetAddress(name) {
  if (!versions) {
    const list = globalThis.document?.getElementById('asset-versions');
    versions = list ? JSON.parse(list.textContent) : {};
  }
  return versions[name] ? `./${name}?v=${versions[name]}` : name;
}

const AGAIN = 1200; // milliseconds

/** One lost download should not decide how the whole visit looks. @param {() => Promise<T>} load @returns {Promise<T>} @template T */
export async function twice(load) {
  try {
    return await load();
  } catch {
    await new Promise((done) => setTimeout(done, AGAIN));
    return load();
  }
}
