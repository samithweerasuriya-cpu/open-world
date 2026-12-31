import { POLICE } from '../src/config.js';
import { nearestRoad } from '../src/roads/nearest-road.js';
import { createAutopilot } from '../src/debug/benchmark.js';

/**
 * Scripted checks of the police in the real game. Open ./?debug=1, then in the console:
 *   (await import('./tests/chase-check.js')).situations()
 *   (await import('./tests/chase-check.js')).long()          half an hour of chases, about three minutes
 * They hold the save, so the player's records stay as they are.
 */
function createScene(game = window.openWorld) {
  const { police, chase, traffic, vehicles, player, entities } = game;
  game.resume();
  game.loop.paused = true;
  game.input.enabled = true;
  game.save.hold();
  game.vitals.health.least = 1; // crashes must not end the check
  traffic.setShare(1);
  game.walkers.setShare(1);
  const me = () => game.focus.position;
  const placeOf = (id) => entities.get(id, 'transform').current.position;
  const run = (seconds, each = null) => {
    for (let i = 0; i < seconds * 60; i++) {
      game.fixedStep(1 / 60);
      if (i % 20 === 0) game.renderFrame(1 / 3, 1, 1 / 3); // streets load from here
      if (each?.(i / 60)) return true;
    }
    return false;
  };
  const press = (action) => {
    game.input.press(action);
    run(1 / 60);
  };
  const own = (type = 'saloon') => [...entities.all('vehicle')].find(([id, vehicle]) => vehicle.type === type && !traffic.cars.some((car) => car.id === id))[0];
  const leave = () => player.state.vehicleId !== null && player.exitCar();
  const drive = (id) => {
    leave();
    const { x, z } = placeOf(id);
    game.world.preload(x, z);
    player.teleport(x + 2, 0.3, z);
    run(0.1);
    player.enterCar(id);
    game.events.emit('vehicle_entered', { vehicleId: id, driverId: player.id, position: { x, y: 0, z } }); // as when a person does it
    vehicles.returnToRoad(id);
    run(0.5);
  };
  const crime = (times = 1) => {
    for (let i = 0; i < times; i++) {
      const { drivenId } = vehicles;
      const car = drivenId === null ? null : { id: drivenId, type: entities.get(drivenId, 'vehicle').type, color: entities.get(drivenId, 'vehicle').slot.color.getHex() };
      police.hear({ crime: 'police', x: me().x, z: me().z, car }, true);
    }
  };
  /** What a person at the wheel does: hit somebody. Who sees it, and whether they call, is up to the people in the street. */
  let victims = 0;
  const hitSomebody = () => {
    const { x, z } = me();
    if (vehicles.drivenId !== null) game.events.emit('pedestrian_hit', { pedestrianId: `check-${(victims += 1)}`, vehicleId: vehicles.drivenId, impulse: 600, position: { x, y: 0, z } });
  };
  const nearest = () => Math.min(Infinity, ...chase.hunters.map((car) => Math.hypot(placeOf(car.id).x - me().x, placeOf(car.id).z - me().z)));
  /** Everything as at the beginning. */
  const rest = (seconds = 3) => {
    if (game.towing.state.vehicleId !== null) game.towing.release();
    police.end('off');
    leave();
    const { x, z } = game.plan.spawn.player;
    game.world.preload(x, z);
    player.teleport(x, 0.3, z);
    run(seconds);
  };
  return { game, me, run, press, own, leave, drive, crime, hitSomebody, nearest, rest, placeOf };
}

/** Everything that a chase could leave behind. */
function count({ game }) {
  const { world } = game.physics;
  let used = 0;
  world.bodies.forEach((body) => (used += body.isEnabled() ? 1 : 0));
  window.gc?.(); // with --js-flags=--expose-gc
  return {
    bodies: used, made: world.bodies.len(), // the pools keep what they have made once colliders: world.colliders.len(), joints: world.impulseJoints.len(),
    cars: [...game.entities.all('vehicle')].length, traffic: game.traffic.active.length, patrols: game.patrols.out.length, hunters: game.chase.hunters.length,
    geometries: game.renderer?.info.memory.geometries ?? 0, textures: game.renderer?.info.memory.textures ?? 0,
    megabytes: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576),
  };
}

