/**
 * Surfaces for the light test, made in code: colour, relief (normal map) and roughness from one
 * height field each, so a joint is dark, deep and rough in the same place.
 */
import * as THREE from 'three';
import { createRng } from '../../src/core/rng.js';
import { SHOP_NAMES } from '../../src/names.js';
import { createShopAtlas, SHOP_UNITS } from '../../src/world/atlases.js';

const SIZE = 512;
const UNIT = 512; // pixels of one shop bay in the game's atlas
const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Tileable value noise, 0..1, averaging 0.5. */
function noise(key, cells, octaves = 4) {
  const rng = createRng('light-test', key);
  const out = new Float32Array(SIZE * SIZE);
  let total = 0;
  for (let o = 0, n = cells, weight = 1; o < octaves; o++, n *= 2, weight /= 2) {
    const grid = Float32Array.from({ length: n * n }, rng.next);
    for (let y = 0, i = 0; y < SIZE; y++) {
      const gy = (y / SIZE) * n, y0 = Math.floor(gy), fy = smooth(0, 1, gy - y0);
      const r0 = (y0 % n) * n, r1 = ((y0 + 1) % n) * n;
      for (let x = 0; x < SIZE; x++, i++) {
        const gx = (x / SIZE) * n, x0 = Math.floor(gx), fx = smooth(0, 1, gx - x0), x1 = (x0 + 1) % n;
        const top = grid[r0 + x0] * (1 - fx) + grid[r0 + x1] * fx;
        const low = grid[r1 + x0] * (1 - fx) + grid[r1 + x1] * fx;
        out[i] += (top * (1 - fy) + low * fy) * weight;
      }
    }
    total += weight;
  }
  return out.map((v) => v / total);
}

function toTexture(data, srgb) {
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * @param {(x: number, y: number, i: number) => { height: number, shade: number, rough: number, warm?: number }} texel
 *   height 0..1; shade is the grey value 0..1 before the vertex colour tints it
 * @param {number} depth how strongly height tilts the surface
 * @returns {{ map: THREE.Texture, normalMap: THREE.Texture, roughnessMap: THREE.Texture }}
 */
function surface(depth, texel) {
  const count = SIZE * SIZE;
  const height = new Float32Array(count);
  const color = new Uint8Array(count * 4), normal = new Uint8Array(count * 4), rough = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const t = texel(i % SIZE, Math.floor(i / SIZE), i);
    height[i] = t.height;
    const warm = t.warm ?? 0;
    color.set([t.shade, t.shade * (1 - warm), t.shade * (1 - warm * 1.5), 1].map((v) => clamp(v) * 255), i * 4);
    rough.set([255, clamp(t.rough) * 255, 0, 255], i * 4); // three.js reads roughness from green
  }
  const at = (x, y) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * depth, dy = (at(x, y - 1) - at(x, y + 1)) * depth;
      const length = Math.hypot(dx, dy, 1);
      normal.set([dx / length, dy / length, 1 / length, 1].map((v) => (v * 0.5 + 0.5) * 255), i * 4);
    }
  }
  return { map: toTexture(color, true), normalMap: toTexture(normal, false), roughnessMap: toTexture(rough, false) };
}

/** 2 m of brickwork, 8 bricks by 24 courses, like the game's. */
export function brickSurface() {
  const rng = createRng('light-test', 'bricks');
  const bricks = Array.from({ length: 24 * 8 }, () => ({ shade: rng.chance(0.08) ? rng.range(0.5, 0.62) : rng.range(0.76, 0.96), warm: rng.range(0, 0.08), out: rng.range(0.75, 1) }));
  const grit = noise('brick-grit', 64, 3), stain = noise('brick-stain', 3, 4);
  return surface(2.6, (x, y, i) => {
    const row = Math.floor((y / SIZE) * 24);
    const across = (x / SIZE) * 8 + (row % 2) / 2, down = (y / SIZE) * 24 - row;
    const edge = Math.min(Math.min(across % 1, 1 - (across % 1)) * 0.25, Math.min(down, 1 - down) * 0.083); // metres
    const face = smooth(0.003, 0.009, edge);
    const b = bricks[row * 8 + (Math.floor(across) % 8)];
    const dirt = 0.8 + 0.4 * stain[i];
    return {
      height: face * b.out + grit[i] * 0.35,
      shade: (face * b.shade + (1 - face) * 0.62) * dirt * (0.85 + 0.3 * grit[i]),
      warm: b.warm * face,
      rough: 0.82 + 0.16 * (1 - face) + 0.1 * (grit[i] - 0.5),
    };
  });
}

/** 2 m of worn asphalt: stone chips, polished tracks, hairline cracks. */
export function asphaltSurface() {
  const chips = noise('chips', 128, 2), patch = noise('patch', 4, 4), crack = noise('crack', 5, 5);
  return surface(2.2, (x, y, i) => {
    const line = 1 - smooth(0.002, 0.012, Math.abs(crack[i] - 0.5));
    const open = line * smooth(0.5, 0.62, patch[i]);
    return {
      height: chips[i] - open * 0.8,
      shade: (0.62 + 0.34 * chips[i]) * (0.72 + 0.5 * patch[i]) * (1 - open * 0.6),
      rough: 0.97 - 0.28 * smooth(0.45, 0.7, patch[i]) - 0.12 * chips[i],
    };
  });
}

