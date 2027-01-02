import * as THREE from 'three';
import { BOUNDS } from './regions.js';
import { createRng } from '../core/rng.js';
import { GeoBuilder } from './geo-builder.js';
import { AIR_GLSL, shared, SHARED_GLSL } from './shader-kit.js';

/** Rows of far blocks behind the hills: distance from the middle of the map, how many, tallest, and how much haze takes away. */
const ROWS = [
  { away: 640, count: 34, low: 52, high: 88, haze: 0.62 },
  { away: 780, count: 38, low: 74, high: 120, haze: 0.74 },
];
/** The far shore looks the same from the boardwalk at BEACH as it did when it stood nearer. */
const BEACH = -240;
const FAR_SHORE = 2.4;
const FROM = -120; // metres; further west is the sea

/**
 * The rest of the city, behind the hills and across the water: outlines in the haze that nobody can reach. One mesh, no shadows,
 * no colliders, and gone in thick weather.
 */
export function createSkyline(scene, seed) {
  const g = new GeoBuilder({ alpha: true }); // alpha holds the haze
  const rng = createRng(seed, 'skyline');
  for (const { away, count, low, high, haze } of ROWS) {
    for (const side of ['north', 'south', 'east']) {
      for (let i = 0; i < count; i++) {
        const along = side === 'east' ? (i / count - 0.5) * 2 * away : FROM + (i / count) * (away - FROM);
        // Groups of towers with low roofs between them.
        const group = Math.max(0, Math.sin(along * 0.011 + away) * 0.6 + rng.range(-0.25, 0.5));
        const height = low * rng.range(0.6, 1) + (high - low) * group;
        const [w, d] = [rng.range(14, 34), rng.range(14, 30)];
        const off = away + rng.range(-25, 25);
        const [x, z] = side === 'east' ? [BOUNDS.east + off - 500, along] : [along, side === 'north' ? BOUNDS.north - off + 500 : BOUNDS.south + off - 500];
        g.alpha = Math.min(0.95, haze + rng.range(-0.05, 0.05));
        g.box(x, -5, z, w, height, d, 0xffffff);
        if (rng.chance(0.4)) g.box(x, height - 5, z, w * 0.55, rng.range(4, 14), d * 0.55, 0xffffff);
        else if (rng.chance(0.12)) g.box(x, height - 5, z, 1.6, rng.range(12, 26), 1.6, 0xffffff, { topX: 0.3, topZ: 0.3 });
      }
    }
  }
  // Across the water: low hills, harbour sheds and two cranes. Drawn larger and further out below, past the edge of the map.
  const shore = g.position.length;
  for (let i = 0; i < 9; i++) {
    g.alpha = 0.8;
    const z = (i - 4) * 175 + rng.range(-40, 40);
    g.box(-1010, -5, z, 90, rng.range(34, 62), rng.range(260, 380), 0xffffff, { topX: 20, topZ: 70 });
  }
  for (let i = 0; i < 26; i++) {
    g.alpha = 0.5 + rng.range(-0.08, 0.1);
    const z = (i - 13) * 52 + rng.range(-12, 12);
    const long = rng.range(24, 56);
    const high = rng.chance(0.2) ? rng.range(20, 34) : rng.range(7, 13);
    g.box(-800 + rng.range(-20, 20), -3, z, 20, high, long, 0xffffff);
    if (high < 14) g.box(-800, high - 3, z, 20, 4, long, 0xffffff, { topX: 2 });
  }
  g.alpha = 0.42;
  g.box(-775, -4, 0, 8, 4.6, 1300, 0xffffff);
  for (const z of [-150, 175]) {
    for (const [dx, dz] of [[-9, -10], [9, -10], [-9, 10], [9, 10]]) g.box(-772 + dx, 0, z + dz, 3, 40, 3, 0xffffff);
    g.box(-772, 38, z + 14, 6, 4, 84, 0xffffff);
    g.box(-772, 42, z, 3, 18, 3, 0xffffff);
    g.box(-772, 42, z - 16, 9, 7, 12, 0xffffff);
    g.box(-772, 26, z + 40, 5, 3, 9, 0xffffff);
  }

  const at = g.position.data;
  for (let i = shore; i < g.position.length; i += 3) {
    at[i] = BEACH + (at[i] - BEACH) * FAR_SHORE;
    at[i + 1] *= at[i + 1] > 0 ? FAR_SHORE : 1;
    at[i + 2] *= FAR_SHORE;
  }

  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `
      attribute vec4 color;
      varying vec3 vAt;
      varying vec3 vOut;
      varying float vHaze;
      void main() {
        vAt = position;
        vOut = normal;
        vHaze = color.a;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999); // it may lie further away than the camera sees
      }`,
    fragmentShader: `
      varying vec3 vAt;
      varying vec3 vOut;
      varying float vHaze;
      ${SHARED_GLSL}
      ${AIR_GLSL}
      void main() {
        vec3 at = vAt.x < -1000.0 ? vAt / ${FAR_SHORE.toFixed(1)} : vAt;
        vec3 slate = uHorizon * vec3(0.5, 0.56, 0.62) * (0.88 + 0.24 * abs(vOut.x));
        // Storeys, only as a hint.
        slate *= 0.94 + 0.06 * step(0.45, fract(at.y / 3.6)) * smoothstep(0.9, 0.3, fwidth(at.y / 3.6));
        // Behind the hills (34 m high) towers rise out of the haze instead of standing on it. It is thickest near the ground, and in bad weather everywhere.
        float haze = clamp(vHaze + 0.3 * smoothstep(100.0, 30.0, at.y) * step(-1000.0, vAt.x) + 0.3 * smoothstep(70.0, 10.0, at.y) + uMist * 1.6 + uRain * 0.25, 0.0, 1.0);
        vec3 col = mix(slate, uHorizon, haze);
        if (uNight > 0.0) {
          vec2 room = vec2((at.x + at.z) / 4.5, at.y / 3.6);
          vec2 w = fwidth(room);
          float home = step(0.84, hash1(floor(room))) * step(max(abs(fract(room.x) - 0.5), abs(fract(room.y) - 0.5)), 0.34);
          col += vec3(0.42, 0.27, 0.12) * mix(home, 0.07, smoothstep(0.4, 1.0, max(w.x, w.y))) * uNight * (1.0 - haze) * 1.6;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += airTint(normalize(vAt - cameraPosition)) * haze;
      }`,
  });
  const mesh = new THREE.Mesh(g.build(), material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 49; // just before the sky, after everything that may hide it
  scene.add(mesh);
  return mesh;
}