/** What can go wrong around a chase. @returns {Promise<string[]>} one line each, beginning with `ok` or `FAILED` */
export async function situations(game, type = 'saloon') {
  const s = createScene(game);
  const { police, chase, traffic, vehicles, player, towing, plan } = s.game;
  const lines = [];
  let arrests = 0;
  const stop = s.game.events.on('player_arrested', () => (arrests += 1));
  const check = async (name, what) => {
    s.rest();
    try {
      lines.push(`ok      ${name}: ${what() ?? ''}`);
    } catch (error) {
      lines.push(`FAILED  ${name}: ${error.message}`);
    }
    await new Promise((done) => setTimeout(done));
  };
  const must = (condition, message) => {
    if (!condition) throw new Error(`${message} (${police.phase}, level ${police.level}, ${chase.hunters.length} hunters, driving ${vehicles.drivenId})`);
  };
  const clean = () => {
    must(police.phase === 'clear' && !police.level, 'not over');
    s.run(1);
    must(!chase.hunters.length && !chase.roadblock.now, 'somebody still hunts');
    must(!traffic.cars.some((car) => car.vehicle.siren || car.state === 'hunt' || car.state === 'block'), 'a car still acts as in a chase');
  };
  const id = s.own(type);

  await check('in and out again and again', () => {
    s.drive(id);
    s.crime(3);
    s.run(8);
    for (let i = 0; i < 16; i++) {
      if (police.phase === 'arrest') break;
      if (i % 2) player.enterCar(id);
      else player.exitCar();
      s.run(0.7);
    }
    must(police.level > 0 || police.phase === 'clear', 'the police have forgotten it');
    s.run(1, () => s.game.arrest.active);
    s.run(6);
    return `${police.phase}, ${s.nearest().toFixed(0)} m`;
  });
  await check('another car in a chase', () => {
    s.drive(id);
    const before = arrests; // they may catch the player before the other car is reached
    s.crime(3);
    s.run(6);
    const other = s.own('coupe');
    s.drive(other);
    must(vehicles.drivenId === other, 'not in the other car');
    s.run(20, () => arrests > before);
    const caught = arrests > before;
    must(caught || police.level > 0, 'forgotten');
    return caught ? 'caught' : `${police.phase}, they know ${police.lastSeen?.car?.type}`;
  });
  const hookPatrol = () => {
    const truck = s.own('towtruck');
    s.drive(truck);
    s.crime(2);
    let car = null;
    s.run(40, () => (car = chase.hunters.find((one) => one.body && Math.abs(one.v) < 0.5) ?? null));
    car ??= traffic.cars.find((one) => one.vehicle.type === 'patrol' && one.state !== 'away');
    must(car, 'no police car near');
    traffic.release(car.id);
    const { x, y, z } = s.placeOf(truck);
    for (let i = 0; i < 6 && towing.state.vehicleId !== car.id; i++) {
      // Behind the truck, which faces north; somebody may stand in the way there.
      vehicles.placeCar(truck, x, y + 0.2, z - i * 4, 0);
      vehicles.placeCar(car.id, x, y + 0.2, z - i * 4 + 7.2, 0);
      vehicles.ensureBody(car.id);
      s.run(0.8);
      if (towing.state.offered === car.id) s.press('hook');
    }
    must(towing.state.vehicleId === car.id, 'not on the hook');
    return car;
  };
  await check('a police car on the hook', () => {
    const car = hookPatrol();
    must(!chase.hunters.includes(car), 'it still hunts');
    s.run(3);
    towing.release();
    s.run(30);
    must(car.state === 'taken' || car.state === 'away', `it is ${car.state}`);
    police.end('off');
    clean();
    return `${car.state} afterwards`;
  });
  await check('arrest with a car on the hook', () => {
    hookPatrol();
    // They may lose somebody who stands in a side street: then there is a new crime.
    let tries = 0;
    do s.crime(1);
    while (!s.run(60, () => s.game.arrest.active) && (tries += 1) < 3);
    must(s.game.arrest.active, 'never caught');
    s.run(4);
    must(towing.state.vehicleId === null, 'still on the hook');
    must(vehicles.drivenId === null, 'still in the truck');
    const at = s.game.arrest.place();
    must(Math.hypot(at.x - s.me().x, at.z - s.me().z) < 3, 'not at the offices');
    clean();
    return tries ? `lost ${tries} times before` : '';
  });
  await check('R, once and twice', () => {
    s.drive(id);
    s.crime(3);
    s.run(6);
    for (let i = 0; i < 6; i++) {
      s.press('reset');
      s.run(0.4);
    }
    must(s.game.arrest.active || vehicles.drivenId === null || police.level > 0, 'R has ended it'); // R needs a standing car: they may catch it
    return police.phase;
  });
  await check('deep water', () => {
    const { terrain } = plan;
    let deep = null;
    for (let x = 0; x >= -1200 && !deep; x -= 10) for (let z = -300; z <= 300; z += 20) if (terrain.waterDepth(x, terrain.height(x, z), z) > 2.5) deep = { x, z };
    must(deep, 'no water');
    s.drive(id);
    s.crime(3);
    s.game.world.preload(deep.x, deep.z);
    vehicles.placeCar(id, deep.x, 1, deep.z, 0);
    s.run(15);
    must(terrain.waterDepth(s.me().x, s.me().y - 1, s.me().z) < 1, 'still in the water');
    must(!chase.hunters.some((car) => terrain.waterDepth(s.placeOf(car.id).x, s.placeOf(car.id).y - 0.5, s.placeOf(car.id).z) > 0.6), 'police in the water');
    return police.phase;
  });
  for (const [name, open, close] of [['photo mode', 'openPhoto', 'closePhoto'], ['the map', 'openMap', 'closeMap'], ['the menu', 'pause', 'resume']]) {
    s.rest();
    s.drive(id);
    s.crime(4);
    s.run(8);
    const now = () => JSON.stringify([police.phase, police.level, police.seconds, police.lastSeen, chase.hunters.map((car) => s.placeOf(car.id))]);
    const before = now();
    s.game[open]();
    await new Promise((done) => setTimeout(done, 1200));
    lines.push(`${now() === before ? 'ok      ' : 'FAILED  '}${name}: nothing moves on`);
    s.game[close]();
    await new Promise((done) => setTimeout(done, 1500)); // the browser may refuse the mouse, and says so only now
    s.game.resume();
    s.game.loop.paused = true;
  }
  await check('the setting off in a chase', () => {
    const { settings } = s.game;
    s.drive(id);
    s.crime(6);
    s.run(15);
    const { police: before } = settings.values;
    settings.values.police = false;
    s.run(0.1);
    clean();
    settings.values.police = before;
  });
  await check('out of sight', () => {
    s.drive(id);
    s.crime(1);
    s.run(6);
    s.leave();
    // Behind a house, and far enough that nobody comes past by chance at once.
    const from = { ...police.lastSeen };
    const far = ({ x, z }) => Math.hypot(x - from.x, z - from.z);
    const { places } = s.game.walkers;
    // From where the houses between are not known yet, simply far beyond what an officer can see.
    const spot = places.find((p) => far(p) > 170 && far(p) < 500 && !s.game.witnesses.freeView(from.x, 1.5, from.z, p.x, 1.5, p.z)) ?? places.find((p) => far(p) > 300 && far(p) < 700);
    must(spot, 'no such place');
    s.game.world.preload(spot.x, spot.z);
    player.teleport(spot.x, 0.4, spot.z);
    const seen = [];
    s.run(POLICE.lost + POLICE.search[0] + 4 * POLICE.cool + 20, () => {
      if (seen.at(-1) !== police.phase) seen.push(police.phase);
      return police.phase === 'clear';
    });
    must(seen.includes('search') && seen.includes('cooling') && police.phase === 'clear', `only ${seen}`);
    clean();
    return seen.join(', ');
  });
  lines.push(...(await beside(s.game)));
  s.rest();
  stop();
  return lines;
}

