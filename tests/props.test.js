import * as THREE from 'three';
import { planCourse } from '../src/activities/race-course.js';
import { FIXED_DT } from '../src/config.js';
import { createEntityStore } from '../src/core/entities.js';
import { createEventBus } from '../src/core/events.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { createCarBody, driveCar, rideHeight } from '../src/vehicles/car-physics.js';
import { buildChunkColliders } from '../src/world/chunk-builder.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { footprint, MAX_AWAKE, PROP_BEHAVIOUR } from '../src/world/prop-behaviour.js';
import { createPropBodies } from '../src/world/prop-bodies.js';
import { PROP_NAMES } from '../src/world/props.js';
import { assert } from './run.js';

const CARS = ['saloon', 'coupe', 'offroader'];
const KINDS = ['loose', 'breaks', 'solid', 'none', 'attached'];
const CRUISE = { throttle: 0.3, steer: 0, handbrake: false, offRoad: false, flooded: false };
const EMPTY = { network: { cityRect: { x0: -600, x1: 600, z0: -600, z1: 600 }, outerRects: [], blocks: [] }, decks: [] };

/** One car on flat ground, heading for props placed by the caller. */
async function createTrack(type, props) {
  const physics = await createPhysics();
  const events = createEventBus();
  const entities = createEntityStore();
  const { world, RAPIER } = physics;
  world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, -1, 0).setFriction(0.8).setCollisionGroups(COLLISION.world));
  const drawn = new Map();
  const bodies = createPropBodies({ physics, entities, events }, {
    move: (prop, matrix) => drawn.set(prop, matrix.clone()),
    restore: (prop) => drawn.delete(prop),
  }, () => true);
  const chunk = { cx: 3, cz: 3, buildings: [], structures: [], props: props.map((p) => ({ y: 0, yaw: 0, scale: 1, ...p })) };
  const built = [];
  buildChunkColliders(chunk, EMPTY, physics, built);
  bodies.addChunk('test', chunk, built);
  const hits = [];
  events.on('prop_hit', (hit) => hits.push(hit));
  const landings = [];
  events.on('prop_landed', (landing) => landings.push(landing));
  const car = createCarBody(physics, type);
  car.rigid.setEnabled(true);
  car.rigid.setTranslation({ x: 0, y: rideHeight(type), z: 0 }, true);
  const position = new THREE.Vector3();
  entities.create({ vehicle: { type, car }, transform: { current: { position } } });
  const coast = { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false };
  const step = (controls = coast) => {
    const speed = driveCar(car, controls);
    bodies.fixedUpdate();
    world.step();
    bodies.afterStep();
    bodies.update(1);
    position.copy(car.rigid.translation());
    return speed;
  };
  for (let i = 0; i < 40; i++) step();
  return { bodies, car, chunk, drawn, hits, landings, step, world, push: (speed) => car.rigid.setLinvel({ x: 0, y: 0, z: -speed }, true) };
}

/** Drive into a pole and return how upright it is ten seconds later: 1 is standing, 0 is flat. */
export async function fellPole(type, carType, kmh, x, yaw) {
  const track = await createTrack(carType, [{ type, x, z: -8, yaw }]);
  track.push(kmh / 3.6);
  for (let i = 0; i < 600; i++) track.step();
  const matrix = track.drawn.get(track.chunk.props[0]);
  track.world.free();
  return matrix ? matrix.elements[5] : 1;
}

