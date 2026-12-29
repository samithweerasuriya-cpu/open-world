import * as THREE from 'three';
import { NEON } from '../config.js';
import { NEON_WORDS } from '../names.js';
import { createRng } from '../core/rng.js';
import { GeoBuilder } from './geo-builder.js';
import { extend } from './shader-kit.js';
import { shopSigns } from './shop-fronts.js';

/** Strokes of each letter in a box 1 wide and 2 high, from the bottom left. */
const LETTERS = {
  A: [[0, 0, 0.5, 2], [0.5, 2, 1, 0], [0.2, 0.75, 0.8, 0.75]],
  B: [[0, 0, 0, 2], [0, 2, 0.8, 1.9], [0.8, 1.9, 0.8, 1.1], [0.8, 1.1, 0, 1], [0.8, 1.1, 1, 0.8], [1, 0.8, 1, 0.2], [1, 0.2, 0, 0]],
  D: [[0, 0, 0, 2], [0, 2, 0.7, 1.8], [0.7, 1.8, 1, 1.3], [1, 1.3, 1, 0.7], [1, 0.7, 0.7, 0.2], [0.7, 0.2, 0, 0]],
  E: [[1, 0, 0, 0], [0, 0, 0, 2], [0, 2, 1, 2], [0, 1, 0.8, 1]],
  I: [[0.5, 0, 0.5, 2]],
  N: [[0, 0, 0, 2], [0, 2, 1, 0], [1, 0, 1, 2]],
  O: [[0.3, 0, 0, 0.5], [0, 0.5, 0, 1.5], [0, 1.5, 0.3, 2], [0.3, 2, 0.7, 2], [0.7, 2, 1, 1.5], [1, 1.5, 1, 0.5], [1, 0.5, 0.7, 0], [0.7, 0, 0.3, 0]],
  P: [[0, 0, 0, 2], [0, 2, 0.8, 1.9], [0.8, 1.9, 1, 1.5], [1, 1.5, 0.8, 1.1], [0.8, 1.1, 0, 1]],
  R: [[0, 0, 0, 2], [0, 2, 0.8, 1.9], [0.8, 1.9, 1, 1.5], [1, 1.5, 0.8, 1.1], [0.8, 1.1, 0, 1], [0.4, 1, 1, 0]],
  S: [[0, 0.3, 0.3, 0], [0.3, 0, 0.8, 0], [0.8, 0, 1, 0.4], [1, 0.4, 0.8, 0.9], [0.8, 0.9, 0.2, 1.1], [0.2, 1.1, 0, 1.6], [0, 1.6, 0.3, 2], [0.3, 2, 0.9, 1.8]],
  T: [[0.5, 0, 0.5, 2], [0, 2, 1, 2]],
};
const { letter, tube, out, height } = NEON;

/** One word down a board, letters below each other, both sides of it, with a tube around. */
function signGeometry(word) {
  const g = new GeoBuilder();
  const high = word.length * letter.apart + 0.2;
  const wide = letter.width + 0.26;
  g.box(0, -high / 2, 0, wide, high, 0.1, NEON.board);
  const line = (x0, y0, x1, y1, z, hex) => {
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [nx, ny] = [(-(y1 - y0) / length) * tube, ((x1 - x0) / length) * tube];
    const points = [[x0 - nx, y0 - ny, z], [x1 - nx, y1 - ny, z], [x1 + nx, y1 + ny, z], [x0 + nx, y0 + ny, z]];
    if (z < 0) points.reverse();
    g.quad(...points, hex);
  };
  for (const side of [-1, 1]) {
    const z = side * 0.065;
    [...word].forEach((char, i) => {
      const y = high / 2 - 0.1 - (i + 1) * letter.apart + (letter.apart - letter.height) / 2;
      for (const [x0, y0, x1, y1] of LETTERS[char]) {
        const at = (x) => (x - 0.5) * letter.width * side;
        line(at(x0), y + (y0 / 2) * letter.height, at(x1), y + (y1 / 2) * letter.height, z * 1, 0xffffff);
      }
    });
    const [w, h] = [wide / 2 - 0.05, high / 2 - 0.05];
    for (const [a, b, c, d] of [[-w, -h, w, -h], [w, -h, w, h], [w, h, -w, h], [-w, h, -w, -h]]) line(a * side, b, c * side, d, z, 0xffffff);
  }
  return { geometry: g.build(), high };
}

/** Where a neon sign hangs, always the same in the same city: { word, x, y, z, yaw, color, glow, wide }. */
export function planNeon(plan) {
  const signs = [];
  for (const { buildings } of plan.chunks.values()) {
    for (const b of buildings) {
      const rng = createRng(plan.seed, 'neon', b.x.toFixed(2), b.z.toFixed(2));
      const lit = shopSigns(b).filter(({ unit }) => unit in NEON_WORDS);
      if (!lit.length || !rng.chance(NEON.share)) continue;
      const { unit, x, z, outX, outZ } = rng.pick(lit);
      // Beside the shop's own sign and across the pavement, so that it reads from along the street.
      const px = x - outZ * NEON.beside + outX * out;
      const pz = z + outX * NEON.beside + outZ * out;
      const color = rng.int(0, NEON.colors.length - 1);
      const { r, g, b: blue } = new THREE.Color(NEON.colors[color]);
      signs.push({
        word: rng.pick(NEON_WORDS[unit]), x: px, y: b.tiers[0].y + height, z: pz, yaw: Math.atan2(-outZ, outX), color,
        glow: [r, g, blue].map((v) => v * NEON.strength), wide: NEON.glow,
      });
    }
  }
  return signs;
}

/**
 * Neon signs over bars, diners and the like: one draw call for each word. They glow by themselves at night and leave
 * no light on anything; the glow around them comes from city-lights.js.
 */
export function createNeon(scene, signs) {
  const reach = { value: 500 };
  const material = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    key: 'neon',
    uniforms: { uReach: reach },
    vertexHead: 'uniform float uReach;\n',
    vertexBody: 'if (distance(instanceMatrix[3].xyz, cameraPosition) > uReach) transformed = vec3(0.0, -1000.0, 0.0);',
    // White parts are tubes: the instance's colour is in them already. A few flicker now and then.
    color: `
      float lit = step(0.5, max(vColor.r, max(vColor.g, vColor.b)));
      float bad = step(0.85, hash1(floor(vWorld.xz / 9.0)));
      float on = 1.0 - bad * step(0.86, hash1(vec2(floor(uTime * 7.0), 3.0))) * 0.8;
      totalEmissiveRadiance += diffuseColor.rgb * lit * mix(0.12, 1.9 * on, uNight);`,
  });
  const words = [...new Set(signs.map(({ word }) => word))];
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const meshes = words.map((word) => {
    const own = signs.filter((sign) => sign.word === word);
    const { geometry } = signGeometry(word);
    const mesh = new THREE.InstancedMesh(geometry, material, own.length);
    own.forEach(({ x, y, z, yaw, color: k }, i) => {
      mesh.setMatrixAt(i, matrix.makeRotationY(yaw).setPosition(x, y, z));
      mesh.setColorAt(i, color.set(NEON.colors[k]));
    });
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  });
  return {
    meshes,
    signs,
    /** @param {number} metres beyond which the haze hides them */
    setReach(metres) {
      reach.value = metres;
    },
  };
}