/**
 * On foot beside the street, in plain sight, where no police car gets to: officers come, catch who stands still and lose who runs.
 * @returns {Promise<string[]>}
 */
export async function beside(game, places = 6) {
  const s = createScene(game);
  const { police, player, plan, physics, witnesses, foot, traffic } = s.game;
  const lines = [];
  let arrests = 0;
  const stop = s.game.events.on('player_arrested', () => (arrests += 1));
  const road = {};
  const spots = [];
  // Open ground 18 to 30 m from the street, seen from there, and no two near each other.
  for (const segment of plan.network.segments) {
    if (spots.length >= places * 4) break;
    const [a, b] = [segment.points[0], segment.points.at(-1)];
    const far = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [mx, mz, nx, nz] = [(a.x + b.x) / 2, (a.z + b.z) / 2, -(b.z - a.z) / far, (b.x - a.x) / far];
    for (const out of [24, -24, 32, -32]) {
      const [x, z] = [mx + nx * (out + Math.sign(out) * segment.half), mz + nz * (out + Math.sign(out) * segment.half)];
      const y = plan.terrain.height(x, z);
      if (nearestRoad(plan.network, x, z, road).beyond < 18 || plan.terrain.waterDepth(x, y, z) > 0 || spots.some((one) => Math.hypot(one.x - x, one.z - z) < 90)) continue;
      spots.push({ x, z, mx, mz });
    }
  }
  let tried = 0;
  for (const spot of spots) {
    if (tried >= places) break;
    s.rest(0.5);
    s.game.world.preload(spot.x, spot.z);
    s.game.world.preload(spot.mx, spot.mz);
    player.teleport(spot.x, plan.terrain.height(spot.x, spot.z) + 0.3, spot.z);
    s.run(1.5);
    const { x, y, z } = s.me();
    const ground = physics.groundBelow(x, y, z, 5);
    if (ground === null || y - ground > 1.5 || !witnesses.freeView(spot.mx, 1.5, spot.mz, x, y + 0.6, z)) continue;
    tried += 1;
    const why = () => `${police.phase}, ${s.game.chase.hunters.map((car) => `${car.state} ${Math.hypot(s.placeOf(car.id).x - x, s.placeOf(car.id).z - z).toFixed(0)} m`)}`;
    const name = `beside the street at ${x.toFixed(0)}, ${z.toFixed(0)}`;
    for (const runs of [false, true]) {
      const before = arrests;
      s.rest(0.5);
      player.teleport(x, y + 0.1, z);
      s.run(1);
      s.crime(2);
      let [out, near, seconds, closest] = [null, null, 0, Infinity];
      s.run(75, (t) => {
        seconds = t;
        if (police.phase === 'clear') return true;
        if (police.phase === 'search' && t < 25) s.crime(1); // somebody sees them there all the time
        if (foot.out.length) out ??= t;
        for (const { transform } of foot.out) closest = Math.min(closest, Math.hypot(transform.current.position.x - s.me().x, transform.current.position.z - s.me().z));
        if (closest < 5) near ??= t;
        if (runs && near !== null) {
          // Away from the nearest one, as fast as the player can.
          const [one] = foot.out;
          if (one) {
            const [ox, oz] = [s.me().x - one.transform.current.position.x, s.me().z - one.transform.current.position.z];
            const away = Math.atan2(-ox, -oz);
            const free = (yaw) => [3, 7, 12].filter((r) => witnesses.freeView(s.me().x, s.me().y - 0.3, s.me().z, s.me().x - Math.sin(yaw) * r, s.me().y - 0.3, s.me().z - Math.cos(yaw) * r)).length;
            const ways = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6].map((turn) => ({ yaw: away + turn, worth: free(away + turn) - Math.abs(turn) }));
            s.game.cameraRig.face(ways.sort((p, q) => q.worth - p.worth)[0].yaw);
          }
          for (const action of ['forward', 'sprint']) s.game.input.simulate(action, true);
          if (t - near > 10) return true;
        }
        return arrests > before;
      });
      s.game.input.clear();
      const caught = arrests > before;
      const unseen = out === null && police.phase === 'search'; // something hides them from the street after all
      lines.push(`${unseen ? 'no view ' : caught !== runs ? 'ok      ' : 'FAILED  '}${name}, ${runs ? 'runs away' : 'stands still'}: ${caught ? 'caught' : 'not caught'} after ${seconds.toFixed(0)} s, first officer out ${out?.toFixed(0) ?? 'never'}, beside the player ${near?.toFixed(0) ?? 'never'}, closest ${closest.toFixed(1)} m, ${why()}`);
      s.run(4);
      police.end('off');
      s.run(1);
      const left = traffic.cars.filter((car) => car.halt || car.officerOut).length + foot.out.length;
      if (left) lines.push(`FAILED  ${name}: ${left} left behind`);
      await new Promise((done) => setTimeout(done));
    }
  }
  stop();
  return lines;
}

