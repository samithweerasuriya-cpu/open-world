import { BODIES } from '../src/vehicles/car-models.js';
/**
 * Scripted driving checks. Open ./?debug=1, then in the console:
 *   (await import('./tests/drive-check.js')).measure()
 * Steps the real game with simulated keys, so results match play. With standard driving; measure(undefined, 'classic') and the
 * others take the old one, whose figures must stay as they were in v0.3.6.
 */
export function createSim(game = window.openWorld, driving = 'standard') {
  if (game.settings) Object.assign(game.settings.values, { drivingStyle: driving, gears: 'auto' }); // for this page only
  game.loop.paused = true;
  game.input.enabled = true;
  game.traffic?.setAmount(0); // these checks need free streets
  if (game.weather) Object.assign(game.weather, { still: true, wet: 0 }); // wet streets have less grip
  if (game.vitals) game.vitals.health.least = 1; // crashing on purpose must not end the check
  const transform = (id) => game.entities.get(id, 'transform').current;
  const vehicle = (id) => game.entities.get(id, 'vehicle');
  const sim = (seconds, actions = [], each = null) => {
    for (const a of actions) game.input.simulate(a, true);
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i++) {
      game.fixedStep(1 / 60);
      if (each?.(i / 60) === false) break;
    }
    for (const a of actions) game.input.simulate(a, false);
  };
  const press = (action) => {
    game.input.press(action);
    sim(1 / 60);
  };
  const leave = () => {
    if (game.player.state.vehicleId !== null) press('interact');
  };
  const drive = (id) => {
    leave();
    game.world.preload(transform(id).position.x, transform(id).position.z);
    const p = transform(id).position;
    game.player.teleport(p.x + 1.7, 0.3, p.z);
    sim(0.05); // the car gets its body once the ground here is solid
    press('interact');
    if (game.player.state.vehicleId !== id) { // a long one that stands across: beside its door
      const { x, y, z, w } = transform(id).rotation;
      const [rx, rz] = [1 - 2 * (y * y + z * z), 2 * (x * z - w * y)];
      const { width, cabin } = BODIES[vehicle(id).type];
      const [across, ahead] = [width / 2 + 0.7, -cabin.z0 - 0.6];
      game.player.teleport(p.x + rx * across + rz * ahead, p.y + 0.4, p.z + rz * across - rx * ahead);
      sim(0.05);
      press('interact');
    }
    if (game.player.state.vehicleId !== id) throw new Error(`could not enter car ${id}`);
  };
  const place = (id, x, z, yaw = 0, y = null) => {
    game.world.preload(x, z);
    game.vehicles.placeCar(id, x, y ?? Math.max(0, game.plan.terrain.height(x, z)) + 1, z, yaw);
    sim(1);
  };
  const ids = () => [...game.entities.all('vehicle').keys()];
  return { game, sim, press, drive, leave, place, transform, vehicle, ids };
}

const round = (v, n = 1) => +v.toFixed(n);

/** A flat paved square high above the city, so cars never run onto dirt mid-test. */
function withTestPad(game, run) {
  const { RAPIER, world } = game.physics;
  const { terrain } = game.plan;
  const { isPaved } = terrain;
  const pad = world.createCollider(RAPIER.ColliderDesc.cuboid(480, 1, 480).setTranslation(0, 299, 0).setFriction(0.8).setCollisionGroups(0x0001ffff));
  terrain.isPaved = () => true;
  try {
    return run(300);
  } finally {
    terrain.isPaved = isPaved;
    world.removeCollider(pad, false);
  }
}

/** Acceleration, braking, cornering, roll and handbrake figures for the three starter cars. */
export function measure(game, driving) {
  const s = createSim(game, driving);
  return withTestPad(s.game, (padY) => Object.fromEntries(s.ids().slice(0, 3).map((id) => {
    s.drive(id);
    const report = measureCar(s, id, padY + 1);
    s.game.vehicles.returnHome(id);
    s.leave();
    return [s.vehicle(id).type, report];
  })));
}

