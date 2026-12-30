import * as THREE from 'three';
import { QUALITY, TRAFFIC } from '../src/config.js';
import { createEntityStore } from '../src/core/entities.js';
import { createEventBus } from '../src/core/events.js';
import { createTransform, shiftTransform } from '../src/core/transform.js';
import { createJunctionRules, createSignalClock } from '../src/roads/junction-rules.js';
import { DRIVERS, follow, pickDriver, speedBefore } from '../src/traffic/driver.js';
import { busyAt, createTraffic } from '../src/traffic/traffic.js';
import { pointAlong } from '../src/roads/polyline.js';
import { createWay } from '../src/traffic/way.js';
import { BODIES } from '../src/vehicles/car-models.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { planCourse } from '../src/activities/race-course.js';
import { createSight } from '../src/world/sight.js';
import { WORLD } from '../src/worlds/world.js';
import { assert } from './run.js';

/** The traffic of a city without the rest of the game: no car has a body, so ten minutes take a second or two. */
export function createTown(seed, share = 1, police = 0) {
  const plan = createCityPlan(seed);
  const entities = createEntityStore();
  const types = Object.keys(WORLD.vehicles);
  const spare = Array.from({ length: TRAFFIC.most + police }, (_, i) => entities.create({
    transform: createTransform(), vehicle: { type: i < TRAFFIC.most ? types[i % types.length] : WORLD.patrol, slot: { hidden: true, matrix: new THREE.Matrix4() }, speed: 0, car: null, guided: true, occupied: false },
  }));
  const vehicles = {
    spare, drivenId: null, setDriver() {}, setGuided() {},
    placeCar(id, x, y, z) {
      const t = entities.get(id, 'transform');
      t.current.position.set(x, y, z);
      shiftTransform(t);
    },
    guide(id, at, rotation) {
      const t = entities.get(id, 'transform');
      shiftTransform(t);
      t.current.position.copy(at);
      t.current.rotation.copy(rotation);
    },
    visuals: { setHidden: (slot, hidden) => (slot.hidden = hidden) },
  };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9);
  camera.position.set(-110, 2, 20);
  camera.updateMatrixWorld();
  const signals = createSignalClock({ value: 0 });
  const ctx = {
    plan, vehicles, entities, camera, events: createEventBus(), focus: { position: new THREE.Vector3(-110, 0, 20) },
    world: { isSolidAt: () => false }, clock: { minutes: 8 * 60 }, quality: QUALITY.high, player: {},
  };
  const sight = createSight(plan);
  const traffic = createTraffic(ctx, { sight, signals });
  traffic.setAmount(TRAFFIC.most);
  traffic.setShare(share);
  return {
    ctx, plan, traffic, sight, signals,
    run(seconds, each = null) {
      for (let i = 0; i < seconds * 60; i++) {
        signals.advance(1 / 60);
        traffic.fixedUpdate(1 / 60);
        if (each && i % 15 === 0) each(i / 60);
      }
    },
    /** A car that stands where a point of a lane is. */
    addWreck(x, z, dirX, dirZ) {
      const transform = createTransform();
      transform.current.position.set(x, 0.6, z);
      transform.current.rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dirX, -dirZ));
      return entities.create({ transform, vehicle: { type: 'saloon', slot: { hidden: false, matrix: new THREE.Matrix4() }, speed: 0, car: null } });
    },
  };
}

export const boxOf = (car) => {
  const { position: p, rotation: r } = car.transform.current;
  return { x: p.x, z: p.z, fx: -2 * (r.x * r.z + r.w * r.y), fz: -(1 - 2 * (r.x * r.x + r.y * r.y)), l: car.length / 2 - 0.1, w: car.width / 2 - 0.1 };
};
export const overlap = (a, b) => [[a.fx, a.fz], [-a.fz, a.fx], [b.fx, b.fz], [-b.fz, b.fx]].every(([ax, az]) => {
  const reach = (o) => Math.abs(o.fx * ax + o.fz * az) * o.l + Math.abs(-o.fz * ax + o.fx * az) * o.w;
  return Math.abs((a.x - b.x) * ax + (a.z - b.z) * az) <= reach(a) + reach(b);
});

