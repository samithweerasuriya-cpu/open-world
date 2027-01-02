/**
 * The waves of the open water, one sum of moving swells for everything: the picture in atmosphere.js bends its surface by them and the
 * motorboat floats on them, so that what carries it is what is seen. Flat at the beach, low between the docks, higher outside and in
 * bad weather. Without Three.js.
 */
import { ISLAND, offIsland } from './island.js';

/** dir: where a swell runs to, long: metres from crest to crest, share: of the full height, turn: where it starts. */
const SWELLS = [
  { dir: [0.94, 0.34], long: 41, share: 0.46, turn: 0 },
  { dir: [0.8, -0.6], long: 24, share: 0.28, turn: 1.9 },
  { dir: [0.28, 0.96], long: 14.5, share: 0.17, turn: 4.1 },
  { dir: [0.99, -0.14], long: 8.2, share: 0.09, turn: 2.6 },
].map(({ dir, long, share, turn }) => {
  const k = (2 * Math.PI) / long;
  return { kx: dir[0] * k, kz: dir[1] * k, pace: Math.sqrt(9.81 * k), share, turn };
});
/** calm, rough: metres from the middle to a crest far out on a quiet day, and how much a storm adds. harbour: the share of it between the docks. near, far: metres from the shore where it begins and is full. */
export const SEA_WAVES = { calm: 0.3, rough: 0.62, harbour: 0.3, near: [3, 45], far: [115, 380], seen: [70, 115] };

const ramp = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** @param {number} seaward metres from the shore line */
export const shelterAt = (seaward) => SEA_WAVES.harbour * ramp(...SEA_WAVES.near, seaward) + (1 - SEA_WAVES.harbour) * ramp(...SEA_WAVES.far, seaward);

/** Height over the still water. @param {number} time seconds, counted in fixed steps @param {number} power metres, see `wavePower` @param {number} shoreX */
export function waveHeight(x, z, time, power, shoreX) {
  let sum = 0;
  for (const s of SWELLS) sum += s.share * Math.sin(x * s.kx + z * s.kz - time * s.pace + s.turn);
  return sum * power * shelterAt(Math.min(shoreX - x, offIsland(x, z)));
}

/** Metres from the middle to the highest crest. @param {{ rain: number, storm: number }} weather */
export const wavePower = ({ rain = 0, storm = 0 }) => SEA_WAVES.calm + SEA_WAVES.rough * Math.min(1, 0.35 * rain + 0.75 * storm);

const f = (v) => v.toFixed(5);
/** The same for the vertex shader: `seaWave(p)` gives height in x, slope along x and z in yz. Needs uSeaTime, uWaves, uShoreX. */
export const ISLAND_GLSL = `
  float offIsland(vec2 p) {
    vec2 q = abs(p - vec2(${f(ISLAND.x)}, ${f(ISLAND.z)})) - vec2(${f(ISLAND.halfX - ISLAND.round)}, ${f(ISLAND.halfZ - ISLAND.round)});
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(ISLAND.round)};
  }`;
export const WAVES_GLSL = `
  ${ISLAND_GLSL}
  uniform float uSeaTime, uWaves;
  vec3 seaWave(vec2 p) {
    float s = min(uShoreX - p.x, offIsland(p));
    float full = uWaves * (${f(SEA_WAVES.harbour)} * smoothstep(${SEA_WAVES.near.map(f).join(', ')}, s) + ${f(1 - SEA_WAVES.harbour)} * smoothstep(${SEA_WAVES.far.map(f).join(', ')}, s));
    vec3 sum = vec3(0.0);
    float a;
    ${SWELLS.map((s) => `a = p.x * ${f(s.kx)} + p.y * ${f(s.kz)} - uSeaTime * ${f(s.pace)} + ${f(s.turn)}; sum += ${f(s.share)} * vec3(sin(a), cos(a) * ${f(s.kx)}, cos(a) * ${f(s.kz)});`).join('\n    ')}
    return sum * full;
  }`;