/** The same for one car of any type, and what it does when the driver lets go of the throttle in a bend, and then steers against it or not. */
export function measureType(game, type, driving) {
  const s = createSim(game, driving);
  const id = s.ids().find((one) => s.vehicle(one).type === type && !s.vehicle(one).guided);
  if (id === undefined) return `no ${type} stands in this city`;
  return withTestPad(s.game, (padY) => {
    // From anywhere in the city: a car has a body only where the ground is loaded.
    const { x, y, z } = s.game.focus.position;
    s.game.vehicles.placeCar(id, x + 3, y + 0.5, z, 0);
    s.sim(0.2);
    s.drive(id);
    const report = measureCar(s, id, padY + 1);
    const slip = () => s.vehicle(id).car.slip;
    const run = (seconds, keys) => {
      let most = 0;
      s.sim(seconds, keys, () => {
        most = Math.max(most, slip());
      });
      return round(most, 0);
    };
    for (const speed of [50, 80, 110, 140]) for (const [name, after] of [['goes straight', ['forward']], ['steers against', ['forward', 'left']], ['holds the bend', ['forward', 'right']]]) {
      s.place(id, 0, 440, 0, padY + 1);
      s.sim(20, ['forward'], () => s.vehicle(id).speed * 3.6 < speed);
      const pulling = run(1, ['forward', 'right']);
      const lifted = run(0.8, ['right']);
      const caught = run(1.2, after);
      report[`bend ${speed}, ${name}`] = `slip pulling ${pulling}, let go ${lifted}, then ${caught}, 1.2 s later ${round(slip(), 0)} at ${round(s.vehicle(id).speed * 3.6, 0)} km/h`;
    }
    s.game.vehicles.returnHome(id);
    s.leave();
    return report;
  });
}

function measureCar(s, id, y) {
  const car = s.vehicle(id);
  const pose = s.transform(id);
  const deg = 57.3;
  const kmh = () => Math.abs(car.speed * 3.6);
  const velocity = () => car.car.rigid.linvel();
  const course = () => Math.atan2(velocity().x, -velocity().z);
  const slip = () => {
    const v = velocity();
    const q = pose.rotation;
    const fx = -2 * (q.x * q.z + q.w * q.y);
    const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    return Math.hypot(v.x, v.z) < 2 ? 0 : Math.abs(Math.atan2(fx * v.z - fz * v.x, fx * v.x + fz * v.z)) * deg;
  };
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const roll = () => Math.abs(Math.asin(clamp(2 * (pose.rotation.x * pose.rotation.y + pose.rotation.w * pose.rotation.z)))) * deg;
  const pitch = () => Math.asin(clamp(2 * (pose.rotation.w * pose.rotation.x - pose.rotation.y * pose.rotation.z))) * deg;
  const start = () => s.place(id, 0, 440, 0, y);
  const upTo = (speed) => {
    start();
    s.sim(20, ['forward'], () => kmh() < speed);
  };
  const r = {};

  start();
  let t100 = null;
  let squat = 0;
  s.sim(15, ['forward'], (t) => {
    squat = Math.max(squat, pitch());
    if (t100 === null && kmh() >= 100) t100 = t;
  });
  Object.assign(r, { to100: t100 && round(t100, 2), after15s: round(kmh(), 0), drift: round(pose.position.x, 2), squat: round(squat) });

  upTo(100);
  let dive = 0;
  const z1 = pose.position.z;
  s.sim(8, ['back'], () => {
    dive = Math.min(dive, pitch());
    return car.speed > 0.5;
  });
  r.stopFrom100 = `${round(z1 - pose.position.z, 0)} m, dive ${round(-dive)} deg`;

  for (const speed of [50, 100]) {
    upTo(speed);
    const from = course();
    let mostSlip = 0;
    let mostRoll = 0;
    let settledAt = 0;
    s.sim(1.2, ['forward', 'right'], (t) => {
      mostSlip = Math.max(mostSlip, slip());
      if (roll() > mostRoll) {
        mostRoll = roll();
        settledAt = t;
      }
    });
    r[`corner${speed}`] = `turned ${round((course() - from) * deg, 0)} deg in 1.2 s, slip ${round(mostSlip, 0)}, roll ${round(mostRoll)} deg after ${round(settledAt)} s, flipped ${s.game.vehicles.isFlipped(id)}`;
  }

  // Full lock and handbrake held until the car stops. Rotation beyond the direction of
  // travel is what makes a spin, so track how far the nose swings past it.
  r.spins = [];
  for (const speed of [50, 70, 90, 110]) {
    for (const keys of [['right', 'jump'], ['right', 'jump', 'forward']]) {
      upTo(speed);
      let last = slip();
      let swing = 0;
      s.sim(6, keys, () => {
        last = slip();
        swing = Math.max(swing, last);
        return Math.hypot(velocity().x, velocity().z) > 2;
      });
      const label = `${speed}${keys.length > 2 ? '+gas' : ''}`;
      if (swing > 120) r.spins.push(label);
      r[`handbrake${label}`] = round(swing, 0);
    }
  }
  upTo(70);
  s.sim(0.9, ['right', 'jump']);
  const atRelease = slip();
  s.sim(1.5, ['forward']);
  r.release = `slide ${round(atRelease, 0)} deg, ${round(slip(), 0)} deg 1.5 s later at ${round(kmh(), 0)} km/h`;

  start();
  s.sim(5, ['back']);
  r.reverse = round(kmh(), 0);
  return r;
}

