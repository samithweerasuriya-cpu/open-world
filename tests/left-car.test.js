import { createLeftCar } from '../src/activities/left-car.js';
import { LEFT_CAR } from '../src/config.js';
import { assert } from './run.js';

const setup = () => {
  const position = { x: 0, y: 1, z: 0 };
  const vehicle = { placements: 0 };
  const said = [];
  const quit = (what) => (why) => {
    said.push(why);
    what.phase = 'idle';
    what.active = false;
  };
  const race = { phase: 'running', vehicleId: 7 };
  const runs = { active: false, ownCar: true, vehicleId: null };
  race.quit = quit(race);
  runs.quit = quit(runs);
  const ctx = {
    race, runs, player: { state: { vehicleId: 7 } },
    entities: { get: (id, part) => (part === 'vehicle' ? vehicle : { current: { position }, render: { position } }) },
    plan: { terrain: { waterDepth: (x, y) => Math.max(0, -1 - y) } },
  };
  const left = createLeftCar(ctx);
  return { ctx, race, runs, position, vehicle, said, left, wait: (seconds) => { for (let i = 0; i < seconds * 60; i++) left.fixedUpdate(1 / 60); } };
};

export default async function (test) {
  await test('who leaves the car of a race has a minute to come back', () => {
    const s = setup();
    s.wait(5);
    assert(s.left.vehicleId === null && s.left.position === null, 'nobody has left');
    s.ctx.player.state.vehicleId = null;
    s.wait(LEFT_CAR.seconds - 2);
    assert(s.left.vehicleId === 7 && s.left.seconds <= 3 && s.said.length === 0, `${s.left.seconds} s left`);
    s.ctx.player.state.vehicleId = 7;
    s.wait(1);
    s.ctx.player.state.vehicleId = 9; // another car does not count, and the minute begins again
    s.wait(LEFT_CAR.seconds - 2);
    assert(s.race.phase === 'running', 'ended too early');
    s.wait(3);
    assert(s.race.phase === 'idle' && s.said.length === 1 && s.left.vehicleId === null, 'does not end');
  });

  await test('a race or round ends when its car is in deep water or was set elsewhere, but breaking things needs no certain car', () => {
    for (const lose of [(s) => (s.position.y = -4), (s) => (s.vehicle.placements += 1)]) {
      const s = setup();
      Object.assign(s.race, { phase: 'idle' });
      Object.assign(s.runs, { active: true, vehicleId: 7 });
      s.ctx.player.state.vehicleId = null;
      s.wait(1);
      assert(s.runs.active, 'ended at once');
      lose(s);
      s.wait(1);
      assert(!s.runs.active && /gone/.test(s.said[0]), 'goes on without its car');
    }
    const s = setup();
    s.race.phase = 'idle';
    Object.assign(s.runs, { active: true, ownCar: false, vehicleId: 7 });
    s.ctx.player.state.vehicleId = null;
    s.wait(LEFT_CAR.seconds + 5);
    assert(s.runs.active && s.left.vehicleId === null, 'a smash run ends');
  });
}
