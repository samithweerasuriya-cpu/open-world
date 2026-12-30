import * as THREE from 'three';
import { PHOTO_SURFACES } from '../config.js';
import { loadPicture, uploadLayer } from '../core/ktx.js';

/** Layers of the pictures, in the order of tools/make-surfaces.py. */
export const PHOTO_LAYER = {
  asphalt: 0, wornAsphalt: 1, pavement: 2, concrete: 3, bricks: 4, oldBricks: 5, rust: 6, grass: 7, dirt: 8, gravel: 9, bark: 10,
};
/** A colour that changes nothing: the pictures are divided by their average. Also in tools/make-surfaces.py. */
const MIDDLE = 0.3;

const blank = (value) => {
  const texture = new THREE.DataArrayTexture(new Uint8Array(value), 1, 1, 1);
  texture.needsUpdate = true;
  return texture;
};

/** Uniforms of every material with photographs. `uPhotos` goes from 0 to 1 once they are there. */
export const photoUniforms = {
  uPhoto: { value: blank([149, 149, 149, 255]) },
  uRelief: { value: blank([128, 128, 230, 255]) },
  uPhotos: { value: 0 },
};

const { relief, tile, wide, gone } = PHOTO_SURFACES;
const scale = (metres) => (1 / metres).toFixed(4);
/**
 * PHOTO is 0 without photographs, 1 with colours, 2 with relief near the camera too. A material adds to
 * `photoBump` in world space; its `normal` part bends the normal by it.
 */
export const PHOTO_GLSL = /* glsl */ `
vec3 photoBump = vec3(0.0);
#define ROUGH 0.9
float photoRough = ROUGH;
#if PHOTO > 0
  uniform mediump sampler2DArray uPhoto, uRelief;
  uniform float uPhotos;
  const float MIDDLE_OUT = ${(1 / MIDDLE).toFixed(4)};
  ${Object.entries(tile).map(([name, metres]) => `const float TILE_${name.toUpperCase()} = ${scale(metres)};`).join('\n  ')}
  vec3 photo(vec2 at, int layer) { return texture(uPhoto, vec3(at, float(layer))).rgb * MIDDLE_OUT; }
  /**
   * At two sizes, one turned: the eye finds no repeat. Only in between are both read, and beyond the last
   * distance none, since every picture is one even tone there. Inside a branch the size of a pixel has to be given.
   */
  vec3 photoAt(vec2 at, vec2 dx, vec2 dy, int layer, float dist) {
    float wide = smoothstep(${wide[0].toFixed(1)}, ${wide[1].toFixed(1)}, dist), gone = smoothstep(${gone[0].toFixed(1)}, ${gone[1].toFixed(1)}, dist);
    const mat2 turned = mat2(0.8, 0.6, -0.6, 0.8) * 0.4;
    vec3 near = vec3(0.0), far = vec3(0.0);
    if (gone >= 1.0) return vec3(1.0);
    if (wide < 1.0) near = textureGrad(uPhoto, vec3(at, float(layer)), dx, dy).rgb;
    if (wide > 0.0) far = textureGrad(uPhoto, vec3(turned * at + 0.37, float(layer)), turned * dx, turned * dy).rgb;
    return mix(mix(near, far, wide) * MIDDLE_OUT, vec3(1.0), gone);
  }
  vec3 photoWide(vec2 at, int layer, float dist) { return photoAt(at, dFdx(at), dFdy(at), layer, dist); }
  /** The same of two surfaces. Most pixels show one of them, and only that one is read. */
  vec3 photoEither(vec2 a, int first, vec2 b, int second, float share, float dist) {
    vec2 ax = dFdx(a), ay = dFdy(a), bx = dFdx(b), by = dFdy(b);
    vec3 one = vec3(1.0), two = vec3(1.0);
    if (share < 1.0) one = photoAt(a, ax, ay, first, dist);
    if (share > 0.0) two = photoAt(b, bx, by, second, dist);
    return mix(one, two, share);
  }
  #if PHOTO > 1
    /** Tilt of the surface along the two axes of the picture, and how rough it is. */
    vec3 reliefAt(vec2 at, int layer) {
      vec3 r = texture(uRelief, vec3(at, float(layer))).rgb;
      return vec3(r.xy * 2.0 - 1.0, r.z);
    }
    /**
     * How rough the ground is where its relief shows: as the picture says, but on average the same as further away,
     * and fading out with the relief. Otherwise a line runs over the road ahead of the player, where the shine changes.
     */
    float roughAt(float rough, int layer, float share) {
      #ifdef STANDARD
        float usual = textureLod(uRelief, vec3(0.5, 0.5, float(layer)), 16.0).b; // the smallest copy is the average
        return clamp(ROUGH + (rough - usual) * share, 0.05, 1.0);
      #else
        return ROUGH; // nothing shines by it there
      #endif
    }
    /** Lamplight comes from everywhere at once here, so at night relief shows little and is left out, except on ultra. */
    float reliefShare(float dist) {
      float share = smoothstep(${relief.far.toFixed(1)}, ${relief.near.toFixed(1)}, dist) * uPhotos;
      #ifndef STANDARD
        share *= 1.0 - uNight;
      #endif
      return share;
    }
  #endif
#endif
`;