/** With a type, that car does what else the coupe and the off-roader do. Safety rules: streaming ahead of a fast car, falls, flips, water, edges and cameras. */
export function safety(game, driving, type = null) {
  const s = createSim(game, driving);
  const { game: g } = s;
  const [saloon, usual, climber] = s.ids();
  const other = type && s.ids().find((id) => s.vehicle(id).type === type);
  const [coupe, offroader] = [other ?? usual, other ?? climber];
  const report = {};
  const pose = s.transform(coupe);
  const car = s.vehicle(coupe);

  // Cross the whole map at about 1.8 times the fastest car's top speed.
  s.drive(coupe);
  s.place(coupe, 405, 370);
  const before = { ...g.world.stats, falls: g.safety.stats.falls };
  let lowest = Infinity;
  let unsupported = 0;
  s.sim(7.4, [], () => {
    car.car.rigid.setLinvel({ x: 0, y: Math.min(0, car.car.rigid.linvel().y), z: -100 }, true);
    lowest = Math.min(lowest, pose.position.y);
    if (!g.world.isSolidAt(pose.position.x, pose.position.z)) unsupported += 1;
  });
  report.fast = { reachedZ: round(pose.position.z, 0), lowestY: round(lowest, 2), stepsWithoutGround: unsupported,
    lateLoads: g.world.stats.emergencyLoads - before.emergencyLoads, falls: g.safety.stats.falls - before.falls };

  // Dropped below the world.
  car.car.rigid.setTranslation({ x: 100, y: -30, z: 0 }, true);
  s.sim(1);
  report.carFell = { y: round(pose.position.y, 2), paved: g.plan.terrain.isPaved(pose.position.x, pose.position.z) };
  s.leave();
  g.player.transform.current.position.y = -40;
  s.sim(0.5);
  report.playerFell = { y: round(g.player.transform.current.position.y, 2) };

  // On its roof: R turns it over in place, R again goes to the road.
  s.drive(coupe);
  s.place(coupe, 405, 200);
  car.car.rigid.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
  s.sim(2);
  const flipped = g.vehicles.isFlipped(coupe);
  s.press('reset');
  s.sim(1);
  report.flip = { flipped, uprightAfterR: !g.vehicles.isFlipped(coupe), y: round(pose.position.y, 2) };
  s.place(coupe, 360, 200);
  s.press('reset');
  s.press('reset');
  s.sim(1);
  report.secondR = { onRoad: g.plan.terrain.isPaved(pose.position.x, pose.position.z) };

  // Straight into the sea.
  s.place(coupe, -285, 20, Math.PI / 2);
  let deepest = 0;
  s.sim(14, ['forward'], () => {
    deepest = Math.min(deepest, pose.position.y);
    return !(deepest < -1.4 && pose.position.y > 0);
  });
  report.carInSea = { deepest: round(deepest, 2), backOnRoad: g.plan.terrain.isPaved(pose.position.x, pose.position.z) };
  s.leave();
  g.world.preload(-300, 40);
  g.player.teleport(-300, g.plan.terrain.height(-300, 40) + 0.1, 40);
  g.cameraRig.yaw = Math.PI / 2;
  let west = 0;
  s.sim(20, ['forward', 'sprint'], () => {
    west = Math.min(west, g.player.transform.current.position.x);
  });
  report.swim = { furthestWest: round(west, 0), feetY: round(g.player.transform.current.position.y - 0.9, 2) };

  // Every land edge, flat out in the car that climbs best.
  s.drive(offroader);
  const rover = s.transform(offroader);
  report.edges = [[1430, g.plan.region.z, -Math.PI / 2], [100, -425, 0], [100, 425, Math.PI], [-262, -425, 0]].map(([x, z, yaw]) => {
    s.place(offroader, x, z, yaw);
    let most = 0;
    s.sim(9, ['forward'], () => {
      most = Math.max(most, Math.abs(rover.position.x), Math.abs(rover.position.z));
    });
    return round(most, 0);
  });
  g.vehicles.returnHome(offroader);
  s.leave();

  // Cameras: look all the way round beside walls and check nothing is inside a building.
  const { RAPIER, world } = g.physics;
  const lens = new RAPIER.Ball(0.14);
  let inside = 0;
  let samples = 0;
  const sweep = (ignore) => {
    for (let i = 0; i < 48; i++) {
      g.cameraRig.yaw += Math.PI / 24;
      for (const pitch of [-0.7, -0.1, 0.3]) {
        g.cameraRig.pitch = pitch;
        g.renderFrame(1 / 60, 1, 1 / 60);
        samples += 1;
        if (world.intersectionWithShape(g.camera.position, { x: 0, y: 0, z: 0, w: 1 }, lens, undefined, 0xffff0001, g.player.collider, ignore)) inside += 1;
      }
    }
  };
  // Use the first eight city parking sites as before streaming. Live entity order
  // now includes hidden traffic reserves five kilometres beyond the map.
  const sites = g.plan.parking.filter((p) => !g.plan.spawn.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 8));
  for (const p of sites.slice(0, 8)) {
    g.world.preload(p.x, p.z);
    s.sim(0.05);
    // Walk into the nearest wall, then look around.
    g.player.teleport(p.x + 3.2, 0.3, p.z + 3);
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2]) {
      g.cameraRig.yaw = yaw;
      s.sim(2.5, ['forward']);
      sweep();
      g.cameraRig.toggle();
      sweep();
      g.cameraRig.toggle();
    }
  }
  report.camera = { samples, insideGeometry: inside };
  report.falls = g.safety.stats.falls;
  s.drive(saloon);
  s.leave();
  return report;
}

