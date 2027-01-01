import * as THREE from 'three';
import { createRng } from '../core/rng.js';
import { CARRIER_NAMES, GRAFFITI_WORDS, PLATE_REGION, PLACE_NAMES, POSTER_LINES, SHOP_NAMES, STREET_NAMES } from '../names.js';

const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const rgb = (v, a = 1) => `rgba(${v},${v},${v},${a})`;

function canvasOf(width, height = width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

function toTexture(canvas, { srgb = true, repeat = false } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Leaves and grass start where the picture's alpha passes this. */
export const LEAF_EDGE = 0.45;

const toLinear = Float32Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const toSrgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/**
 * For cut-out pictures. Ordinary smaller copies average the gaps in, so far leaves fall below the
 * alpha test and trees grow thin. Here each half of the picture (crown, grass) keeps the share of
 * its area that passes the test, and gaps lend no colour.
 */
function toCutoutTexture(canvas, alphaTest) {
  let { width, height } = canvas;
  const source = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let texels = new Float32Array(width * height * 4); // light times alpha, alpha; bottom row first
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = ((height - 1 - y) * width + x) * 4;
      const alpha = source[from + 3] / 255;
      for (let c = 0; c < 3; c++) texels[to + c] = toLinear[source[from + c]] * alpha;
      texels[to + 3] = alpha;
    }
  }
  const alphas = (half) => {
    const list = [];
    for (let i = 0; i < width * height; i++) if ((i % width >= width / 2) === (half === 1)) list.push(texels[i * 4 + 3]);
    return list.sort((a, b) => b - a);
  };
  const share = [0, 1].map((half) => alphas(half).filter((a) => a > alphaTest).length / ((width * height) / 2));
  const mipmaps = [];
  for (;;) {
    const scale = [1, 1];
    if (mipmaps.length && width > 1) {
      for (const half of [0, 1]) {
        const list = alphas(half);
        const kept = Math.max(1, Math.round(share[half] * list.length));
        const edge = (list[kept - 1] + (list[kept] ?? 0)) / 2; // this many texels must pass
        scale[half] = edge > 0 ? alphaTest / edge : 1;
      }
    }
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const alpha = texels[i * 4 + 3];
      for (let c = 0; c < 3; c++) data[i * 4 + c] = alpha > 0 ? toSrgb(Math.min(1, texels[i * 4 + c] / alpha)) : 0;
      data[i * 4 + 3] = Math.min(255, 255 * alpha * scale[i % width >= width / 2 ? 1 : 0]);
    }
    mipmaps.push({ data, width, height });
    if (width === 1 && height === 1) break;
    const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    const smaller = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < 4; k++) {
          const from = Math.min(height - 1, y * 2 + (k >> 1)) * width + Math.min(width - 1, x * 2 + (k & 1));
          for (let c = 0; c < 4; c++) smaller[(y * w + x) * 4 + c] += texels[from * 4 + c] / 4;
        }
      }
    }
    [texels, width, height] = [smaller, w, h];
  }
  const texture = new THREE.DataTexture(mipmaps[0].data, canvas.width, canvas.height);
  texture.mipmaps = mipmaps;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Draw text squeezed to fit a width. */