/** Two ways straight across a junction that meet at nearly a right angle, and where on each of them. */
function crossing(rules, skip) {
  const found = [];
  for (const a of rules.turns.values()) {
    if (a.edge.turn !== 'straight') continue;
    for (const { turn: b } of rules.meets(a)) {
      if (b.edge.turn !== 'straight' || b.edge.id < a.edge.id) continue;
      const [p, q] = [pointAlong(a.edge, a.edge.length / 2), pointAlong(b.edge, b.edge.length / 2)];
      const turned = p.dirX * q.dirZ - p.dirZ * q.dirX;
      if (Math.abs(turned) < 0.97) continue;
      const s = a.edge.length / 2 + ((q.x - p.x) * q.dirZ - (q.z - p.z) * q.dirX) / turned;
      const t = b.edge.length / 2 + ((q.x - p.x) * p.dirZ - (q.z - p.z) * p.dirX) / turned;
      if (s > 7 && t > 7 && s < a.edge.length && t < b.edge.length) found.push({ a, b, s, t });
    }
  }
  return found[(skip * 7) % found.length];
}
/** Put a car of the traffic on a way across a junction, standing. */
function put(car, turn, s, routes) {
  car.way.begin(turn.from, turn.from.length - 0.01);
  car.way.pieces.push(turn.edge, routes.laneAfter(turn.edge));
  car.way.advance(s + 0.01);
  Object.assign(car, { v: 0, route: [], goal: null, reverse: 0, stuck: 0, waited: 0, turn: null, committed: false });
}

