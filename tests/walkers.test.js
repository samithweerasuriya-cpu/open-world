import { CROWD } from '../src/config.js';
import { pointAlong } from '../src/roads/polyline.js';
import { distanceToEdge, insidePolygon } from '../src/world/polygon.js';
import { createWalkers, outAt, wishFor } from '../src/walkers/walkers.js';
import { answer, createReactions } from '../src/walkers/reactions.js';
import { boxOf, createTown } from './traffic.test.js';
import { assert } from './run.js';

/** A town with people in it, as data only. */
export function createCrowd(seed, { cars = true, hour = 13, rain = 0, share = 1 } = {}) {
  const town = createTown(seed, cars ? 1 : 0);
  if (!cars) town.traffic.setAmount(0);
  town.ctx.clock.minutes = hour * 60;
  town.ctx.weather = { now: { rain, haze: 0 }, wet: 0 };
  const walkers = createWalkers(town.ctx, { sight: town.sight, signals: town.signals, traffic: town.traffic });
  const reactions = createReactions(town.ctx, walkers, { traffic: town.traffic });
  walkers.setMind(reactions);
  walkers.setAmount(CROWD.most);
  if (share !== null) walkers.setShare(share);
  return {
    ...town, walkers, reactions,
    /** A car of the player, driven by hand. */
    addCar(x, z, dirX, dirZ, speed) {
      const car = { id: -5, half: 2.3, wide: 0.9, person: null, car: null, listed: true, x, z, dirX, dirZ, speed, moved: 0 };
      town.ctx.vehicles.drivenId = -5;
      town.traffic.addOther(car);
      return car;
    },
    go(seconds, each = null) {
      for (let i = 0; i < seconds * 60; i++) {
        town.signals.advance(1 / 60);
        town.traffic.fixedUpdate(1 / 60);
        walkers.fixedUpdate(1 / 60);
        if (each && i % 15 === 0) each(i / 60);
      }
    },
  };
}

