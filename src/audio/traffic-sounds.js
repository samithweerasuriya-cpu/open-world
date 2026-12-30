import { cycleSeconds } from './loop-synth.js';
import { ENGINES } from './loops.js';
import { AUDIO, ENGINE, HORN, PASSING } from './spec.js';

const TYPES = Object.keys(ENGINES);
const IDS = [...TYPES.map((type) => `engine-${type}-0-coast`), 'roll-hard', 'horn'];
const [ROLL, BLAST] = [TYPES.length, TYPES.length + 1];

/** The cars of others: the nearest few have a voice each, with engine, tyres and horn, where they are. */
export function createTrafficSounds(ctx, mixer) {
  const voices = Array.from({ length: ctx.phone ? PASSING.voices.phone : PASSING.voices.other }, () => ({ loops: mixer.createLoops(IDS, 'effects', true), car: null, fade: 0 }));
  const near = [];
  return {
    voices,
    update(dt) {
      const { active } = ctx.traffic;
      const e = ctx.camera.matrixWorld.elements;
      near.length = 0;
      for (const car of active) {
        const p = car.transform.render.position;
        car.heard = Math.hypot(p.x - e[12], p.y - e[13], p.z - e[14]) - (car.honk > 0 ? 40 : 0);
        if (car.state === 'drive' && car.heard < PASSING.far) near.push(car);
      }
      near.sort((a, b) => a.heard - b.heard);
      near.length = Math.min(near.length, voices.length);
      for (const voice of voices) if (voice.car && !near.includes(voice.car)) {
        voice.loops.stop();
        voice.loops.update();
        if (!voice.loops.running) voice.car = null;
      }
      for (const car of near) {
        let voice = voices.find((v) => v.car === car);
        if (!voice) {
          voice = voices.find((v) => !v.car);
          if (!voice) continue;
          voice.car = car;
        }
        const { loops } = voice;
        const { type } = car.vehicle;
        const engine = ENGINE[type].recording ?? type;
        const p = car.transform.render.position;
        const distance = Math.hypot(p.x - e[12], p.y - e[13], p.z - e[14]);
        const carry = distance >= PASSING.far ? 0 : Math.min(1, PASSING.near / distance) * (1 - distance / PASSING.far);
        const side = ((p.x - e[12]) * e[0] + (p.y - e[13]) * e[1] + (p.z - e[14]) * e[2]) / (distance + 1.5);
        const speed = Math.abs(car.v);
        const lowest = ENGINES[engine].speeds[0];
        const rpm = lowest * (0.85 + Math.min(1.5, (speed % 7) * 0.09 + speed * 0.035) + Math.max(0, car.push) * 0.08);
        const cutoff = 700 + 5000 * carry;
        for (let i = 0; i < TYPES.length; i++) loops.set(i, TYPES[i] === engine ? PASSING.engine * carry * (0.6 + Math.max(0, car.push) * 0.2) : 0, cycleSeconds(lowest) / cycleSeconds(rpm), cutoff);
        loops.set(ROLL, PASSING.roll * carry * Math.min(1.2, speed / 14), 0.8 + Math.min(0.5, speed / 40), cutoff * 1.3);
        const horn = HORN[type];
        const loud = distance >= PASSING.hornFar ? 0 : Math.min(1, PASSING.hornNear / distance) * (1 - distance / PASSING.hornFar);
        loops.set(BLAST, car.honk > 0 ? horn.level * loud : 0, horn.rate * (0.96 + (car.id % 5) * 0.02), horn.cutoff);
        loops.place(AUDIO.width * side);
        loops.start(0.3);
        loops.update();
      }
    },
  };
}
