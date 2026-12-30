import * as THREE from 'three';
import { MARKS, PLAYER } from '../src/config.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { createGroundMarks } from '../src/world/ground-marks.js';
import { groundAt } from '../src/world/underfoot.js';
import { assert } from './run.js';

/** The marks alone, below a car whose wheels are put down by hand. */
function setup(plan) {
  let mesh = null;
  const car = { slip: 0, pace: 10, locked: false, x: 0, z: 0 };
  car.controller = {
    wheelIsInContact: () => true,
    wheelContactPoint: (i, out) => Object.assign(out, { x: car.x + (i % 2 ? 0.8 : -0.8), y: 0, z: car.z + (i < 2 ? -1.4 : 1.4) }),
    wheelContactNormal: (i, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
  };
  const vehicle = { type: 'saloon', car, flooded: false };
  const player = {
    state: { vehicleId: 7, grounded: true, velocity: new THREE.Vector3(0, 0, -3) }, boarding: false, character: { phase: 0 },
    transform: { render: { position: new THREE.Vector3() } },
  };
  const marks = createGroundMarks({
    plan, player, vehicles: {}, scene: { add: (made) => (mesh = made) }, entities: { get: () => vehicle }, physics: { groundBelow: () => 0 },
  });
  /** Quads with something in them, as [kind, longest side]. */
  const pieces = () => {
    const { position, mark } = mesh.geometry.attributes;
    const found = [];
    for (let i = 0; i < marks.used; i++) {
      if (!mark.getZ(i * 4) && !mark.getZ(i * 4 + 2)) continue;
      found.push([mark.getW(i * 4), Math.hypot(position.getX(i * 4) - position.getX(i * 4 + 2), position.getZ(i * 4) - position.getZ(i * 4 + 2))]);
    }
    return found;
  };
  const drive = (x, from, metres) => {
    for (let d = 0; d <= metres; d += 0.17) {
      car.x = x;
      car.z = from - d;
      marks.fixedUpdate();
    }
  };
  return { marks, car, player, pieces, drive, mesh: () => mesh };
}

export default async function (test) {
  const plan = createCityPlan(1);
  const { cityRect } = plan.network;
  const beach = cityRect.x0 - 25;
  const straight = plan.network.segments.find((s) => s.length > 80 && Math.abs(s.points[0].x - s.points[s.points.length - 1].x) < 3);
  const road = { x: (straight.points[0].x + straight.points[straight.points.length - 1].x) / 2, z: (straight.points[0].z + straight.points[straight.points.length - 1].z) / 2 };

  await test('rolling leaves nothing on a road and two tracks in sand; sliding leaves rubber', () => {
    assert(groundAt(plan, road.x, road.z, 0) === 'asphalt' && groundAt(plan, beach, 60, 0) === 'sand', 'the places are not what this test needs');
    const rolling = setup(plan);
    rolling.drive(road.x, road.z, 15);
    assert(rolling.pieces().length === 0, 'a mark without a slide');
    rolling.car.slip = 40;
    rolling.drive(road.x, road.z, 15);
    const rubber = rolling.pieces();
    assert(rubber.length > 80 && rubber.every(([kind]) => kind === 0), `${rubber.length} pieces of rubber`);
    const sand = setup(plan);
    sand.drive(beach, 60, 15);
    const tracks = sand.pieces();
    assert(tracks.length > 40 && tracks.length < 70 && tracks.every(([kind]) => kind === 1), `${tracks.length} pieces of track`);
  });

  await test('a jump breaks the line, and the ring never grows', () => {
    const s = setup(plan);
    s.car.slip = 40;
    for (let i = 0; i < 40; i++) s.drive(beach, i % 2 ? 60 : -60, 20);
    assert(s.marks.used === MARKS.most, `${s.marks.used} pieces`);
    const longest = Math.max(...s.pieces().map(([, length]) => length));
    assert(longest < MARKS.piece + 0.2, `one piece is ${longest.toFixed(1)} m long`);
    assert(s.mesh().geometry.attributes.position.array.every(Number.isFinite), 'not a number');
  });

  await test('feet leave prints in sand, one a step, and none on the road or in the air', () => {
    const s = setup(plan);
    s.player.state.vehicleId = null;
    const walk = (x, z, grounded) => {
      s.player.state.grounded = grounded;
      for (let i = 0; i < 600; i++) {
        s.player.character.phase = (i / 60) % 1;
        s.player.transform.render.position.set(x, PLAYER.halfHeight + PLAYER.radius, z - i * 0.05);
        s.marks.update();
      }
    };
    walk(road.x, road.z, true);
    walk(beach, 60, false);
    assert(s.pieces().length === 0, 'prints where there should be none');
    walk(beach, 60, true);
    const prints = s.pieces();
    assert(prints.length >= 18 && prints.length <= 20 && prints.every(([kind, length]) => kind === 2 && Math.abs(length - MARKS.shoe.length) < 0.01), `${prints.length} prints in ten strides`);
  });
}