export default async function walkerTests(test) {
  await test('walking places leave with their neighbourhood and come back once', () => {
    const { ctx, walkers } = createCrowd(1, { cars: false });
    const n = walkers.places.length;
    walkers.clear();
    ctx.focus.position.x += 1200;
    walkers.fill();
    assert(n && !walkers.places.length, 'no city seats in the east');
    ctx.focus.position.x -= 1200;
    walkers.fill();
    assert(walkers.places.length === n, 'same seats');
  });
  await test('people keep to pavements and crossings, out of houses, and do not walk through each other', () => {
    for (const seed of [1, 7]) {
      const town = createCrowd(seed);
      const { walkers } = town;
      const blocks = town.plan.network.blocks.filter((block) => block.kind !== 'island');
      const boards = town.plan.decks.find((deck) => deck.boardwalk);
      const onBoards = (x, z) => x > boards.x0 && x < boards.x1 && z > boards.z0 && z < boards.z1;
      let [seen, touching, astray, housed] = [0, 0, 0, 0];
      const before = new Map();
      town.go(120, () => {
        for (const person of walkers.active) {
          seen += 1;
          const { x, z } = person;
          const block = blocks.find(({ points }) => insidePolygon(points, x, z));
          const onStreet = !block && !onBoards(x, z) && !(person.kind === 'cross' && person.line);
          if (onStreet && !blocks.some(({ points }) => distanceToEdge(points, x, z) < 0.4)) astray += 1;
          if (town.sight.houses.some((house) => x > house.x0 && x < house.x1 && z > house.z0 && z < house.z1 && insidePolygon(house.points, x, z) && distanceToEdge(house.points, x, z) > 0.2)) housed += 1;
          for (const other of walkers.active) if (other.id > person.id && Math.hypot(other.x - x, other.z - z) < 0.3) touching += 1;
          const last = before.get(person);
          if (last && last.life === person.trips) assert(Math.hypot(last.x - x, last.z - z) < 1.2 || Math.hypot(last.x - x, last.z - z) > 15, `person ${person.id} jumped`);
          before.set(person, { x, z, life: person.trips });
        }
      });
      assert(seen > 15_000, `${seen} looks`);
      assert(housed === 0, `${housed} times in a house`);
      assert(astray < seen * 0.001, `${astray} of ${seen} on the road`);
      assert(touching < seen * 0.01, `${touching} of ${seen} inside each other`);
      assert(walkers.stats.arrived > 10 && walkers.stats.crossed > 15, `${walkers.stats.arrived} arrived, ${walkers.stats.crossed} crossed`);
    }
  });

  await test('people wait for the light, and drivers wait for people', () => {
    const town = createCrowd(3);
    const { walkers, traffic, signals } = town;
    const started = new Map();
    let [entered, wrong, hit] = [0, 0, 0];
    town.go(150, () => {
      for (const person of walkers.active) {
        const crossing = person.kind === 'cross' && person.line && person.cleared ? person.leg?.crossing : null;
        if (crossing && started.get(person) !== crossing && traffic.rules.lit[crossing.junction]) {
          entered += 1;
          if (traffic.rules.walkSeconds(crossing.junction, crossing.arm, signals.time) <= 0) wrong += 1;
        }
        started.set(person, crossing);
        for (const car of traffic.active) {
          if (car.v < 2) continue;
          const box = boxOf(car);
          const [dx, dz] = [person.x - box.x, person.z - box.z];
          if (Math.abs(dx * box.fx + dz * box.fz) < box.l + 0.1 && Math.abs(dz * box.fx - dx * box.fz) < box.w + 0.1) hit += 1;
        }
      }
    });
    assert(entered > 8, `${entered} crossings at lights`);
    assert(wrong === 0, `${wrong} of ${entered} on red`);
    assert(hit === 0, `${hit} times under a moving car`);
  });

  await test('drivers see where somebody on foot is going, not only where they are', () => {
    const town = createCrowd(3, { rain: 0 });
    town.walkers.setAmount(0);
    town.walkers.clear();
    let [tries, hit] = [0, 0];
    for (let round = 0; round < 60 && tries < 16; round++) {
      town.go(4);
      const car = town.traffic.active.find((one) => one.state === 'drive' && one.v > 5 && one.v < 11 && one.gap > 60 && one.way.piece.kind === 'lane' && one.way.piece.length - one.way.s > 45);
      if (!car) continue;
      tries += 1;
      // From the kerb side, so that both would meet 28 m ahead.
      const box = boxOf(car);
      const seconds = 28 / car.v;
      const [px, pz] = [-box.fz, box.fx];
      const person = { x: box.x + box.fx * 28 + px * seconds * 1.5, z: box.z + box.fz * 28 + pz * seconds * 1.5, dirX: -px, dirZ: -pz, speed: 1.5, half: 0.25, wide: 0.25, person: {}, car: null, moved: 0, listed: true };
      town.traffic.addOther(person);
      let touched = false;
      for (let i = 0; i < 480; i++) {
        person.x += (person.dirX * 1.5) / 60;
        person.z += (person.dirZ * 1.5) / 60;
        town.go(1 / 60);
        const at = boxOf(car);
        const [dx, dz] = [person.x - at.x, person.z - at.z];
        if (car.v > 1 && Math.abs(dx * at.fx + dz * at.fz) < at.l + 0.35 && Math.abs(dz * at.fx - dx * at.fz) < at.w + 0.35) touched = true;
      }
      if (touched) hit += 1;
      town.traffic.removeOther(person);
    }
    assert(tries >= 10, `${tries} tries`);
    assert(hit === 0, `${hit} of ${tries} hit`);
  });

  await test('fewer people at night and in the rain, and nobody sits in the wet', () => {
    assert(outAt(13 * 60) > 0.9 && outAt(3 * 60) < 0.1);
    assert(outAt(13 * 60, 1) < outAt(13 * 60) * 0.7);
    assert(wishFor('bench', 14, 0.5) === 0 && wishFor('table', 14, 0.5) === 0 && wishFor('table', 3, 0) === 0);
    const night = createCrowd(5, { hour: 3, share: null, cars: false });
    assert(night.walkers.active.length <= 4, `${night.walkers.active.length} at three`);
    const wet = createCrowd(5, { rain: 0.8, cars: false });
    wet.go(30);
    assert(!wet.walkers.active.some((person) => person.act === 'sit'), 'somebody sits in the rain');
  });

  await test('the same city begins with the same people, neighbours look different, and all can be sent away', () => {
    const facts = (town) => town.walkers.active.map((person) => `${person.id} ${person.role} ${person.x.toFixed(3)} ${person.z.toFixed(3)}`).join();
    const [a, b] = [createCrowd(5, { cars: false }), createCrowd(5, { cars: false })];
    a.go(5);
    b.go(5);
    assert(facts(a) === facts(b) && a.walkers.active.length > 25);
    let twins = 0;
    for (const p of a.walkers.active) for (const q of a.walkers.active) if (q.id > p.id && p.look === q.look && Math.hypot(p.x - q.x, p.z - q.z) < 6) twins += 1;
    assert(twins <= 2, `${twins} pairs of the same figure close together`);
    a.walkers.setAmount(0);
    assert(!a.walkers.active.length && a.walkers.places.every((place) => !place.taken));
  });

  await test('a way from any pavement to any other avoids closed streets', () => {
    const { walkers } = createCrowd(2, { cars: false });
    const { pavements } = walkers;
    const [from, to] = [{ walk: pavements.walks[1], s: 5 }, { walk: pavements.walks[Math.min(30, pavements.walks.length - 1)], s: 9 }];
    const legs = pavements.route(from, to);
    const used = legs.filter((leg) => leg.kind === 'cross').map((leg) => leg.crossing);
    assert(used.length > 1);
    const other = pavements.route(from, to, (crossing) => crossing !== used[0]);
    assert(other === null || !other.some((leg) => leg.crossing === used[0]));
    let last = null;
    for (const leg of legs) {
      const line = leg.kind === 'walk' ? pavements.cut(leg.walk, leg.from, leg.length, leg.back) : null;
      const points = line?.points ?? (leg.back ? [...leg.crossing.line.points].reverse() : leg.crossing.line.points);
      if (last) assert(Math.hypot(points[0].x - last.x, points[0].z - last.z) < 0.4, 'a gap in the way');
      last = points[points.length - 1];
    }
  });

  await test('people walk along the boardwalk, and get there from the streets past the houses', () => {
    for (const seed of [1, 7, 42]) {
      const { plan, walkers, sight } = createCrowd(seed, { cars: false, share: 0 });
      const { pavements, places } = walkers;
      const deck = plan.decks.find((one) => one.boardwalk);
      const boards = pavements.walks.find((walk) => walk.points.every(({ x }) => x > deck.x0 && x < deck.x1));
      assert(boards && boards.length > (deck.z1 - deck.z0) * 0.9, `${seed}: no way along the boardwalk`);
      const ways = pavements.walks.filter((walk) => walk.nodes.some((node) => node.links.some((link) => link.to.walk === boards && link.length === 0)));
      assert(ways.length >= 2, `${seed}: ${ways.length} ways to the boardwalk`);
      for (const { points: [a, b] } of ways) for (let t = 0; t <= 1; t += 0.02) {
        const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
        assert(!sight.houses.some((house) => insidePolygon(house.points, x, z)), `${seed}: a way leads through a house at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
      const here = places.filter((place) => place.walk === boards);
      assert(here.some((place) => place.type === 'bench'), `${seed}: no bench on the boardwalk`);
      const from = { walk: pavements.walks.find((walk) => walk.closed), s: 5 };
      const legs = pavements.route(from, here[0]);
      assert(legs?.at(-1).walk === boards, `${seed}: nobody gets to the boardwalk`);
      let at = null;
      for (const leg of legs) {
        const line = leg.kind === 'walk' ? pavements.cut(leg.walk, leg.from, leg.length, leg.back) : leg.crossing.line;
        const points = leg.kind === 'cross' && leg.back ? [...line.points].reverse() : line.points;
        if (at) assert(Math.hypot(points[0].x - at.x, points[0].z - at.z) < 2.5, `${seed}: a gap in the way`);
        at = points.at(-1);
      }
    }
  });

  await test('the same event gets different answers from different people', () => {
    const calm = { brave: 0.9, patient: 0.9, curious: 0.1 };
    const timid = { brave: 0.05, patient: 0.5, curious: 0.2 };
    const nosy = { brave: 0.5, patient: 0.5, curious: 0.95 };
    assert(answer('hit', calm, 10) === 'help' && answer('hit', timid, 10) === 'flee' && answer('hit', nosy, 10) === 'film');
    assert(answer('near', calm, 2) === 'back' && answer('near', { ...calm, patient: 0.1 }, 2) === 'shout' && answer('horn', timid, 2) === 'look');
    assert(answer('crash', { brave: 0.4, patient: 0.5, curious: 0.3 }, 20, 0) === 'look' && answer('crash', { brave: 0.4, patient: 0.5, curious: 0.3 }, 20, 1) === 'flee', 'wary after a while');
    const town = createCrowd(7, { cars: false });
    town.go(5);
    const around = (one) => town.walkers.active.filter((other) => Math.hypot(other.x - one.x, other.z - one.z) < 25).length;
    const { x, z } = [...town.walkers.active].sort((a, b) => around(b) - around(a))[0];
    town.ctx.events.emit('vehicle_collided', { impulse: 9000, position: { x, y: 0, z } });
    town.go(1.5);
    const seen = new Set(town.walkers.active.map((person) => person.react).filter(Boolean));
    assert(seen.size >= 2, `only ${[...seen]} of ${around({ x, z })}`);
    const far = town.walkers.active.filter((person) => person.react && Math.hypot(person.x - x, person.z - z) > 50);
    assert(!far.length, 'nobody far away');
    town.go(40);
    assert(town.walkers.active.every((person) => !person.react), 'they calm down');
    town.walkers.setAmount(0);
  });

  await test('a car on the pavement: most jump aside, who is hit falls and gets up, never more than a few at once', () => {
    let [hits, dodged, most, up] = [0, 0, 0, 0];
    for (const seed of [1, 7]) {
      const town = createCrowd(seed, { cars: false });
      const { walkers, reactions } = town;
      town.go(3);
      const fallen = new Set();
      town.ctx.events.on('pedestrian_hit', ({ pedestrianId, vehicleId, impulse, position }) => {
        hits += 1;
        assert(vehicleId === -5 && impulse > 0 && position && walkers.people[pedestrianId]);
      });
      const car = town.addCar(0, 0, 0, 1, 13);
      for (let round = 0; round < 12; round++) {
        const person = walkers.active.find((one) => one.act === 'walk' && !one.react && walkers.isPavement(one.x, one.z));
        if (!person) break;
        const [dx, dz] = [-Math.sin(person.yaw + 0.3), -Math.cos(person.yaw + 0.3)];
        [car.dirX, car.dirZ, car.x, car.z] = [dx, dz, person.x - dx * 22, person.z - dz * 22];
        let jumped = false;
        for (let i = 0; i < 180; i++) {
          car.x += (car.dirX * car.speed) / 60;
          car.z += (car.dirZ * car.speed) / 60;
          town.go(1 / 60);
          if (person.react === 'dodge') jumped = true;
          for (const one of walkers.active) if (one.act === 'down') fallen.add(one);
          most = Math.max(most, walkers.active.filter((one) => one.act === 'down').length);
        }
        if (jumped) dodged += 1;
      }
      car.speed = 0;
      car.x = 9999;
      town.go(90);
      assert(reactions.down === walkers.active.filter((one) => one.act === 'down').length, 'counted right');
      for (const one of fallen) if (one.act !== 'down') up += 1;
      assert(walkers.active.filter((one) => one.act === 'down').length === 0, 'everybody is up again');
    }
    assert(hits > 1 && dodged > 8 && up > 0, `${hits} hit, ${dodged} jumped aside, ${up} up again`);
    assert(most <= 4, `${most} on the ground at once`);
  });

  await test('drivers are told of everybody who is on the road, also of those who are not on a crossing', () => {
    const town = createCrowd(7, { cars: false });
    const { walkers, traffic } = town;
    town.go(3);
    // Close to the player, or the person would be taken away as out of reach.
    const { x, z } = town.ctx.focus.position;
    const middles = traffic.routes.lanes.flat().map((lane) => pointAlong(lane, lane.length / 2, 0, {}));
    const [at] = middles.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    const person = walkers.active.find((one) => one.act === 'walk' && one.kind === 'walk' && one.line && !one.react && !one.friend);
    person.wary = 0;
    [person.x, person.z] = [at.x, at.z];
    assert(!walkers.isPavement(person.x, person.z), 'set up on the road');
    town.go(0.2);
    assert(traffic.others.includes(person.body), `${person.describe()} is not seen`);
  });

  await test('nobody on a crossing walks into the side of a car that drives past', () => {
    let [tries, touched] = [0, 0];
    for (const seed of [3, 7]) {
      const town = createCrowd(seed, { cars: false });
      const { walkers } = town;
      const car = town.addCar(9999, 9999, 0, 1, 5);
      let hit = false;
      let watched = null;
      town.ctx.events.on('pedestrian_hit', ({ pedestrianId }) => (hit ||= pedestrianId === watched));
      for (let round = 0; round < 200 && tries < 12 * (seed === 3 ? 1 : 2); round++) {
        town.go(0.5);
        const person = walkers.active.find((one) => walkers.onRoad(one) && one.cleared && one.v > 1 && !one.friend && one.line.length - one.s > 4);
        if (!person) continue;
        tries += 1;
        hit = false;
        watched = person.id;
        person.hurry = 1.5; // something has startled them
        const [dx, dz] = [-Math.sin(person.yaw), -Math.cos(person.yaw)];
        [car.dirX, car.dirZ] = [-dz, dx];
        [car.x, car.z] = [person.x + dx * (car.wide + 1.2) - car.dirX * (car.half - 0.3), person.z + dz * (car.wide + 1.2) - car.dirZ * (car.half - 0.3)];
        for (let i = 0; i < 90; i++) {
          car.x += (car.dirX * car.speed) / 60;
          car.z += (car.dirZ * car.speed) / 60;
          town.go(1 / 60);
        }
        touched += Number(hit);
        assert(!person.active || person.v > 0.3 || person.kind !== 'cross', 'goes on when it is past');
        car.x = car.z = 9999;
        person.hurry = 1;
      }
    }
    assert(tries > 10, `${tries} tries`);
    assert(touched === 0, `${touched} of ${tries} touched`);
  });

  await test('one touch of a car is one event, and pushes somebody aside evenly to the nearer side', () => {
    // At 10 m/s with four on the ground already, and as slow as a car that parks.
    for (const [speed, lying] of [[10, 4], [2, 0]]) {
      for (const offset of [-0.6, -0.1, 0.1, 0.6]) {
        const town = createCrowd(7, { cars: false });
        const { walkers, reactions } = town;
        town.go(3);
        const [person, ...rest] = walkers.active.filter((one) => one.act === 'walk' && !one.react && !one.friend);
        for (const one of rest.filter((other) => Math.hypot(other.x - person.x, other.z - person.z) > 15).slice(0, lying)) reactions.fall(one, 0, 0, 3);
        assert(reactions.down === lying, `${reactions.down} on the ground`);
        let events = 0;
        town.ctx.events.on('pedestrian_hit', ({ pedestrianId }) => (events += Number(pedestrianId === person.id)));
        const [dx, dz] = [-Math.sin(person.yaw), -Math.cos(person.yaw)];
        const acrossOf = () => (person.z - car.z) * dx - (person.x - car.x) * dz;
        // From behind, where nobody sees it coming, and touching from the first step on.
        const car = town.addCar(person.x - dx * 2.2 + dz * offset, person.z - dz * 2.2 - dx * offset, dx, dz, speed);
        const side = Math.sign(acrossOf());
        assert(side === Math.sign(offset), 'set up right');
        let [last, back, within, far] = [acrossOf(), 0, 0, 0];
        for (let i = 0; i < 90; i++) {
          car.x += (dx * speed) / 60;
          car.z += (dz * speed) / 60;
          town.go(1 / 60);
          const now = acrossOf();
          if (Math.abs(dx * (person.x - car.x) + dz * (person.z - car.z)) < 2.4 && Math.abs(now) < 1.05) {
            within += 1;
            if ((now - last) * side < 0.005) back += 1;
            far = Math.max(far, Math.abs(now - last));
          }
          last = now;
        }
        const what = `at ${speed} m/s, ${offset} m off the middle`;
        assert(events === 1, `${events} events ${what}`);
        assert(back === 0 && far < 0.15, `${back} of ${within} steps not to the side, the longest ${far.toFixed(2)} m, ${what}`);
        assert(within < 25, `${within} steps inside the car ${what}`);
        if (offset !== 0.6) continue;
        // Apart for more than a second, then touched again: a new event.
        car.x = 9999;
        town.go(2);
        [car.x, car.z] = [person.x - car.dirX * 2.2, person.z - car.dirZ * 2.2];
        town.go(0.2);
        assert(events === 2, `${events} events after a second touch ${what}`);
      }
    }
  });

  await test('a driver who is pulled out lands beside the car, and people close by notice', () => {
    const town = createCrowd(3);
    const { walkers, traffic } = town;
    town.go(20);
    const car = traffic.active.find((one) => one.state === 'drive' && one.v < 1);
    const before = walkers.active.length;
    const { x, y, z } = car.transform.current.position;
    // Somebody looks on, or both would be taken away unseen.
    town.ctx.focus.position.set(x + 6, 0, z);
    town.ctx.camera.position.set(x + 8, 2.5, z);
    town.ctx.camera.lookAt(x, 0.5, z);
    town.ctx.camera.updateMatrixWorld();
    town.ctx.events.emit('driver_pulled_out', { vehicleId: car.id, driverId: 1, position: { x, y, z }, passenger: true });
    traffic.release(car.id);
    assert(walkers.active.length === before + 2, 'driver and passenger');
    const driver = walkers.active.find((person) => person.robbed);
    assert(driver.act === 'down' && Math.hypot(driver.x - x, driver.z - z) < 3);
    town.go(16);
    assert(driver.active && driver.act !== 'down' && Math.hypot(driver.x - x, driver.z - z) > 1.2, `up and away from the car, but ${driver.describe()} ${driver.stage} ${Math.hypot(driver.x - x, driver.z - z)}`);
  });
}