function fitText(g, text, x, y, width, size, style = 'bold') {
  g.font = `${style} ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y, width);
}

/** 2 m of brickwork: 8 bricks by 24 courses. */
export function createBrickTexture() {
  const size = 512;
  const [canvas, g] = canvasOf(size);
  const rng = createRng('texture', 'brick2');
  g.fillStyle = '#a8a29a';
  g.fillRect(0, 0, size, size);
  const courses = 24;
  const h = size / courses;
  const w = size / 8;
  for (let row = 0; row < courses; row++) {
    for (let i = -1; i < 8; i++) {
      const x = i * w + (row % 2 ? w / 2 : 0);
      const v = rng.chance(0.08) ? rng.int(120, 160) : rng.int(196, 246);
      const warm = rng.int(0, 16);
      for (const dx of i < 0 ? [0, size] : [0]) {
        g.fillStyle = `rgb(${v},${v - warm},${v - warm * 1.4})`;
        g.fillRect(x + dx + 1.5, row * h + 1.5, w - 3, h - 3);
        g.fillStyle = rgb(255, 0.12);
        g.fillRect(x + dx + 1.5, row * h + 1.5, w - 3, 2);
        g.fillStyle = rgb(0, 0.16);
        g.fillRect(x + dx + 1.5, row * h + h - 4, w - 3, 2.5);
      }
    }
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rgb(rng.chance(0.5) ? 0 : 255, 0.07);
    g.fillRect(rng.int(0, size), rng.int(0, size), 2, 2);
  }
  return toTexture(canvas, { repeat: true });
}

/** Ground-floor units, 4 by 4. Index order matches SHOP_UNITS. */
export const SHOP_UNITS = {
  grocery: 0, laundry: 1, diner: 2, hardware: 3,
  shutter: 4, taggedShutter: 5, stoop: 6, lobby: 7,
  bar: 8, electronics: 9, bakery: 10, boarded: 11,
  dock: 12, service: 13, barred: 14, garage: 15,
};

/**
 * Colour atlas plus a mask: red marks glass, green marks things that glow, blue marks wall
 * that should take the building's own colour. A unit is 512 x 512 and covers one bay.
 */
export function createShopAtlas() {
  const U = 512;
  const [canvas, g] = canvasOf(U * 4);
  const [maskCanvas, m] = canvasOf(U * 4);
  m.fillStyle = '#000';
  m.fillRect(0, 0, U * 4, U * 4);
  const rng = createRng('texture', 'shops');
  const both = (color, mask) => (x, y, w, h) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
    m.fillStyle = mask;
    m.fillRect(x, y, w, h);
  };
  const solid = (color) => both(color, '#000');
  const wall = both('#c9c5bd', '#00f');
  const glass = both('#20282c', '#f00');
  const glow = (color) => both(color, '#0f0');

  const brickwork = (x, y, w, h) => {
    wall(x, y, w, h);
    for (let row = 0; row * 11 < h; row++) {
      for (let bx = row % 2 ? -21 : 0; bx < w; bx += 42) {
        const from = Math.max(0, bx);
        const to = Math.min(w, bx + 40);
        if (to <= from) continue;
        const v = rng.int(176, 232);
        g.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
        g.fillRect(x + from, y + row * 11, to - from, Math.min(9.5, h - row * 11));
      }
    }
  };
  /** Glass in a frame, with bars every `panes`. */
  const window = (x, y, w, h, frame, panes = 1) => {
    solid(frame)(x - 9, y - 9, w + 18, h + 18);
    glass(x, y, w, h);
    for (let i = 1; i < panes; i++) solid(frame)(x + (w * i) / panes - 4, y, 8, h);
  };
  const door = (x, y, w, h, frame, glazed = true) => {
    solid(frame)(x - 7, y - 7, w + 14, h + 7);
    solid(shade(frame, -18))(x, y, w, h);
    if (glazed) glass(x + 14, y + 18, w - 28, h * 0.66);
    solid('#b5a98a')(x + w - 24, y + h * 0.5, 7, 46);
    solid('#6d6a64')(x + 6, y + h - 26, w - 12, 18);
  };
  const shutter = (x, y, w, h, color) => {
    solid(shade(color, -40))(x - 8, y - 14, w + 16, h + 14);
    for (let row = 0; row < h; row += 13) {
      solid(shade(color, rng.int(-6, 6)))(x, y + row, w, 9);
      solid(shade(color, -34))(x, y + row + 9, w, 4);
    }
  };
  const poster = (x, y, w, h) => {
    solid(rng.pick(['#d8cfb2', '#c86a45', '#5c7f86', '#d9b04c', '#ddd9d0']))(x, y, w, h);
    g.fillStyle = rng.pick(['#2b2b2b', '#7c2d25', '#f2eee4']);
    fitText(g, rng.pick(['SALE', 'OPEN', '2 FOR 1', 'FRESH', 'HOT']), x + w / 2, y + h * 0.35, w * 0.85, h * 0.32);
    g.fillRect(x + w * 0.15, y + h * 0.62, w * 0.7, 3);
    g.fillRect(x + w * 0.2, y + h * 0.75, w * 0.6, 3);
  };
  /** Lettering on glass: opaque in the mask too, so the shader keeps it. */
  const lettering = (color, ...where) => {
    for (const [c, ink] of [[g, color], [m, '#000']]) {
      c.fillStyle = ink;
      fitText(c, ...where);
    }
  };
  const front = (color, plinth = shade(color, -30)) => {
    solid(color)(0, 0, U, U);
    solid(shade(color, 18))(0, 0, U, 8);
    solid(shade(color, -28))(0, 96, U, 8);
    solid(plinth)(0, U - 66, U, 66);
    for (const x of [0, U - 26]) {
      solid(shade(color, 10))(x, 104, 26, U - 104);
      solid(shade(color, -22))(x + 22, 104, 4, U - 104);
    }
  };

  const units = {
    grocery() {
      front('#4f6a58');
      window(48, 128, 270, 300, '#39473f', 3);
      door(356, 128, 108, 384, '#39473f');
      poster(60, 140, 62, 84);
      poster(238, 330, 66, 84);
      poster(150, 350, 60, 66);
    },
    laundry() {
      front('#8d9aa0');
      window(44, 122, 296, 318, '#dfe3e2', 2);
      door(376, 122, 100, 390, '#dfe3e2');
      glow('#cfe4e6')(60, 136, 264, 12);
      lettering('#e8ecec', 'WASH  DRY  FOLD', 192, 410, 260, 30);
    },
    diner() {
      front('#7b3b34', '#5b5a58');
      window(44, 132, 190, 262, '#c4bdae', 2);
      window(330, 132, 140, 262, '#c4bdae', 1);
      door(246, 122, 78, 390, '#c4bdae');
      for (let x = 0; x < U; x += 32) for (let row = 0; row < 2; row++) solid((x / 32 + row) % 2 ? '#c9c2b4' : '#5a2c28')(x, U - 66 + row * 20, 32, 20);
    },
    hardware() {
      front('#6f6552');
      window(40, 120, 176, 320, '#3f3a30', 2);
      window(296, 120, 176, 320, '#3f3a30', 2);
      door(226, 120, 60, 392, '#3f3a30');
      for (let i = 0; i < 5; i++) solid(rng.pick(['#8d7a55', '#a14c36', '#56636a']))(52 + i * 32, 380 - rng.int(0, 40), 24, 60);
    },
    shutter() {
      front('#66686a');
      shutter(36, 124, 440, 380, '#8b8f90');
      solid('#4c4f50')(236, 480, 40, 12);
    },
    taggedShutter() {
      front('#57504a');
      shutter(36, 124, 440, 380, '#7f8078');
      g.save();
      g.beginPath();
      g.rect(36, 124, 440, 380);
      g.clip();
      tag(g, rng, GRAFFITI_WORDS[0], 256, 320, 400, 170, '#9fb6b0', '#33464a');
      g.restore();
    },
    stoop() {
      brickwork(0, 0, U, U);
      solid('#b9b2a4')(150, 84, 212, 26);
      solid('#a39c8f')(160, 110, 192, 402);
      door(186, 132, 140, 330, '#3b4a45');
      glass(190, 112, 132, 18);
      solid('#8f897d')(150, 462, 212, 50);
      solid('#767065')(150, 486, 212, 4);
      window(34, 156, 84, 170, '#cfcabd', 1);
      window(394, 156, 84, 170, '#cfcabd', 1);
      for (const x of [34, 394]) for (let i = 1; i < 6; i++) solid('#2f3234')(x + i * 14, 156, 4, 170);
      glow('#f3dfae')(340, 140, 12, 20);
      solid('#7b7f80')(372, 380, 34, 50);
    },
    lobby() {
      front('#8c8a84', '#5e5d5a');
      window(40, 112, 110, 400, '#33383b', 1);
      window(362, 112, 110, 400, '#33383b', 1);
      door(166, 112, 86, 400, '#33383b');
      door(260, 112, 86, 400, '#33383b');
      glow('#f0e4c2')(170, 100, 172, 7);
    },
    bar() {
      front('#2f3233', '#232526');
      window(54, 150, 160, 210, '#54402f', 2);
      window(330, 150, 128, 210, '#54402f', 2);
      door(228, 124, 88, 388, '#54402f', false);
      glow('#d8593f')(84, 196, 100, 10);
      glow('#d8593f')(84, 236, 60, 10);
      glow('#5fa39a')(356, 200, 74, 10);
    },
    electronics() {
      front('#3f5566');
      window(44, 126, 300, 306, '#22282c', 3);
      door(378, 122, 96, 390, '#22282c');
      for (const [x, y] of [[62, 330], [164, 330], [262, 330]]) glow(rng.pick(['#5b7e90', '#6d7f78', '#4f6b80']))(x + 8, y + 10, 48, 32);
      for (let i = 0; i < 10; i++) solid('#8c9092')(48 + i * 30, 126, 3, 306);
    },
    bakery() {
      front('#b59f7c', '#7d6a50');
      window(52, 134, 236, 250, '#6a4f38', 2);
      door(338, 122, 116, 390, '#6a4f38');
      lettering('#f0e2c4', 'BREAD  COFFEE', 170, 176, 200, 30);
      for (let i = 0; i < 6; i++) solid(rng.pick(['#b98949', '#c89d5c', '#9b6b38']))(62 + i * 37, 352, 28, 22);
    },
    boarded() {
      brickwork(0, 0, U, U);
      solid('#5a554d')(0, 0, U, 98);
      for (const [x, w] of [[40, 200], [272, 200]]) {
        solid('#4a453d')(x - 8, 118, w + 16, 330);
        for (let i = 0; i < 4; i++) {
          solid(rng.pick(['#9a8562', '#8c7a5c', '#a59070']))(x, 124 + i * 80, w, 74);
          for (const nx of [10, w - 14]) solid('#4d4538')(x + nx, 156 + i * 80, 4, 4);
        }
      }
      for (let i = 0; i < 5; i++) poster(rng.int(50, 380), rng.int(150, 300), 78, 108);
    },
    dock() {
      wall(0, 0, U, U);
      solid('#7d7970')(0, U - 40, U, 40);
      shutter(56, 86, 400, 392, '#8f8a7a');
      for (let i = 0; i < 6; i++) solid(i % 2 ? '#2b2b29' : '#b8953f')(40, 280 + i * 34, 14, 34), solid(i % 2 ? '#2b2b29' : '#b8953f')(458, 280 + i * 34, 14, 34);
      solid('#25282a')(70, 440, 60, 40);
      solid('#25282a')(382, 440, 60, 40);
      glow('#f3dfae')(240, 48, 34, 16);
    },
    service() {
      brickwork(0, 0, U, U);
      solid('#9a9488')(0, U - 46, U, 46);
      solid('#3d4143')(80, 156, 150, 356);
      solid('#5a6265')(88, 164, 134, 348);
      solid('#33383a')(196, 330, 14, 40);
      solid('#c9c4b5')(116, 214, 76, 44);
      g.fillStyle = '#7c2d25';
      fitText(g, 'KEEP CLEAR', 154, 236, 66, 16);
      solid('#6b7073')(300, 210, 130, 96);
      for (let i = 0; i < 7; i++) solid('#3c4144')(308, 220 + i * 12, 114, 5);
      solid('#7f8385')(462, 0, 16, U);
      solid('#62676a')(456, 150, 28, 8);
      solid('#62676a')(456, 380, 28, 8);
      solid('#8a8d8b')(300, 380, 46, 60);
      solid('#8a8d8b')(356, 380, 46, 60);
      glow('#f3dfae')(140, 130, 30, 12);
    },
    barred() {
      brickwork(0, 0, U, U);
      solid('#9a9488')(0, U - 46, U, 46);
      for (const x of [70, 300]) {
        solid('#c0b9aa')(x - 12, 128, 166, 16);
        window(x, 150, 142, 190, '#bdb6a6', 2);
        solid('#c0b9aa')(x - 12, 350, 166, 14);
        for (let i = 1; i < 8; i++) solid('#2f3234')(x + i * 18, 150, 5, 190);
        for (const y of [180, 300]) solid('#2f3234')(x, y, 142, 5);
      }
    },
    garage() {
      wall(0, 0, U, U);
      solid('#6f6b64')(0, 0, U, 44);
      solid('#7d7970')(0, U - 40, U, 40);
      for (const x of [34, 272]) {
        shutter(x, 92, 206, 386, '#6d7f86');
        for (let i = 0; i < 3; i++) glass(x + 14 + i * 62, 200, 52, 44);
      }
    },
  };
  for (const [name, index] of Object.entries(SHOP_UNITS)) {
    const x = (index % 4) * U;
    const y = Math.floor(index / 4) * U;
    for (const c of [g, m]) {
      c.save();
      c.beginPath();
      c.rect(x, y, U, U);
      c.clip();
      c.translate(x, y);
    }
    units[name]();
    // Street dirt: splashes at the bottom, streaks from ledges.
    for (let i = 0; i < 46; i++) {
      g.fillStyle = rgb(20, rng.range(0.02, 0.08));
      g.fillRect(rng.range(0, U), rng.range(90, 300), rng.range(2, 9), rng.range(30, 200));
    }
    const splash = g.createLinearGradient(0, U - 130, 0, U);
    splash.addColorStop(0, 'rgba(24,22,18,0)');
    splash.addColorStop(1, 'rgba(24,22,18,0.55)');
    g.fillStyle = splash;
    g.fillRect(0, U - 130, U, 130);
    g.restore();
    m.restore();
  }
  return { shops: toTexture(canvas), shopMask: toTexture(maskCanvas, { srgb: false }) };
}

function shade(hex, amount) {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, v + amount)));
  return `rgb(${c.join(',')})`;
}

/** Lettering drawn by hand-made strokes: fat outline, fill, highlight, drips. */
function tag(g, rng, word, cx, cy, width, height, fill, line) {
  const step = width / word.length;
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.05);
  g.lineJoin = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [stroke, color] of [[30, 'rgba(225,225,215,0.75)'], [18, line], [0, fill]]) {
    [...word].forEach((letter, i) => {
      g.save();
      g.translate((i + 0.5) * step - width / 2, Math.sin(i * 2.1) * height * 0.07);
      g.rotate(Math.sin(i * 1.7 + 1) * 0.16);
      g.scale(1.12, 1.25);
      g.font = `900 ${Math.min(height * 0.72, step * 1.45)}px ${FONT}`;
      if (stroke) {
        g.strokeStyle = color;
        g.lineWidth = stroke;
        g.strokeText(letter, 0, 0);
      } else {
        g.fillStyle = color;
        g.fillText(letter, 0, 0);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(-step * 0.2, -height * 0.24, step * 0.18, 5);
      }
      g.restore();
    });
  }
  g.fillStyle = line;
  for (let i = 0; i < 7; i++) g.fillRect(rng.range(-width / 2, width / 2), height * 0.18, 3, rng.range(8, height * 0.34));
  g.restore();
}

const SIZE = 2048;
const rect = (x, y, w, h) => [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];
const tiles = {};
['edge', 'blob', 'manhole', 'drain', 'oil', 'tar', 'leaves', 'crackA'].forEach((name, i) => (tiles[name] = rect(i * 256, 0, 256, 256)));
['paper', 'cup', 'crackB', 'litter', 'poster0', 'poster1', 'poster2', 'poster3'].forEach((name, i) => (tiles[name] = rect(i * 256, 256, 256, 256)));
for (let i = 0; i < 4; i++) tiles[`tag${i}`] = rect(i * 512, 512, 512, 256);
tiles.tag4 = rect(0, 768, 512, 256);
tiles.arrow = rect(512, 768, 128, 256);
tiles.busStop = rect(640, 768, 128, 256);
tiles.carrier0 = rect(1024, 768, 352, 64);
tiles.fuel = rect(1376, 768, 160, 64);
tiles.carrier1 = rect(1536, 768, 512, 64);
const STREETS = [...STREET_NAMES.z, ...STREET_NAMES.x, ...STREET_NAMES.d];
const SMALL_SIGN = 28; // nine of them in the gap beside the bus stop sign
const streetCell = (i) => (i < 12 ? [1024 + (i % 4) * 256, 832 + Math.floor(i / 4) * 64] : [768, 768 + (i - 12) * SMALL_SIGN]);
STREETS.forEach((name, i) => {
  const [x, y] = streetCell(i);
  tiles[`street:${name}`] = rect(x, y, 256, i < 12 ? 64 : SMALL_SIGN);
});
for (let i = 0; i < 32; i++) tiles[`sign${i}`] = rect((i % 4) * 512, 1024 + Math.floor(i / 4) * 128, 512, 128);

/** Texture rectangles in the decal atlas: [u0, v0, u1, v1]. */
export const DECALS = tiles;

/** Everything stuck flat onto something else: dirt, covers, litter, posters, tags and signs. */
export function createDecalAtlas() {
  const [canvas, g] = canvasOf(SIZE);
  const rng = createRng('texture', 'decals');
  const cell = (x, y, w, h, draw) => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw();
    g.restore();
  };
  cell(0, 0, 256, 256, () => {
    const fade = g.createLinearGradient(0, 256, 0, 0);
    for (const [at, a] of [[0, 0.75], [0.2, 0.42], [0.5, 0.15], [1, 0]]) fade.addColorStop(at, rgb(8, a));
    g.fillStyle = fade;
    g.fillRect(0, 0, 256, 256);
  });
  cell(256, 0, 256, 256, () => {
    const fade = g.createRadialGradient(128, 128, 0, 128, 128, 127);
    for (const [at, a] of [[0, 0.8], [0.35, 0.58], [0.7, 0.18], [1, 0]]) fade.addColorStop(at, rgb(8, a));
    g.fillStyle = fade;
    g.fillRect(0, 0, 256, 256);
  });
  cell(512, 0, 256, 256, () => {
    const disc = (r, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(128, 128, r, 0, 7);
      g.fill();
    };
    disc(124, 'rgba(38,38,38,0.55)');
    disc(112, '#4b4a47');
    disc(102, '#5d5b57');
    g.fillStyle = '#3b3a38';
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (Math.hypot(i, j) < 4.4) g.fillRect(128 + i * 21 - 6, 128 + j * 21 - 6, 12, 12);
    g.fillStyle = '#26282a';
    g.fillRect(40, 122, 18, 12);
    g.fillRect(198, 122, 18, 12);
  });
  cell(768, 0, 256, 256, () => {
    g.fillStyle = 'rgba(30,30,30,0.5)';
    g.fillRect(6, 46, 244, 164);
    g.fillStyle = '#56585a';
    g.fillRect(16, 56, 224, 144);
    g.fillStyle = '#101214';
    for (let i = 0; i < 9; i++) g.fillRect(28 + i * 23, 66, 13, 124);
  });
  cell(1024, 0, 256, 256, () => {
    for (let i = 0; i < 16; i++) {
      const x = 128 + rng.range(-50, 50);
      const y = 128 + rng.range(-50, 50);
      const r = rng.range(14, 60);
      const drop = g.createRadialGradient(x, y, 0, x, y, r);
      drop.addColorStop(0, 'rgba(12,12,14,0.32)');
      drop.addColorStop(1, 'rgba(12,12,14,0)');
      g.fillStyle = drop;
      g.fillRect(0, 0, 256, 256);
    }
  });
  cell(1280, 0, 256, 256, () => {
    // Tar seams around a repair.
    g.strokeStyle = 'rgba(16,17,18,0.8)';
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * 4;
      const side = Math.floor(t) % 4;
      const f = t - Math.floor(t);
      const [x, y] = [[f, 0], [1, f], [1 - f, 1], [0, 1 - f]][side];
      g[i ? 'lineTo' : 'moveTo'](14 + x * 228 + rng.range(-3, 3), 14 + y * 228 + rng.range(-3, 3));
    }
    g.fillStyle = 'rgba(28,29,31,0.45)';
    g.fill();
    g.stroke();
  });
  cell(1536, 0, 256, 256, () => {
    for (let i = 0; i < 34; i++) {
      g.save();
      g.translate(rng.range(16, 240), rng.range(16, 240));
      g.rotate(rng.range(0, 6.28));
      g.fillStyle = rng.pick(['#8a5a30', '#a37636', '#6e4a2c', '#7c7040', '#5a4630']);
      g.beginPath();
      g.ellipse(0, 0, rng.range(5, 9), rng.range(2.5, 4.5), 0, 0, 7);
      g.fill();
      g.restore();
    }
  });
  const crack = (branches) => {
    g.lineCap = 'round';
    const run = (x, y, angle, length, width) => {
      for (let k = 0; k < length; k++) {
        const nx = x + Math.cos(angle) * 7;
        const ny = y + Math.sin(angle) * 7;
        g.strokeStyle = `rgba(20,20,22,${0.5 * (1 - k / length) + 0.12})`;
        g.lineWidth = width * (1 - k / length) + 0.6;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        x = nx;
        y = ny;
        angle += rng.range(-0.5, 0.5);
        if (width > 1.3 && rng.chance(0.12)) run(x, y, angle + rng.pick([-1, 1]) * rng.range(0.5, 1.1), length * 0.4, width * 0.6);
      }
    };
    for (let i = 0; i < branches; i++) run(128, 128, (i / branches) * 6.28 + rng.range(-0.4, 0.4), 15, 1.9);
  };
  cell(1792, 0, 256, 256, () => crack(2));
  cell(512, 256, 256, 256, () => crack(4));
  cell(0, 256, 256, 256, () => {
    g.translate(128, 128);
    g.rotate(0.3);
    g.fillStyle = '#c9c6bb';
    g.beginPath();
    g.moveTo(-70, -84);
    g.lineTo(62, -92);
    g.lineTo(76, 70);
    g.lineTo(20, 92);
    g.lineTo(-78, 82);
    g.fill();
    g.fillStyle = 'rgba(40,40,40,0.55)';
    g.fillRect(-52, -66, 98, 14);
    for (let i = 0; i < 9; i++) for (const x of [-54, 6]) g.fillRect(x, -40 + i * 12, 46, 3);
  });
  cell(256, 256, 256, 256, () => {
    g.translate(128, 128);
    g.rotate(-0.7);
    g.fillStyle = '#d2cdc0';
    g.beginPath();
    g.moveTo(-34, -70);
    g.lineTo(34, -70);
    g.lineTo(24, 66);
    g.lineTo(-24, 66);
    g.fill();
    g.fillStyle = '#7d4a38';
    g.fillRect(-30, -26, 60, 36);
    g.fillStyle = '#e4e0d6';
    g.fillRect(-38, -78, 76, 14);
  });
  cell(768, 256, 256, 256, () => {
    for (let i = 0; i < 16; i++) {
      g.save();
      g.translate(rng.range(24, 232), rng.range(24, 232));
      g.rotate(rng.range(0, 6.28));
      g.fillStyle = rng.pick(['#b8b4a8', '#8f8c84', '#9c5743', '#5d7480', '#c2ad71']);
      g.fillRect(-rng.range(3, 14), -rng.range(2, 6), rng.range(6, 26), rng.range(3, 12));
      g.restore();
    }
  });
  POSTER_LINES.forEach(([a, b], i) => {
    cell(1024 + i * 256, 256, 256, 256, () => {
      const [paper, ink] = [['#cfc6ab', '#7a2c22'], ['#5f7f86', '#e8e2d2'], ['#26282a', '#d8a24a'], ['#d9d5ca', '#2d2f31']][i];
      g.fillStyle = paper;
      g.fillRect(34, 6, 188, 244);
      g.fillStyle = ink;
      fitText(g, a, 128, 44, 164, 44, '900');
      fitText(g, b, 128, 218, 164, 40, '900');
      g.save();
      g.translate(128, 130);
      if (i === 0) for (let k = 0; k < 4; k++) g.fillRect(-58 + k * 32, -40 + k * 9, 20, 78 - k * 14);
      if (i === 1) {
        g.beginPath();
        g.moveTo(-64, 12);
        g.lineTo(64, 12);
        g.lineTo(46, 40);
        g.lineTo(-46, 40);
        g.fill();
        g.fillRect(-26, -22, 52, 30);
      }
      if (i === 2) for (let k = 0; k < 5; k++) g.fillRect(-66 + k * 14, -40 + k * 18, 132 - k * 28, 9);
      if (i === 3) g.fillRect(-40, -34, 80, 64);
      g.restore();
      // Torn corner and wrinkles.
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(222, 250);
      g.lineTo(150 + i * 14, 250);
      g.lineTo(190, 226);
      g.lineTo(222, 180 + i * 10);
      g.fill();
      g.globalCompositeOperation = 'source-atop';
      for (let k = 0; k < 9; k++) {
        g.fillStyle = rgb(k % 2 ? 255 : 0, 0.07);
        g.fillRect(34 + rng.range(0, 180), 0, rng.range(2, 9), 256);
      }
    });
  });
  const inks = [['#a9bdb4', '#27474b'], ['#c08a55', '#3a2a2a'], ['#b7b3c2', '#3c3552'], ['#cfcbb8', '#6b2d28'], ['#8fa37c', '#22301f']];
  GRAFFITI_WORDS.forEach((word, i) => {
    const [x, y] = i < 4 ? [i * 512, 512] : [0, 768];
    cell(x, y, 512, 256, () => tag(g, rng, word, 256, 122, 440, 200, ...inks[i]));
  });
  cell(512, 768, 128, 256, () => {
    g.fillStyle = 'rgba(190,189,180,0.85)';
    g.fillRect(54, 90, 20, 156);
    g.beginPath();
    g.moveTo(64, 8);
    g.lineTo(104, 96);
    g.lineTo(24, 96);
    g.fill();
  });
  cell(640, 768, 128, 256, () => {
    g.fillStyle = '#2f4d63';
    g.fillRect(8, 8, 112, 240);
    g.fillStyle = '#e6e3d8';
    fitText(g, 'BUS', 64, 50, 96, 46, '900');
    for (let i = 0; i < 4; i++) g.fillRect(24, 100 + i * 32, 80, 14);
    g.fillStyle = '#2f4d63';
    ['4', '11', '27', '30'].forEach((n, i) => fitText(g, n, 64, 108 + i * 32, 70, 14));
  });
  CARRIER_NAMES.forEach((name, i) => cell(1024 + i * 512, 768, i ? 512 : 352, 64, () => {
    g.fillStyle = 'rgba(226,223,212,0.88)';
    fitText(g, name, i ? 256 : 176, 34, i ? 490 : 340, 62, '900');
  }));
  cell(1376, 768, 160, 64, () => {
    g.fillStyle = '#fff3ca';
    g.fillRect(0, 0, 160, 64);
    g.fillStyle = '#962a1c';
    fitText(g, PLACE_NAMES.fuel.toUpperCase(), 80, 34, 150, 32, '900');
  });
  STREETS.forEach((name, i) => {
    const [x, y] = streetCell(i);
    const h = i < 12 ? 64 : SMALL_SIGN;
    cell(x, y, 256, h, () => {
      g.fillStyle = '#d9d9d0';
      g.fillRect(0, 0, 256, h);
      g.fillStyle = '#2d5144';
      g.fillRect(3, 3, 250, h - 6);
      g.fillStyle = '#e6e5dc';
      fitText(g, name, 128, h / 2 + 1, 226, h * 0.62);
    });
  });
  const signs = [['#31483f', '#e6dcc0'], ['#e0dccf', '#33516a'], ['#4d2a26', '#e7c985'], ['#22272b', '#d9d6cc'], ['#5b4a35', '#f0e6cd'], ['#c9bfa6', '#6d2b23'], ['#2f4358', '#e9e4d6'], ['#7d3128', '#f1e8d8']];
  SHOP_NAMES.forEach((name, i) => {
    cell((i % 4) * 512, 1024 + Math.floor(i / 4) * 128, 512, 128, () => {
      const [back, ink] = signs[(i * 5 + (i >> 2)) % signs.length];
      g.fillStyle = back;
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = ink;
      g.lineWidth = i % 3 ? 3 : 0.01;
      g.strokeRect(9, 9, 494, 110);
      g.fillStyle = ink;
      fitText(g, i % 4 === 1 ? name : name.toUpperCase(), 256, 66, 460, i % 2 ? 58 : 66, i % 4 === 1 ? 'italic bold' : 'bold');
      for (let k = 0; k < 26; k++) {
        g.fillStyle = rgb(rng.chance(0.6) ? 20 : 200, 0.08);
        g.fillRect(rng.range(0, 512), rng.range(0, 60), rng.range(2, 12), rng.range(20, 100));
      }
    });
  });
  return toTexture(canvas);
}

/** Left half: a leaf cluster with a solid corner for bark. Right half: grass blades. */
export function createFoliageTexture(alphaTest = LEAF_EDGE) {
  const [canvas, g] = canvasOf(512, 256);
  const rng = createRng('texture', 'foliage');
  // Leaves thick in the middle and one by one at the rim, which goes in and out: no disc, so the card behind them is not seen.
  for (let i = 0; i < 330; i++) {
    const a = rng.range(0, 6.28);
    const rim = 92 + 15 * Math.sin(a * 3 + 1) + 9 * Math.sin(a * 7 + 2);
    const r = rng.next() ** 0.72 * rim;
    const long = rng.range(6.5, 10.5);
    const v = rng.int(125, 225) + (r / rim) * 25;
    g.save();
    g.translate(128 + Math.cos(a) * r, 116 + Math.sin(a) * r);
    g.rotate(a + rng.range(-1.6, 1.6));
    for (const [side, tone] of [[-1, 1], [1, 0.82]]) { // the halves of a leaf catch the light differently
      g.fillStyle = `rgb(${v * tone},${v * tone},${v * tone * 0.87})`;
      g.beginPath();
      g.moveTo(-long, 0);
      g.quadraticCurveTo(-long * 0.1, side * long * 0.92, long, 0);
      g.fill();
    }
    g.restore();
  }
  g.fillStyle = '#fff';
  g.fillRect(0, 232, 24, 24);
  for (let i = 0; i < 64; i++) {
    const x = rng.range(276, 492);
    const lean = (x - 384) * rng.range(0.1, 0.35) + rng.range(-16, 16);
    const top = rng.range(20, 170);
    const v = rng.int(130, 245);
    g.fillStyle = `rgb(${v},${v},${v * 0.82})`;
    g.beginPath();
    g.moveTo(x - 4, 256);
    g.quadraticCurveTo(x, (256 + top) / 2, x + lean, top);
    g.quadraticCurveTo(x + 4, (256 + top) / 2, x + 5, 256);
    g.fill();
  }
  return toCutoutTexture(canvas, alphaTest);
}

/** Sixteen number plates, 4 by 4. */
export function createPlateAtlas() {
  const [canvas, g] = canvasOf(512, 256);
  const rng = createRng('texture', 'plates');
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 128;
    const y = Math.floor(i / 4) * 64;
    g.fillStyle = '#d5d2c4';
    g.fillRect(x, y, 128, 64);
    g.fillStyle = '#33516a';
    fitText(g, PLATE_REGION, x + 64, y + 11, 100, 14);
    const pick = () => letters[rng.int(0, letters.length - 1)];
    fitText(g, `${pick()}${pick()}${pick()} ${rng.int(100, 999)}`, x + 64, y + 40, 116, 38);
  }
  return toTexture(canvas);
}