/**
 * Photographed surfaces, laid over the ones made in code. Nothing waits for them: the city looks as before
 * until they have arrived, and stays so where they cannot be fetched.
 * @param {THREE.WebGLRenderer} renderer
 */
export function createPhotoSurfaces(renderer) {
  const pictures = new Map(); // name -> { texture, sent }; two levels can share one, and `sent` goes on where it stopped
  let wanted = null;
  let failed = false; // then choosing the same level again tries again
  let names = []; // of the pictures of this level, colours first
  let arrived = false;
  let ready = null;
  let turn = 0;

  const free = (keep = []) => {
    for (const [name, { texture }] of pictures) {
      if (keep.includes(name)) continue;
      texture.dispose();
      pictures.delete(name);
    }
  };
  const isWhole = ({ texture, sent }) => sent >= texture.image.depth;

  return {
    /** 'off', 'loading', 'on' or 'missing' */
    state: 'off',
    pictures,
    /** @param {{ color: number, relief: number, anisotropy: number } | null} spec of the level */
    setQuality(spec) {
      const key = spec ? `${spec.color}-${spec.relief}` : null;
      if (key === wanted && !failed) return;
      wanted = key;
      failed = false;
      const mine = ++turn;
      if (!spec) {
        photoUniforms.uPhotos.value = 0;
        this.state = 'off';
        return;
      }
      this.state = 'loading';
      arrived = false;
      names = [`assets/surfaces/color-${spec.color}.ktx2`, ...(spec.relief ? [`assets/surfaces/relief-${spec.relief}.ktx2`] : [])];
      ready = Promise.all(names.map(async (name) => {
        if (pictures.has(name)) return;
        const texture = await loadPicture(renderer, name);
        if (mine !== turn || pictures.has(name)) {
          texture.dispose();
          return;
        }
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = Math.min(spec.anisotropy, renderer.capabilities.getMaxAnisotropy());
        pictures.set(name, { texture, sent: 0 });
      })).then(() => {
        if (mine === turn) arrived = true;
      }).catch((error) => {
        if (mine !== turn) return;
        console.info('Surfaces stay as they are made in code:', error?.message ?? error);
        this.state = 'missing';
        failed = true;
      });
    },

    /** One layer a frame goes to the graphics chip, so no frame is held up; then the pictures fade in. */
    update(dt) {
      if (this.state === 'loading') {
        const next = names.map((name) => pictures.get(name)).find((picture) => picture && !isWhole(picture));
        if (next) uploadLayer(renderer, next.texture, next.sent++);
        else if (arrived) {
          const [color, relief] = names.map((name) => pictures.get(name).texture);
          photoUniforms.uPhoto.value = color;
          if (relief) photoUniforms.uRelief.value = relief;
          free(names);
          this.state = 'on';
        }
      }
      const value = photoUniforms.uPhotos;
      if (this.state === 'on' && value.value < 1) value.value = Math.min(1, value.value + dt / PHOTO_SURFACES.fade);
    },

    /** Benchmarks and pictures wait for this. */
    async settled() {
      let seen;
      do { // the level may change while its pictures are on their way
        seen = turn;
        await ready;
        while (this.state === 'loading' && arrived) {
          this.update(0);
          await new Promise((done) => setTimeout(done, 4));
        }
      } while (seen !== turn);
      this.update(PHOTO_SURFACES.fade);
    },
    dispose: () => free(),
  };
}
