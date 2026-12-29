import { writePacked } from '/repo/src/core/packed.js';
import { clip, fingersOf, person } from './convert.js';

/** Clips of tools/make-people.py, for men and women. */
const CLIPS = {
  idle: ['idle_neutral_02', { loop: true }],
  look: ['idle_look_around_01', {}],
  shift: ['idle_shake_leg_01', {}],
  breathe: ['idle_breathe_01', { loop: true }],
  walk: ['walk_neutral_01', { loop: true, moving: true }],
  brisk: ['walk_fast_01', { loop: true, moving: true }],
  jog: ['run_slow_01', { loop: true, moving: true }],
  run: ['run_neutral_01', { loop: true, moving: true }],
  sprint: ['run_fast_01', { loop: true, moving: true }],
};

export default async function (send, { people, levels }) {
  const meta = { people: [], levels: levels.length + 1 };
  const lists = {};
  const rest = {};
  const fingers = {};
  const log = [];
  for (const sex of ['m', 'f']) fingers[sex] = await fingersOf(`/source/anim/${sex}_idle_neutral_02.fbx`, 3);
  for (const [i, { source, id, sex }] of people.entries()) {
    const p = await person(`/source/fbx/${source}.fbx`, fingers[sex], levels);
    rest[sex] ??= p.rest;
    meta.people.push({ id, sex, height: p.height, joints: p.joints.map((j) => j.map((v) => +v.toFixed(4))) });
    lists[`${i}.position`] = ['i16', p.vertices.position.map((v) => Math.round(v * 16000))];
    lists[`${i}.normal`] = ['i8', p.vertices.normal.map((v) => Math.round(v * 127))];
    lists[`${i}.uv`] = ['u16', p.vertices.uv.map((v) => Math.round((v - Math.floor(v - 1e-6)) * 65535))];
    lists[`${i}.skin`] = ['u8', p.vertices.skin];
    lists[`${i}.share`] = ['u8', p.vertices.share];
    lists[`${i}.part`] = ['u8', p.vertices.part];
    p.indices.forEach((index, level) => (lists[`${i}.index.${level}`] = ['u16', index]));
    log.push(`${id}: ${p.vertices.part.length} vertices, triangles ${p.indices.map((x) => x.length / 3)}, ${p.height.toFixed(2)} m`);
  }
  await send('people', writePacked(meta, lists));
  const motion = { clips: [] };
  const turns = {};
  for (const sex of ['m', 'f']) {
    for (const [name, [source, how]] of Object.entries(CLIPS)) {
      const c = await clip(`/source/anim/${sex}_${source}.fbx`, rest[sex], how);
      const id = `${sex}.${name}`;
      motion.clips.push({ id, sex, name, frames: c.frames, seconds: c.frames / 30, loop: Boolean(how.loop), speed: +c.speed.toFixed(3), stride: +c.stride.toFixed(4) });
      turns[`${id}.turns`] = ['i16', c.turns.map((v) => Math.round(v * 32767))];
      turns[`${id}.hips`] = ['i16', c.hips.map((v) => Math.round(v * 16384))];
      log.push(`${id}: ${c.frames} frames, ${c.speed.toFixed(2)} m/s, stride ${c.stride.toFixed(2)} legs, hips ${Math.min(...c.hips.filter((_, k) => k % 3 === 1)).toFixed(3)}..${Math.max(...c.hips.filter((_, k) => k % 3 === 1)).toFixed(3)}`);
    }
  }
  await send('motion', writePacked(motion, turns));
  await send('log', log.join('\n'));
}