export default async function trafficTests(test) {
  await test('however impatient, nobody drives into the car ahead in the same lane', () => {
    let tries = 0;
    for (const seed of [3, 7, 21]) {
      const { traffic, run } = createTown(seed);
      for (let round = 0; round < 40 && tries < 12; round++) {
        run(3);
        const behind = traffic.active.find((car) => {
          const other = car.blocker?.car;
          return car.state === 'drive' && other?.state === 'drive' && car.id < other.id && car.gap < 5 && car.v < 1 && car.way.piece === other.way.piece && car.way.piece.kind === 'lane';
        });
        if (!behind) continue;
        tries += 1;
        const ahead = behind.blocker.car;
        behind.stuck = 60;
        for (let i = 0; i < 480; i++) {
          Object.assign(ahead, { v: 0, why: '', gap: 50, blocker: null, stuck: 0 }); // stands there and does not say why
          run(1 / 60);
          assert(!overlap(boxOf(behind), boxOf(ahead)), `car ${behind.id} in car ${ahead.id} after ${(i / 60).toFixed(1)} s`);
        }
      }
    }
    assert(tries >= 6, `${tries} tries`);
  });

  await test('a car that has backed up is done with it, and can free itself again later', () => {
    const { traffic, run } = createTown(3);
    run(5);
    const moving = traffic.active.filter((car) => car.state === 'drive');
    for (const car of moving) car.reverse = 0.5;
    run(4);
    assert(moving.length > 10 && moving.every((car) => car.reverse >= 0), `left over: ${moving.map((car) => car.reverse).filter((left) => left < 0)}`);
    assert(moving.some((car) => car.reverse === 0));
  });

  await test('two cars nose to side in a junction get free of each other, also with a third close behind', () => {
    let knots = 0;
    for (const seed of [3, 7, 42]) {
      for (const crowded of [false, true]) {
        for (const first of [0, 1]) {
          const { ctx, traffic, run } = createTown(seed);
          const { rules, routes } = traffic;
          const pair = crossing(rules, knots);
          traffic.clear();
          const middle = pointAlong(pair.a.edge, pair.s);
          ctx.focus.position.set(middle.x, 0, middle.z);
          ctx.camera.position.set(middle.x, 9, middle.z + 12); // in sight, so nobody is taken away
          ctx.camera.lookAt(middle.x, 0, middle.z);
          ctx.camera.updateMatrixWorld();
          traffic.setAmount(3);
          for (let i = 0; i < 20 && traffic.active.length < 3; i++) traffic.fill();
          const [low, third, high] = [...traffic.active].sort((a, b) => a.id - b.id);
          const turns = first ? [pair.b, pair.a] : [pair.a, pair.b];
          if (!crowded) Object.assign(third, { state: 'parked', wait: 1e6, v: 0 });
          // As near to each other as they can stand without touching.
          for (let back = 0; back < 2; back += 0.05) {
            put(low, turns[0], (first ? pair.t : pair.s) - high.width / 2 - low.length / 2 - back, routes);
            put(high, turns[1], (first ? pair.s : pair.t) - low.width / 2 - high.length / 2 - back, routes);
            if (crowded) put(third, turns[1], high.way.s - high.length / 2 - third.length / 2 - 0.3, routes);
            else third.transform.current.position.x = 1e4;
            run(1 / 60);
            if (!overlap(boxOf(low), boxOf(high))) break;
          }
          assert(!overlap(boxOf(low), boxOf(high)), 'they start apart');
          const goals = [low, high].map((car) => car.way.pieces[2]);
          let [free, now] = [null, 0];
          for (; now < 60 && free === null; now += 0.25) {
            run(0.25);
            assert(!overlap(boxOf(low), boxOf(high)), `seed ${seed}: one in the other after ${now} s`);
            if ([low, high].every((car, i) => car.state === 'drive' && (car.way.piece === goals[i] || car.way.pieces.indexOf(goals[i]) < 0))) free = now;
          }
          assert(free !== null, `seed ${seed}, ${crowded ? 'with' : 'without'} a third, ${first ? 'swapped' : 'plain'}: still there after a minute: ${[low, high].map((c) => `${c.id} v ${c.v.toFixed(1)} gap ${c.gap.toFixed(1)} ${c.why} reverse ${c.reverse.toFixed(1)}`)}`);
          knots += 1;
        }
      }
    }
    assert(knots === 12);
  });

  await test('a queue close behind a car that parked in the way gets past it', () => {
    let queues = 0;
    for (const seed of [3, 7, 42]) {
      const { ctx, traffic, run } = createTown(seed);
      const { routes } = traffic;
      const streets = routes.lanes.map((side) => side[side.length - 1]).filter((lane) => lane && lane.length > 90);
      for (const lane of [0, 1, 2, 3].map((i) => streets[i * 5]).filter(Boolean)) {
        traffic.clear();
        const middle = pointAlong(lane, 50);
        ctx.focus.position.set(middle.x, 0, middle.z);
        ctx.camera.position.set(middle.x, 9, middle.z + 12);
        ctx.camera.lookAt(middle.x, 0, middle.z);
        ctx.camera.updateMatrixWorld();
        traffic.setAmount(3);
        for (let i = 0; i < 20 && traffic.active.length < 3; i++) traffic.fill();
        const [parked, first, second] = traffic.active;
        let front = 60;
        for (const [car, gap] of [[parked, 0], [first, 3.6], [second, 0.8]]) {
          front -= gap;
          car.way.begin(lane, front - car.length / 2);
          Object.assign(car, { v: 0, route: [], goal: null, reverse: 0, hold: 0, stuck: 0, waited: 0, turn: null, committed: false });
          front -= car.length;
        }
        run(1 / 60);
        Object.assign(parked, { state: 'parked', wait: 1e6, v: 0 });
        const cars = [parked, first, second];
        let free = null;
        for (let now = 0; now < 60 && free === null; now += 0.25) {
          run(0.25);
          for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) assert(!overlap(boxOf(cars[i]), boxOf(cars[j])), `seed ${seed}: one in the other after ${now} s`);
          if ([first, second].every((car) => car.way.piece !== lane || car.way.s > 62)) free = now;
        }
        assert(free !== null, `seed ${seed}: still there after a minute: ${[first, second].map((c) => `${c.id} v ${c.v.toFixed(1)} gap ${c.gap.toFixed(1)} s ${c.way.s.toFixed(0)} stuck ${c.stuck.toFixed(0)} reverse ${c.reverse.toFixed(1)}`)}`);
        queues += 1;
      }
    }
    assert(queues >= 9, `${queues} queues`);
  });

  await test('whoever has given way for very long is let in, whoever has just come is not', () => {
    const first = { long: 0, short: 0 };
    let tries = 0;
    for (const seed of [3, 7, 42]) {
      const { ctx, traffic, run } = createTown(seed);
      const { rules, routes } = traffic;
      const pairs = [];
      for (const a of rules.turns.values()) {
        if (rules.lit[a.junction] || a.from.length < 45) continue;
        const met = rules.meets(a).find(({ turn: b }) => b.from !== a.from && b.from.length > 45 && rules.yields(a, b) && !rules.yields(b, a));
        if (met) pairs.push([a, met.turn]);
      }
      for (const [a, b] of [0, 1, 2].map((i) => pairs[Math.floor((i * pairs.length) / 3)]).filter(Boolean)) {
        tries += 1;
        for (const kind of ['long', 'short']) {
          traffic.clear();
          const at = pointAlong(a.edge, 0);
          ctx.focus.position.set(at.x, 0, at.z);
          ctx.camera.position.set(at.x, 9, at.z + 12);
          ctx.camera.lookAt(at.x, 0, at.z);
          ctx.camera.updateMatrixWorld();
          traffic.setAmount(2);
          for (let i = 0; i < 20 && traffic.active.length < 2; i++) traffic.fill();
          const [waiting, coming] = traffic.active;
          put(waiting, a, -waiting.length / 2 - 1.4, routes);
          put(coming, b, -26, routes);
          coming.v = 8;
          run(0.2); // both have looked: the time counts from here
          Object.assign(waiting, { waited: kind === 'long' ? 60 : 0, why: 'giving way' });
          const goals = [waiting.way.pieces[2], coming.way.pieces[2]];
          for (let now = 0; now < 40; now += 0.1) {
            run(0.1);
            assert(!overlap(boxOf(waiting), boxOf(coming)), 'they touch');
            if (coming.way.piece === goals[1]) break;
            if (waiting.way.piece === goals[0]) {
              first[kind] += 1;
              break;
            }
          }
        }
      }
    }
    assert(tries >= 5 && first.long > first.short && first.long >= tries * 0.7, `${tries} tries, went first: ${JSON.stringify(first)}`);
  });

  await test('a car on the hook of the tow truck is never taken back, one that was let go is', () => {
    const { ctx, traffic, run } = createTown(3);
    run(10);
    const car = traffic.active.find((one) => one.state === 'drive');
    const { position } = car.transform.current;
    const at = position.clone();
    const go = (metres) => {
      ctx.focus.position.set(at.x + metres, 0, at.z);
      ctx.camera.position.set(at.x + metres, 2, at.z);
      ctx.camera.lookAt(at.x + metres * 2, 2, at.z); // looks away from it
      ctx.camera.updateMatrixWorld();
    };
    const isThere = () => car.state === 'taken' && !car.vehicle.slot.hidden && position.distanceTo(at) < 0.01;
    traffic.release(car.id);
    ctx.events.emit('car_hooked', { truckId: -1, vehicleId: car.id, position: at });
    go(200);
    run(20);
    assert(isThere(), `on the hook, 200 m away: ${car.state}`);
    ctx.events.emit('car_unhooked', { truckId: -1, vehicleId: car.id, reason: 'gone', position: at });
    run(20);
    assert(isThere(), `the street under it was put away: ${car.state}`);
    go(5);
    run(2);
    assert(isThere(), 'still there on the way back');
    ctx.events.emit('car_hooked', { truckId: -1, vehicleId: car.id, position: at });
    ctx.events.emit('car_unhooked', { truckId: -1, vehicleId: car.id, reason: 'player', position: at });
    go(200);
    run(2);
    assert(car.state !== 'taken', 'let go by the player: back to the traffic');
  });

  await test('getting into a car again that was taken before leaves the others in the traffic alone', () => {
    const { ctx, traffic } = createTown(1);
    const { id } = traffic.active[0];
    const enter = () => ctx.events.emit('vehicle_entered', { vehicleId: id, driverId: 1, position: { x: 0, y: 0, z: 0 } });
    const before = traffic.active.length;
    enter();
    enter();
    assert(traffic.active.length === before - 1 && !traffic.active.some((car) => car.id === id), `${before} cars, then ${traffic.active.length}`);
  });
  await test('drivers keep their distance, stop in time and differ', () => {
    for (const driver of Object.values(DRIVERS)) {
      let [v, gap] = [15, 70];
      for (let i = 0; i < 60 * 40; i++) {
        v = Math.max(0, v + follow(driver, v, 15, gap) / 60);
        gap -= v / 60;
      }
      assert(gap > 1 && gap < 4 && v < 0.05, `stands ${gap} m behind, ${v} m/s`);
    }
    assert(Math.abs(speedBefore(0, 8, 4) - 8) < 1e-9);
    assert(pickDriver(() => 0) === 'careful' && pickDriver(() => 0.99) === 'impatient');
    assert(busyAt(8 * 60) > busyAt(13 * 60) && busyAt(13 * 60) > busyAt(3 * 60) && Math.abs(busyAt(24 * 60 - 1) - busyAt(0)) < 0.05, 'by the hour');
  });

  await test('a way goes on over its pieces, and a shift to the side starts and ends smoothly', () => {
    const line = (x0, x1) => ({ points: [{ x: x0, z: 0 }, { x: x1, z: 0 }], lengths: [0, x1 - x0], length: x1 - x0 });
    const way = createWay();
    way.begin(line(0, 20), 5);
    way.pieces.push(line(20, 60));
    way.shift(2, 10, 5);
    const seen = [];
    for (let i = 0; i < 60; i++) {
      way.advance(0.5);
      seen.push(way.point(0, {}));
    }
    assert(Math.abs(seen[59].x - 35) < 1e-6 && Math.abs(seen[59].z - 2) < 1e-6, 'where it should be');
    assert(seen.every((p, i) => !i || Math.abs(p.z - seen[i - 1].z) < 0.2), 'no jump sideways');
  });

  await test('two that would cross never both have green, unless one has to give way', () => {
    for (const seed of [1, 7, 42]) {
      const plan = createCityPlan(seed);
      const rules = createJunctionRules(plan.network);
      for (const turn of rules.turns.values()) {
        if (plan.network.junctions[turn.junction].circle) continue; // in a circle whoever is in it goes first
        for (const { turn: other } of rules.meets(turn)) {
          assert(rules.yields(turn, other) !== rules.yields(other, turn) || turn.junction !== other.junction || rules.yields(turn, other) === false, 'one gives way');
          for (let time = 0; time < 36; time += 1.5) {
            if (rules.lamp(turn, time) !== 'green' || rules.lamp(other, time) !== 'green') continue;
            assert(rules.yields(turn, other) || rules.yields(other, turn) || turn.from === other.from, `seed ${seed}, junction ${turn.junction}`);
          }
        }
      }
    }
  });

  await test('four minutes of rush hour in three cities: no car in another, nobody stands for long, all come and go unseen', () => {
    for (const seed of [1, 2, 7]) {
      const town = createTown(seed);
      const { traffic } = town;
      const stood = new Map();
      const known = new Set(traffic.active);
      let moving = 0;
      let count = 0;
      town.run(240, () => {
        const boxes = traffic.active.map(boxOf);
        traffic.active.forEach((car, i) => {
          count += 1;
          moving += car.v > 0.5;
          stood.set(car, car.state === 'drive' && car.v < 0.3 ? (stood.get(car) ?? 0) + 0.25 : 0);
          assert(stood.get(car) < 75, `seed ${seed}: car ${car.id} stands: ${car.why}`);
          for (let k = 0; k < i; k++) if (Math.hypot(boxes[i].x - boxes[k].x, boxes[i].z - boxes[k].z) < 6) assert(!overlap(boxes[i], boxes[k]), `seed ${seed}: ${car.id} in ${traffic.active[k].id}`);
          if (known.has(car)) return;
          known.add(car);
          const { x, z } = car.transform.current.position;
          assert(town.sight.hidden(x, z, 0, 20), `seed ${seed}: came in sight at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        });
        for (const car of known) if (!traffic.active.includes(car)) known.delete(car);
      });
      assert(moving / count > 0.55, `seed ${seed}: only ${moving / count} on the move`);
      assert(traffic.active.length > 22, `seed ${seed}: ${traffic.active.length} cars`);
    }
  });

  await test('a car left in a lane is driven round', () => {
    const town = createTown(1);
    const lane = town.traffic.routes.lanes.flat().filter((l) => l.length > 70).sort((a, b) => Math.hypot(a.points[0].x + 110, a.points[0].z - 20) - Math.hypot(b.points[0].x + 110, b.points[0].z - 20))[0];
    const at = town.plan && lane.points.length && { ...lane.points[0], ...(() => {
      const [a, b] = [lane.points[0], lane.points[lane.points.length - 1]];
      const far = Math.hypot(b.x - a.x, b.z - a.z);
      return { dirX: (b.x - a.x) / far, dirZ: (b.z - a.z) / far };
    })() };
    town.addWreck(at.x + at.dirX * 35, at.z + at.dirZ * 35, at.dirX, at.dirZ);
    town.run(420);
    assert(town.traffic.stats.bypassed > 0, 'nobody went round');
  });

  await test('the streets of the race are empty from the start and stay so, and open again', () => {
    const town = createTown(1);
    const { traffic } = town;
    const course = planCourse(town.plan);
    const streets = traffic.waysOf(course.points);
    assert(streets.ways.size > 8 && streets.junctions.size > 3, `${streets.ways.size} ways`);
    town.run(20);
    traffic.close(streets);
    const inside = () => traffic.active.filter((car) => car.way.piece.kind === 'lane' && streets.ways.has(traffic.routes.wayOf(car.way.piece)));
    assert(!inside().length, 'empty at once');
    town.run(90, () => assert(!inside().length, 'somebody drove in'));
    traffic.close(null);
    town.run(60);
    assert(traffic.active.length > 20);
    traffic.empty(true);
    town.run(120);
    assert(traffic.active.length < 8, `${traffic.active.length} left during a small activity`);
  });

  await test('the same city begins with the same traffic, and fewer cars at night', () => {
    const facts = (town) => town.traffic.active.map((car) => `${car.id} ${car.kind} ${car.transform.current.position.x.toFixed(3)}`).join();
    const [a, b] = [createTown(5), createTown(5)];
    a.run(10);
    b.run(10);
    assert(facts(a) === facts(b) && facts(a) !== '');
    a.traffic.setAmount(0);
    assert(!a.traffic.active.length && a.traffic.cars.every((car) => car.vehicle.slot.hidden), 'switched off');
    const night = createTown(5, null);
    night.ctx.clock.minutes = 3 * 60;
    night.traffic.clear();
    night.traffic.fill();
    assert(night.traffic.active.length <= 4, `${night.traffic.active.length} cars at three in the morning`);
  });
}