export default async function (test) {
  await test('what was knocked over can be put back: as many stand as before, and none inside a car', async () => {
    const track = await createTrack('saloon', [-9, -12, -15, -18].map((z) => ({ type: 'bin', x: 0.3, z })));
    const all = track.bodies.standingCount;
    const run = () => {
      track.hits.length = 0;
      track.car.rigid.setTranslation({ x: 0, y: rideHeight('saloon'), z: 0 }, true);
      track.car.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      track.car.rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
      track.push(14);
      for (let i = 0; i < 150; i++) track.step();
      return track.hits.length;
    };
    const first = run();
    assert(first >= 3 && track.bodies.standingCount === all - first, `${first} hit, ${track.bodies.standingCount} stand`);
    track.car.rigid.setTranslation({ x: 0, y: rideHeight('saloon'), z: -12 }, true);
    track.step();
    const left = track.bodies.restore();
    assert(left.length > 0 && track.bodies.standingCount === all - left.length, `${left.length} blocked, ${track.bodies.standingCount} stand`);
    track.car.rigid.setTranslation({ x: 0, y: rideHeight('saloon'), z: 0 }, true);
    track.step();
    assert(track.bodies.restore(left).length === 0 && track.bodies.standingCount === all && track.bodies.fallenCount === 0 && track.drawn.size === 0, 'not all are back');
    assert(track.chunk.props.length === all, 'more than there were');
    assert(run() === first, 'a second run finds less to break');
    track.world.free();
  });

  await test('every prop type has exactly one behaviour', () => {
    const named = (name) => (/^tree\d+$/.test(name) ? 'tree' : name);
    for (const name of PROP_NAMES) assert(PROP_BEHAVIOUR[named(name)], `${name} has no behaviour`);
    for (const seed of [1, 7]) {
      for (const chunk of createCityPlan(seed).chunks.values()) for (const p of chunk.props) assert(PROP_BEHAVIOUR[p.type], `${p.type} has no behaviour`);
    }
    for (const [name, b] of Object.entries(PROP_BEHAVIOUR)) {
      assert(KINDS.includes(b.kind), `${name}: ${b.kind}`);
      assert(['none', 'attached'].includes(b.kind) === !b.shapes, `${name}: shapes`);
      if (b.kind === 'loose' || b.kind === 'breaks') assert(b.shapes.every((s) => s.mass > 0), `${name}: mass`);
    }
  });

  await test('props stay clear of lanes, parking, the race line and the start', () => {
    for (const seed of [1, 2, 7, 42, 99]) {
      const plan = createCityPlan(seed);
      const props = [...plan.chunks.values()].flatMap((c) => c.props).filter((p) => PROP_BEHAVIOUR[p.type].shapes);
      const lines = plan.network.graph.edges.map((e) => e.points);
      lines.push(planCourse(plan).points);
      const segments = lines.flatMap((points) => points.slice(1).map((b, i) => [points[i], b]));
      for (const prop of props) {
        const near = segments.filter(([a, b]) => prop.x > Math.min(a.x, b.x) - 6 && prop.x < Math.max(a.x, b.x) + 6 && prop.z > Math.min(a.z, b.z) - 6 && prop.z < Math.max(a.z, b.z) + 6);
        const where = `seed ${seed}: ${prop.type} at ${prop.x.toFixed(1)},${prop.z.toFixed(1)}`;
        for (const c of footprint(prop)) {
          for (const [a, b] of near) {
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
            assert(Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z) > 1.1 + c.r, `${where} blocks a lane`);
          }
          for (const s of [...plan.parking, ...plan.spawn.cars]) {
            const along = Math.abs((c.x - s.x) * s.dirX + (c.z - s.z) * s.dirZ);
            const across = Math.abs((c.x - s.x) * s.dirZ - (c.z - s.z) * s.dirX);
            assert(along > 2.7 + c.r || across > 1.1 + c.r, `${where} blocks parking`);
          }
          const { player } = plan.spawn;
          assert(Math.hypot(player.x - c.x, player.z - c.z) > 0.5 + c.r, `${where} blocks the start`);
        }
      }
    }
  });

  await test('cars knock over, break off or stop at each prop, at 20 and 60 km/h', async () => {
    const failures = [];
    for (const [type, b] of Object.entries(PROP_BEHAVIOUR)) {
      if (b.kind === 'attached') continue;
      for (const carType of CARS) {
        for (const kmh of [20, 60]) {
          const track = await createTrack(carType, [{ type, x: 0.3, z: -8 }]);
          const [prop] = track.chunk.props;
          const start = kmh / 3.6;
          track.push(start);
          let lift = 0;
          let least = start;
          let z = 0;
          // Until the car is well past, or has been stopped for a while.
          for (let i = 0; i < 240 && z > -16; i++) {
            const speed = track.step(CRUISE);
            z = track.car.rigid.translation().z;
            lift = Math.max(lift, track.car.rigid.translation().y - rideHeight(carType));
            least = Math.min(least, speed);
          }
          const passed = z <= -16;
          const free = await createTrack(carType, []);
          free.push(start);
          for (let i = 0; i < 240 && free.car.rigid.translation().z > -16; i++) free.step(CRUISE);
          const lost = -free.car.rigid.linvel().z + track.car.rigid.linvel().z;
          const moved = track.drawn.has(prop);
          const note = `${type} ${carType} ${kmh}: passed ${passed}, moved ${moved}, hits ${track.hits.length}, lost ${lost.toFixed(2)} m/s, lift ${lift.toFixed(2)}`;
          let ok;
          if (b.kind === 'none') ok = passed && !moved && Math.abs(lost) < 0.05;
          else if (b.kind === 'loose') ok = passed && moved && track.hits.length === 1 && lost < (b.shapes[0].mass < 20 ? 1.1 : 1.5) && lift < 0.25;
          else if (b.kind === 'breaks' && kmh === 60) ok = passed && moved && track.hits.length === 1 && lost > 0.3 && lost < 6 && lift < 0.35;
          else ok = !moved && least < 1.5 && track.hits.length === 0;
          if (type === 'rubble' || type === 'bollard') ok = !moved && lost > 1; // low: a car may ride up
          if (!ok) failures.push(note);
          track.world.free();
          free.world.free();
        }
      }
    }
    assert(!failures.length, `\n${failures.join('\n')}`);
  });

  await test('a pole that breaks off falls over, wherever and however fast it is hit', async () => {
    const poles = Object.keys(PROP_BEHAVIOUR).filter((type) => PROP_BEHAVIOUR[type].kind === 'breaks' && PROP_BEHAVIOUR[type].pole);
    const standing = [];
    for (const type of poles) {
      for (const carType of CARS) {
        for (const kmh of [40, 50, 60, 90]) {
          for (const x of [-0.75, -0.25, 0, 0.5]) {
            for (const yaw of [0, 1.6, 3.5, 5.5]) {
              const up = await fellPole(type, carType, kmh, x, yaw);
              if (!(up < 0.5)) standing.push(`${type} ${carType} ${kmh} km/h, ${x} m off centre, turned ${yaw}: up ${up.toFixed(2)}`);
            }
          }
        }
      }
    }
    assert(!standing.length, `${standing.length} still stand\n${standing.join('\n')}`);
  });

  await test('what falls over is heard landing: seldom, not while it lies or is pushed, and a pole later than its hit', async () => {
    const seen = [];
    for (const type of Object.keys(PROP_BEHAVIOUR).filter((name) => ['loose', 'breaks'].includes(PROP_BEHAVIOUR[name].kind))) {
      const track = await createTrack('saloon', [{ type, x: 0.3, z: -8 }]);
      track.push(60 / 3.6);
      let hit = 0;
      const when = [];
      for (let i = 0; i < 600; i++) {
        track.step();
        if (!hit && track.hits.length) hit = i;
        while (when.length < track.landings.length) when.push(i - hit);
      }
      const { landings } = track;
      const note = `${type}: after ${when} steps at ${landings.map((l) => l.strength.toFixed(1))} m/s`;
      seen.push(note);
      assert(landings.length <= 8 && landings.every((l) => l.type === type && l.strength > 1 && l.strength < 20 && l.position.y < 4), note);
      assert(when.every((step, i) => i === 0 || step - when[i - 1] >= 12), note);
      if (PROP_BEHAVIOUR[type].pole) assert(landings.length > 0 && when.at(-1) > 20 && Math.max(...landings.map((l) => l.strength)) > 2, note);
      const before = landings.length;
      for (let i = 0; i < 300; i++) track.step();
      assert(landings.length === before, `${type} lands while it lies`);
      track.world.free();
    }
    assert(seen.length > 8);
  });

  await test('fallen props come to rest, are limited in number and go back when the chunk unloads', async () => {
    const props = Array.from({ length: 40 }, (_, i) => ({ type: 'bin', x: (i % 4) * 0.7 - 1, z: -6 - Math.floor(i / 4) * 1.2 }));
    props.push({ type: 'signal', x: 0, z: -40 }, { type: 'signalLamps', x: 0, z: -40 });
    const track = await createTrack('saloon', props);
    track.push(22);
    let most = 0;
    for (let i = 0; i < 1200; i++) {
      track.step();
      if (i > 240) most = Math.max(most, track.bodies.awakeCount); // four seconds after the crash
    }
    assert(track.hits.length > 20, `only ${track.hits.length} hit`);
    assert(most <= MAX_AWAKE, `${most} awake at once`);
    assert(track.bodies.awakeCount === 0, `${track.bodies.awakeCount} still awake`);
    track.car.rigid.setTranslation({ x: 0.2, y: rideHeight('saloon'), z: -30 }, true);
    track.car.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    track.push(18);
    for (let i = 0; i < 600; i++) track.step();
    const lamps = track.chunk.props.at(-1);
    const signal = track.chunk.props.at(-2);
    assert(track.drawn.get(lamps)?.equals(track.drawn.get(signal)), 'the lights must fall with their signal');
    const up = new THREE.Vector3().setFromMatrixColumn(track.drawn.get(signal), 1);
    assert(up.y < 0.5, `the signal still stands: ${up.y.toFixed(2)}`);
    for (const [prop, m] of track.drawn) assert(m.elements[13] > -0.5 && m.elements[13] < 3, `${prop.type} ended at ${[12, 13, 14].map((k) => m.elements[k].toFixed(1))}`);
    track.bodies.removeChunk('test');
    assert(track.drawn.size === 0 && track.bodies.fallenCount === 0 && track.bodies.standingCount === 0, 'not put back');
  });

  await test('ploughing through a dense pile throws nothing far and sinks nothing', async () => {
    for (const carType of CARS) {
      for (const speed of [8, 22, 40]) {
        const pile = Array.from({ length: 40 }, (_, i) => ({ type: ['bin', 'bag', 'barrel', 'bench', 'newsRed'][i % 5], x: (i % 4) * 0.9 - 1.3, z: -8 - Math.floor(i / 4) * 1.4 }));
        const track = await createTrack(carType, pile);
        track.push(speed);
        let high = 0;
        for (let i = 0; i < 600; i++) {
          track.step();
          high = Math.max(high, track.car.rigid.translation().y - rideHeight(carType));
        }
        const { z } = track.car.rigid.translation();
        for (const [prop, m] of track.drawn) {
          const [x, y, at] = [12, 13, 14].map((k) => m.elements[k]);
          assert(y > -0.3 && y < 4 && Math.abs(x) < 60 && at > z - 60 && at < 40, `${carType} at ${speed}: ${prop.type} ended at ${x.toFixed(1)},${y.toFixed(1)},${at.toFixed(1)}`);
        }
        assert(high < 0.6, `${carType} at ${speed}: lifted ${high.toFixed(2)} m`);
        track.world.free();
      }
    }
  });

  await test('a person nudges light props and not heavy ones', async () => {
    for (const [type, gives] of [['bin', true], ['bag', true], ['bench', false], ['newsRed', false], ['lamp', false], ['hydrant', false]]) {
      const track = await createTrack('saloon', [{ type, x: 0, z: 20 }]);
      let handle = null;
      track.world.forEachCollider((c) => {
        if (Math.abs(c.translation().z - 20) < 0.5) handle ??= c.handle;
      });
      for (let i = 0; i < 60; i++) {
        const fallen = track.drawn.get(track.chunk.props[0]);
        if (i < 20 && !fallen) track.bodies.push(handle, { x: 3, z: 0 });
        else if (i < 20) track.world.forEachCollider((c) => { if (c.isEnabled() && Math.abs(c.translation().z - 20) < 0.5) track.bodies.push(c.handle, { x: 3, z: 0 }); });
        track.step();
      }
      const x = track.drawn.get(track.chunk.props[0])?.elements[12] ?? 0;
      assert(gives ? x > 0.02 && x < 1.5 : x === 0, `${type} moved ${x.toFixed(2)} m`);
      track.world.free();
    }
  });
}