/** 2.4 m of paving: four by four slabs, a few of them replaced. */
export function pavingSurface() {
  const rng = createRng('light-test', 'slabs');
  const slabs = Array.from({ length: 16 }, () => ({ shade: rng.range(0.74, 0.92), tilt: [rng.range(-0.5, 0.5), rng.range(-0.5, 0.5)] }));
  const grit = noise('slab-grit', 96, 2), stain = noise('slab-stain', 4, 5);
  return surface(2, (x, y, i) => {
    const sx = (x / SIZE) * 4, sy = (y / SIZE) * 4, fx = sx % 1, fy = sy % 1;
    const face = smooth(0.006, 0.018, Math.min(fx, 1 - fx, fy, 1 - fy));
    const s = slabs[Math.floor(sy) * 4 + Math.floor(sx)];
    return {
      height: face * (0.9 + s.tilt[0] * fx + s.tilt[1] * fy) + grit[i] * 0.3,
      shade: (face * s.shade + (1 - face) * 0.36) * (0.72 + 0.5 * stain[i]) * (0.9 + 0.2 * grit[i]),
      rough: 0.9 - 0.2 * smooth(0.5, 0.7, stain[i]) + 0.1 * (1 - face),
    };
  });
}

/** 3 m of cast concrete with streaks and panel joints. */
export function concreteSurface() {
  const fine = noise('concrete-fine', 48, 3), wide = noise('concrete-wide', 3, 5);
  return surface(1.4, (x, y, i) => {
    const joint = smooth(0.001, 0.005, Math.min(x, SIZE - x, y, SIZE - y) / SIZE);
    return {
      height: joint + fine[i] * 0.25,
      shade: (0.7 + 0.4 * (wide[i] - 0.5) + 0.12 * fine[i]) * (0.6 + 0.4 * joint),
      rough: 0.86 + 0.12 * (fine[i] - 0.5),
    };
  });
}

/**
 * A row of shop bays from the game's atlas, with what physically based light needs added:
 * smooth glass, and a map of what glows after dark.
 * @param {(keyof typeof SHOP_UNITS)[]} units
 * @param {number} wallHex the building's own colour, for the parts that take it
 */
export function shopRow(units, wallHex) {
  const atlas = createShopAtlas();
  const canvases = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: UNIT * units.length, height: UNIT }));
  const [color, rough, glow] = canvases.map((c) => c.getContext('2d', { willReadFrequently: true }));
  units.forEach((unit, i) => {
    const index = SHOP_UNITS[unit];
    const from = [(index % 4) * UNIT, Math.floor(index / 4) * UNIT, UNIT, UNIT, i * UNIT, 0, UNIT, UNIT];
    color.drawImage(atlas.shops.image, ...from);
    rough.drawImage(atlas.shopMask.image, ...from);
  });
  const all = [0, 0, canvases[0].width, UNIT];
  const c = color.getImageData(...all), r = rough.getImageData(...all), e = glow.createImageData(all[2], UNIT);
  const wall = [wallHex >> 16, (wallHex >> 8) & 255, wallHex & 255];
  for (let i = 0; i < c.data.length; i += 4) {
    const glass = r.data[i] / 255, lit = r.data[i + 1] / 255, own = r.data[i + 2] / 255;
    for (let k = 0; k < 3; k++) {
      const v = c.data[i + k];
      e.data[i + k] = v * lit + [120, 92, 58][k] * glass * (0.35 + v / 255);
      c.data[i + k] = v * (1 - own + (own * wall[k]) / 255);
    }
    e.data[i + 3] = r.data[i + 3] = 255;
    r.data[i] = r.data[i + 2] = 0;
    r.data[i + 1] = 255 * (0.8 - 0.74 * glass);
  }
  color.putImageData(c, 0, 0);
  rough.putImageData(r, 0, 0);
  glow.putImageData(e, 0, 0);
  atlas.shops.dispose();
  atlas.shopMask.dispose();
  const make = (canvas, srgb) => {
    const texture = new THREE.CanvasTexture(canvas);
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  };
  return { map: make(canvases[0], true), roughnessMap: make(canvases[1], false), emissiveMap: make(canvases[2], true) };
}

/** One painted shop sign, 8 to 1. @param {number} index into SHOP_NAMES */
export function signTexture(index, background, ink) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 128 });
  const g = canvas.getContext('2d');
  g.fillStyle = background;
  g.fillRect(0, 0, 1024, 128);
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 4;
  g.strokeRect(10, 10, 1004, 108);
  g.font = 'bold 78px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(SHOP_NAMES[index], 512, 68, 940);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export { createFoliageTexture } from '../../src/world/atlases.js';
export { noise, SIZE as NOISE_SIZE };
