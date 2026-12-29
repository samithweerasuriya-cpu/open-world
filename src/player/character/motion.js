import { BONES } from './rig.js';

/**
 * Recorded movement: for each clip a list of joint turns, 30 a second, as tools/make-people.py writes them. Pure
 * numbers, no Three.js. A frame is COUNT turns of four numbers, then the sway, rise and push of the hips in leg lengths.
 */
export const COUNT = Object.keys(BONES).length;
export const FRAME = COUNT * 4 + 3;
const HIPS = COUNT * 4;
const TURN = 1 / 32767;
const SHIFT = 1 / 16384;

/** @returns {Float32Array} room for one frame */
export const createFrame = () => new Float32Array(FRAME);

/** @param {{ meta: any, lists: Record<string, Int16Array> }} file read with readPacked */
export function createMotion({ meta, lists }) {
  const clips = {};
  for (const clip of meta.clips) clips[clip.id] = { ...clip, turns: lists[`${clip.id}.turns`], hips: lists[`${clip.id}.hips`] };

  /** @param {number} at 0..1 through the clip; loops go round, others stop at the end */
  const sample = (out, clip, at) => {
    const { frames, turns, hips, loop } = clip;
    const f = loop ? (((at % 1) + 1) % 1) * frames : Math.max(0, Math.min(1, at)) * (frames - 1);
    const a = Math.floor(f) % frames;
    const b = loop ? (a + 1) % frames : Math.min(frames - 1, a + 1);
    const t = f - Math.floor(f);
    const i = a * COUNT * 4;
    const j = b * COUNT * 4;
    for (let k = 0; k < HIPS; k++) out[k] = (turns[i + k] + (turns[j + k] - turns[i + k]) * t) * TURN;
    for (let k = 0; k < 3; k++) out[HIPS + k] = (hips[a * 3 + k] + (hips[b * 3 + k] - hips[a * 3 + k]) * t) * SHIFT;
    return out;
  };

  /** Mix a second frame in; turns take the short way round. */
  const mix = (out, other, amount) => {
    if (amount <= 0) return out;
    for (let q = 0; q < HIPS; q += 4) {
      const dot = out[q] * other[q] + out[q + 1] * other[q + 1] + out[q + 2] * other[q + 2] + out[q + 3] * other[q + 3];
      const sign = dot < 0 ? -1 : 1;
      let length = 0;
      for (let k = q; k < q + 4; k++) {
        out[k] += (other[k] * sign - out[k]) * amount;
        length += out[k] * out[k];
      }
      length = 1 / Math.sqrt(length || 1);
      for (let k = q; k < q + 4; k++) out[k] *= length;
    }
    for (let k = HIPS; k < FRAME; k++) out[k] += (other[k] - out[k]) * amount;
    return out;
  };

  const gaits = { m: null, f: null };
  for (const sex in gaits) gaits[sex] = meta.clips.filter((c) => c.sex === sex && c.speed > 0).map((c) => clips[c.id]).sort((a, b) => a.speed - b.speed);
  const other = createFrame();

  return {
    clips,
    sample,
    mix,
    /** Metres of one full stride for a leg of this length, so feet do not slide. */
    stride(sex, speed, leg) {
      const list = gaits[sex];
      const [a, b, t] = between(list, speed);
      return (list[a].stride + (list[b].stride - list[a].stride) * t) * leg;
    },
    /** Walking and running: the two clips nearest in speed, foot by foot at the same moment. */
    gait(out, sex, speed, phase) {
      const list = gaits[sex];
      const [a, b, t] = between(list, speed);
      sample(out, list[a], phase);
      return t > 0.001 ? mix(out, sample(other, list[b], phase), t) : out;
    },
  };
}

const found = [0, 0, 0];
function between(list, speed) {
  let a = 0;
  while (a < list.length - 1 && list[a + 1].speed <= speed) a++;
  const b = Math.min(list.length - 1, a + 1);
  found[0] = a;
  found[1] = b;
  found[2] = a === b ? 0 : Math.max(0, Math.min(1, (speed - list[a].speed) / (list[b].speed - list[a].speed)));
  return found;
}

/**
 * Lay a frame over the pose the bones have.
 * @param {import('three').Bone[]} bones
 * @param {number} leg length of the leg in metres
 * @param {number} hipY height of the hips at rest
 */
export function applyFrame(bones, frame, weight, leg, hipY) {
  if (weight <= 0.001) return;
  for (let i = 0; i < COUNT; i++) {
    const q = bones[i].quaternion;
    const k = i * 4;
    const sign = q.x * frame[k] + q.y * frame[k + 1] + q.z * frame[k + 2] + q.w * frame[k + 3] < 0 ? -weight : weight;
    const keep = 1 - weight;
    q.set(q.x * keep + frame[k] * sign, q.y * keep + frame[k + 1] * sign, q.z * keep + frame[k + 2] * sign, q.w * keep + frame[k + 3] * sign).normalize();
  }
  const { position } = bones[0];
  position.x += (frame[HIPS] * leg - position.x) * weight;
  position.y += (hipY + frame[HIPS + 1] * leg - position.y) * weight;
  position.z += (frame[HIPS + 2] * leg - position.z) * weight;
}
