import { AUDIO, SIREN } from './spec.js';

/** The sirens of the police: the two nearest are heard, each at its own point of rising and falling. */
export function createSiren(ctx, mixer) {
  const voices = [0, 1].map((i) => ({ loops: mixer.createLoops(['siren'], 'effects', true), car: null, at: i * 0.4 }));
  const near = [];
  return {
    voices,
    update(dt) {
      const e = ctx.camera.matrixWorld.elements;
      near.length = 0;
      for (const car of ctx.patrols?.cars ?? []) {
        if (!car.vehicle.siren) continue;
        const p = car.transform.render.position;
        car.sirenFar = Math.hypot(p.x - e[12], p.y - e[13], p.z - e[14]);
        if (car.sirenFar < SIREN.far) near.push(car);
      }
      near.sort((a, b) => a.sirenFar - b.sirenFar);
      near.length = Math.min(near.length, voices.length);
      for (const voice of voices) if (voice.car && !near.includes(voice.car)) voice.car = null;
      for (const car of near) if (!voices.some((voice) => voice.car === car)) voices.find((voice) => !voice.car).car = car;
      for (const voice of voices) {
        const { car, loops } = voice;
        if (!car) loops.stop(0.2);
        else {
          voice.at = (voice.at + dt / SIREN.cycle) % 1;
          const wave = 0.5 - 0.5 * Math.cos(voice.at * Math.PI * 2);
          const carry = Math.min(1, SIREN.near / car.sirenFar) * (1 - car.sirenFar / SIREN.far);
          const p = car.transform.render.position;
          loops.set(0, SIREN.level * carry, SIREN.pitch[0] + (SIREN.pitch[1] - SIREN.pitch[0]) * wave, 900 + SIREN.cutoff * carry);
          loops.place((AUDIO.width * ((p.x - e[12]) * e[0] + (p.y - e[13]) * e[1] + (p.z - e[14]) * e[2])) / (car.sirenFar + 1.5));
          loops.start(0.15);
        }
        loops.update();
      }
    },
  };
}