/** Health in the real game: resets and teleports never hurt; a fall and a knockout work. */
export function vitals(game, driving, type = 'saloon') {
  const s = createSim(game, driving);
  const { game: g } = s;
  const { health, stamina } = g.vitals;
  const id = s.ids().find((one) => s.vehicle(one).type === type);
  const report = {};
  const least = () => round(health.value);
  health.least = 0;
  health.restore();

  s.drive(id);
  const { start } = g.course;
  for (const move of [() => s.press('reset'), () => s.press('reset'), () => s.press('start_race'), () => g.vehicles.returnToRoad(id)]) {
    s.place(id, start.x, start.z, Math.atan2(-start.dirX, -start.dirZ));
    g.vehicles.bodyOf(id).setLinvel({ x: start.dirX * 45, y: 0, z: start.dirZ * 45 }, true);
    s.sim(0.1);
    move();
    s.sim(0.2);
  }
  report.afterMoves = least(); // 100
  s.leave();

  const { x, z } = g.plan.spawn.player;
  const drop = (height) => {
    health.restore();
    g.player.teleport(x, height, z);
    s.sim(3);
    return least();
  };
  report.afterDrop = { 2: drop(2), 7: drop(7) }; // 100, about half
  health.restore();
  stamina.restore();
  g.player.teleport(x, 0.2, z);
  s.sim(1, ['forward', 'sprint']);
  s.press('jump');
  report.stamina = round(stamina.value, 2); // about 0.87

  // Knocked out in the middle of a race, with keys held.
  s.drive(id);
  s.place(id, g.course.start.x, g.course.start.z);
  g.race.begin();
  s.sim(3.5);
  report.raceBefore = g.race.phase; // running
  const seen = [];
  const off = ['player_damaged', 'player_knocked_out'].map((name) => g.events.on(name, (e) => seen.push(`${name} ${e.cause}`)));
  health.damage(1000, 'crash');
  s.sim(0.5, ['forward']);
  report.out = { down: g.vitals.down, race: g.race.phase, dark: document.getElementById('fade').classList.contains('on') };
  s.press('interact'); // ignored
  report.stillInCar = g.player.state.vehicleId === id;
  s.sim(2.5);
  const p = g.player.transform.current.position;
  report.woke = { down: g.vitals.down, health: least(), onFoot: g.player.state.vehicleId === null, metresFromStart: round(Math.hypot(p.x - x, p.z - z)),
    dark: document.getElementById('fade').classList.contains('on'), grounded: g.player.state.grounded, seen };
  off.forEach((stop) => stop());
  g.vehicles.returnHome(id);
  return report;
}