/**
 * Chases one after another: the car drives round the streets by itself, is caught now and then, and starts again.
 * @param {{ minutes?: number, level?: number, each?: number, type?: string }} options type: of the car; each: minutes of one chase; what is left behind is counted before and after
 */
export async function long({ minutes = 30, level = 5, each = 30, type = 'saloon', game } = {}) {
  const s = createScene(game);
  const { police, chase, traffic, events } = s.game;
  let listeners = 0;
  const { on } = events;
  events.on = (...args) => {
    listeners += 1;
    const off = on(...args);
    return () => {
      listeners -= 1;
      off();
    };
  };
  const id = s.own(type);
  const stats = { minutes, chases: 0, arrests: 0, hit: 0, hard: 0, roadblocks: 0, near: 0, hunted: 0, stoodMost: 0, stood: '', gaveUp: 0, long: [], calls: 0, old: 0, wrong: [], speeds: [], touched: [] };
  // Reports from the street: none from before an end, and an old one changes nothing that was seen since.
  let ended = 0;
  const { hear } = police;
  police.whenEnded(() => (ended = police.now));
  police.hear = (report, seen) => {
    const { lastSeen } = police;
    hear(report, seen);
    if (report.at === undefined || seen) return;
    stats.calls += 1;
    if (report.at < ended) stats.wrong.push(`${report.crime} from before the end`);
    if (!lastSeen || report.at >= lastSeen.at) return;
    stats.old += 1;
    if (police.lastSeen !== lastSeen) stats.wrong.push(`an old report of ${report.crime} changed what they know`);
  };
  const stops = [
    on('player_arrested', () => (stats.arrests += 1)),
    on('roadblock_set', () => (stats.roadblocks += 1)),
    on('pedestrian_hit', ({ vehicleId, impulse, pedestrianId }) => {
      const car = traffic.cars.find((one) => one.id === vehicleId);
      if (car?.vehicle.type !== 'patrol') return;
      stats.hit += 1;
      stats.speeds.push(+Math.abs(car.v).toFixed(1));
      const who = s.game.walkers.people[pedestrianId];
      stats.touched.push(`${Math.abs(car.v).toFixed(1)} m/s ${car.state}, ${who?.act}/${who?.react ?? '-'}, ${who && s.game.walkers.isPavement(who.x, who.z) ? 'pavement' : 'street'}, ${car.hunt?.met ?? ''}`);
      if (impulse > 700) stats.hard += 1;
    }),
  ];
  let played = 0;
  /** What a standing car has in front of it. */
  const waitsFor = ({ blocker }) => {
    if (!blocker) return 'nothing ahead';
    if (blocker.person) return 'a person ahead';
    return `behind ${blocker.car ? `${blocker.car.vehicle.type} ${blocker.id} ${blocker.car.state}` : `car ${blocker.id}${blocker.id === id ? ' of the player' : ''}`}`;
  };
  const stands = new Map();
  const watch = () => {
    played += 0.5;
    for (const car of traffic.active) {
      const still = Math.abs(car.v) < 0.3 && car.state !== 'parked' && car.state !== 'block';
      const seconds = still ? (stands.get(car) ?? 0) + 0.5 : 0;
      stands.set(car, seconds);
      if (seconds % 60 === 59.5) {
        const { x, z } = s.placeOf(car.id);
        const { rotation: r } = car.transform.current;
        stats.long.push(`${car.vehicle.type} ${car.id} ${car.state} ${car.why ?? ''} ${seconds + 0.5} s, upright ${(1 - 2 * (r.x * r.x + r.z * r.z)).toFixed(1)}, ${Math.hypot(x - s.me().x, z - s.me().z).toFixed(0)} m away at ${x.toFixed(0)},${z.toFixed(0)}, ${waitsFor(car)}, minute ${(played / 60).toFixed(1)}`);
      }
      if (seconds > stats.stoodMost) [stats.stoodMost, stats.stood] = [seconds, `${car.vehicle.type} ${car.id} ${car.state} ${car.why ?? ''} at ${s.placeOf(car.id).x.toFixed(0)},${s.placeOf(car.id).z.toFixed(0)}`];
    }
    if (chase.hunters.length) stats.hunted += 0.5;
    if (s.nearest() < 25) stats.near += 0.5;
  };
  // Warm: every pool has been used once.
  const round = async (seconds) => {
    s.drive(id);
    let pilot = createAutopilot(s.game, id);
    let was = { x: 9999, z: 0 };
    for (let t = 0; t < seconds; t += 0.5) {
      if (police.phase !== 'arrest' && police.level < level) {
        if (!police.level) stats.chases += 1;
        s.crime(1);
      }
      if (t % 7 === 3) s.hitSomebody();
      s.run(0.5, () => void pilot?.step());
      watch();
      // Shut in: whoever plays would give up or get out here, and not push for minutes.
      if (t % 10 === 0) {
        if (Math.hypot(s.me().x - was.x, s.me().z - was.z) < 25 && pilot && chase.hunters.length) {
          pilot.stop();
          pilot = null;
          s.run(8);
          stats.gaveUp += 1;
          if (s.game.vehicles.drivenId !== null && !s.game.arrest.active) pilot = createAutopilot(s.game, id);
        }
        was = { x: s.me().x, z: s.me().z };
      }
      if (s.game.vehicles.drivenId === null && !s.game.arrest.active) {
        was = { x: 9999, z: 0 };
        pilot?.stop();
        s.drive(id);
        pilot = createAutopilot(s.game, id);
      }
      if (t % 15 === 0) await new Promise((done) => setTimeout(done));
    }
    pilot?.stop();
    s.rest(1);
  };
  await round(90);
  s.rest(45);
  const before = { ...count(s), listeners };
  Object.assign(stats, { chases: 0, arrests: 0, hit: 0, hard: 0, roadblocks: 0, near: 0, hunted: 0, stoodMost: 0, stood: '', gaveUp: 0, long: [], calls: 0, old: 0, wrong: [], speeds: [], touched: [] });
  const began = performance.now();
  for (let done = 0; done < minutes; done += each) await round(each * 60);
  s.rest(45);
  const after = { ...count(s), listeners };
  for (const stop of stops) stop();
  events.on = on;
  police.hear = hear;
  return { stats, before, after, seconds: Math.round((performance.now() - began) / 1000) };
}
