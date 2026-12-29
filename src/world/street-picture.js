import * as THREE from 'three';

const SIZE = 128; // pixels each way
const ROWS_A_CALL = 8;
const ROOFS = 0.3; // height of the roof line, as the upward part of a direction
const UNEVEN = 0.12;
const BLUR = 0.12;
const WALLS = 0.25; // times the haze colour
const GROUND = 0.16;
const SUNLIT = 0.1; // how much sun the walls facing it give back
const BELOW = 0.15; // how far under level the ground has taken over

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

function valueNoise(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const u = smoothstep(0, 1, x - x0);
  const v = smoothstep(0, 1, y - y0);
  const top = hash(x0, y0) * (1 - u) + hash(x0 + 1, y0) * u;
  const low = hash(x0, y0 + 1) * (1 - u) + hash(x0 + 1, y0 + 1) * u;
  return top * (1 - v) + low * v;
}

const clouds = (x, y) => valueNoise(x, y) * 0.57 + valueNoise(x * 2 + 17, y * 2) * 0.29 + valueNoise(x * 4, y * 4 + 31) * 0.14;

/** The part of a direction no sky changes: how much is open sky, cloud, ground, and the way up. */
function shapeOf(out, at, x, y, z) {
  const up = Math.abs(y); // under level it is a mirror image, then the ground covers it
  const turn = Math.atan2(x, z);
  // Whole waves only, so the line meets itself after a full turn.
  const waves = 0.45 * Math.sin(3 * turn + 0.7) + 0.33 * Math.sin(7 * turn + 2.1) + 0.22 * Math.sin(13 * turn + 4.4);
  const roof = ROOFS + UNEVEN * waves;
  const reach = 0.36 / (up + 0.18);
  out[at] = smoothstep(roof - BLUR, roof + BLUR, up);
  out[at + 1] = clouds(x * reach, z * reach);
  out[at + 2] = smoothstep(0, BELOW, -y);
  out[at + 3] = Math.sqrt(up);
}

/** Colours for a shape; `now` is the sky as `readSky` lists it. */
function colour(out, shape, at, x, z, now) {
  const open = shape[at];
  const cloud = shape[at + 1];
  const below = shape[at + 2];
  const rise = shape[at + 3];
  const cover = 0.75 * now[18];
  const facing = SUNLIT * Math.max(0, -(x * now[0] + z * now[2]));
  for (let c = 0; c < 3; c++) {
    const haze = now[9 + c];
    const dark = now[15 + c];
    let light = haze + (now[6 + c] - haze) * rise;
    light += (dark + (now[12 + c] - dark) * cloud - light) * cover;
    const wall = haze * WALLS + now[3 + c] * facing;
    light = wall + (light - wall) * open;
    out[c] = light + (haze * GROUND - light) * below;
  }
  out[3] = open * (1 - below);
}

/** Sun direction, sun, zenith, haze, light and dark of clouds, cover: 19 numbers. */
function readSky(sky, now) {
  sky.uSunDir.value.toArray(now, 0);
  sky.uSunColor.value.toArray(now, 3);
  sky.uZenith.value.toArray(now, 6);
  sky.uHorizon.value.toArray(now, 9);
  sky.uCloudLight.value.toArray(now, 12);
  sky.uCloudDark.value.toArray(now, 15);
  now[18] = sky.uCover.value;
  return now;
}

const oneShape = new Float32Array(4);
const oneSky = new Float32Array(19);

/**
 * What a shiny surface sees in one direction, on any street: sky, a soft uneven roof line, walls
 * and ground. Linear light, before daylight and the tone curve.
 * @param {number[] | Float32Array} out red, green, blue and how much sky is seen
 * @param {number} x @param {number} y @param {number} z direction, length 1
 * @param {object} sky uniforms with the names of `shared` in shader-kit.js
 */
export function streetLight(out, x, y, z, sky) {
  shapeOf(oneShape, 0, x, y, z);
  colour(out, oneShape, 0, x, z, readSky(sky, oneSky));
  return out;
}

/**
 * Reads the picture: the upper half of all directions on a disc, level at its edge. The sun's
 * glint is not in the picture, which is too coarse for it.
 */
export const STREET_GLSL = `
uniform sampler2D uStreet;
vec4 streetLight(vec3 d) {
  vec4 seen = texture2D(uStreet, d.xz / (1.0 + abs(d.y)) * 0.5 + 0.5);
  return mix(seen, vec4(uHorizon * ${GROUND.toFixed(2)}, 0.0), smoothstep(0.0, ${BELOW.toFixed(2)}, -d.y));
}
`;

/** One picture for all reflections. `update(sky)` redraws it only when the sky has changed. */
export function createStreetPicture() {
  const data = new Uint16Array(SIZE * SIZE * 4);
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  // No smaller copies: choosing between them draws a seam from pane to pane.
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  const drawn = new Float32Array(19).fill(NaN);
  const now = new Float32Array(19);
  const light = new Float32Array(4);
  const shapes = new Float32Array(SIZE * SIZE * 4);
  const across = new Float32Array(SIZE * SIZE * 2); // x and z of each direction
  for (let j = 0, at = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++, at++) {
      let px = ((i + 0.5) / SIZE) * 2 - 1;
      let pz = ((j + 0.5) / SIZE) * 2 - 1;
      const outside = Math.max(1, Math.hypot(px, pz));
      px /= outside;
      pz /= outside;
      const r2 = Math.min(1, px * px + pz * pz);
      const x = (across[at * 2] = (2 * px) / (1 + r2));
      const z = (across[at * 2 + 1] = (2 * pz) / (1 + r2));
      shapeOf(shapes, at * 4, x, (1 - r2) / (1 + r2), z);
    }
  }
  const drawRow = (j) => {
    for (let i = j * SIZE; i < (j + 1) * SIZE; i++) {
      colour(light, shapes, i * 4, across[i * 2], across[i * 2 + 1], now);
      for (let c = 0; c < 4; c++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(light[c]);
    }
  };
  let row = SIZE; // the next one to draw, while the sky changes slowly
  return {
    texture,
    /**
     * For a sky that changes all the time: a few rows a call, and the picture is shown when all are done.
     * It then stands for one moment, the one it was begun at.
     */
    follow(sky) {
      if (row >= SIZE) {
        readSky(sky, now);
        if (now.every((v, i) => Math.abs(v - drawn[i]) < 0.002)) return;
        drawn.set(now);
        row = 0;
      }
      for (let n = 0; n < ROWS_A_CALL; n++) drawRow(row++);
      if (row >= SIZE) texture.needsUpdate = true;
    },
    /** @returns {boolean} whether it was redrawn */
    update(sky) {
      readSky(sky, now);
      if (now.every((v, i) => v === drawn[i])) return false;
      drawn.set(now);
      for (let j = 0; j < SIZE; j++) drawRow(j);
      row = SIZE;
      texture.needsUpdate = true;
      return true;
    },
  };
}
