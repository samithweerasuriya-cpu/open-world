import { RUNS } from '../config.js';
import { createCharacter } from '../player/character/character.js';

const LOOKS = [
  { hair: 'bun', build: 'slim', sleeves: 'long', colors: { skin: 0x8a5c42, hair: 0x2c211b, top: 0x6e3b34, trousers: 0x384150 } },
  { hair: 'crop', build: 'broad', sleeves: 'long', colors: { skin: 0xcaa285, hair: 0x6d6a66, top: 0x34445c, trousers: 0x2b2d30 } },
  { hair: 'bob', build: 'slim', sleeves: 'short', colors: { skin: 0xb48a6e, hair: 0x5b3d25, top: 0x3c5247, trousers: 0x5b5243 } },
];
const CLOTH = [0.95, 0.9, 0.85];

/** The taxi's passengers: one stands beside the road until the car stops there, and is seen again for a moment where the ride ends. */
export function createPassengers(ctx) {
  const { runs, scene, plan, events } = ctx;
  const { stops } = runs.plans.taxi;
  const people = LOOKS.map(() => null); // made when the first ride begins
  const state = { speed: 0, grounded: true, rise: 0, seated: 0, crouch: 0, steer: 0, turn: 0, tired: 0, bend: 0, groundAt: null, limbs: null, seat: 0.45, atTable: 0 };
  let left = 0; // seconds somebody who got out is still there

  const figure = (i) => {
    if (people[i]) return people[i];
    const character = createCharacter(LOOKS[i]);
    ctx.people.dress(character, ctx.people.others[(i * 3 + 1) % ctx.people.others.length], CLOTH);
    character.root.visible = false;
    scene.add(character.root);
    return (people[i] = character);
  };
  events.on('run_step', ({ kind, step }) => {
    if (kind === 'taxi' && step % 2 === 0) left = RUNS.taxi.stays;
  });
  events.on('run_finished', ({ kind }) => {
    if (kind === 'taxi') left = RUNS.taxi.stays;
  });
  return {
    people,
    update(dt) {
      left = Math.max(0, left - dt);
      const rides = runs.kind === 'taxi' && runs.phase !== 'idle';
      const waits = rides && runs.active && runs.index % 2 === 0 ? runs.index : -1;
      const out = rides && left > 0 ? (runs.active ? runs.index - 1 : stops.length - 1) : -1;
      for (let i = 0; i < people.length; i++) {
        const at = waits >> 1 === i ? waits : out >> 1 === i ? out : -1;
        if (at < 0) {
          if (people[i]) people[i].root.visible = false;
          continue;
        }
        const { root } = figure(i);
        const { x, z, yaw } = stops[at].stand;
        const far = Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z);
        root.visible = far < ctx.quality.viewDistance;
        if (!root.visible) continue;
        root.position.set(x, plan.terrain.height(x, z), z);
        root.rotation.y = yaw;
        people[i].update(dt, state, far);
      }
    },
  };
}
