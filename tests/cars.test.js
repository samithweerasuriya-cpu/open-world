import * as THREE from 'three';
import { createSkin, STYLES } from '../src/vehicles/car-body.js';
import { BODIES, buildCarGeometry, buildDoorGeometry, buildWheelGeometry, doorPoint, SEAT_COLOR } from '../src/vehicles/car-models.js';
import { assert } from './run.js';

const GAP = 0.03;
/** Everything with a cabin; motorbikes have their own tests. */
const CARS = Object.keys(BODIES).filter((id) => !BODIES[id].bike);

/** Outward planes of the sloping glass. */
function glassPlanes(glass) {
  const p = glass.getAttribute('position');
  const planes = [];
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    planes.push(new THREE.Plane().setFromCoplanarPoints(a, b, c));
  }
  return planes;
}

export default async function (test) {
  await test('seats and headrests stay 3 cm inside the glass', () => {
    const seat = new THREE.Color(SEAT_COLOR);
    for (const id of CARS) {
      const { trim, glass } = buildCarGeometry(id);
      const planes = glassPlanes(glass);
      const belt = BODIES[id].hull / 2;
      const position = trim.getAttribute('position');
      const color = trim.getAttribute('color');
      const v = new THREE.Vector3();
      let above = 0;
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(color.getX(i) - seat.r) + Math.abs(color.getY(i) - seat.g) + Math.abs(color.getZ(i) - seat.b) > 1e-5) continue;
        v.fromBufferAttribute(position, i);
        if (v.y < belt) continue;
        above += 1;
        const gap = -Math.max(...planes.map((plane) => plane.distanceToPoint(v)));
        assert(gap >= GAP, `${id}: seat ${(gap * 100).toFixed(1)} cm from the glass at ${v.toArray().map((n) => n.toFixed(2))}`);
      }
      assert(above > 20, `${id}: found no seats above the window line`);
    }
  });

  await test('every body fits its collider, has no holes in its numbers, and stays within its triangles', () => {
    const LIMITS = { paint: 5200, trim: 7500, far: 1500, low: 800 };
    for (const id of CARS) {
      const { width, length } = BODIES[id];
      const made = buildCarGeometry(id);
      for (const [part, most] of Object.entries(LIMITS)) {
        for (const name of ['position', 'normal']) assert(made[part].getAttribute(name).array.every(Number.isFinite), `${id}, ${part}: ${name}`);
        const triangles = made[part].getAttribute('position').count / 3;
        assert(triangles < most, `${id}, ${part}: ${triangles} triangles`);
      }
      const skin = createSkin(BODIES[id], STYLES[id]);
      for (const p of skin.outline) {
        for (const [y] of skin.profile(p)) {
          const [x, , z] = skin.place(p, y);
          assert(x <= width / 2 + 0.04 && Math.abs(z) <= length / 2 + 0.01, `${id}: ${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
      }
      for (const lamp of [made.lamps.front, made.lamps.back]) assert(lamp.every(Number.isFinite) && lamp[0] > 0.4 && Math.abs(lamp[2]) > length / 2 - 0.4, `${id}: a lamp at ${lamp}`);
    }
  });

  await test('the shapes for the street and the horizon are as large as the close one', () => {
    for (const id of CARS) {
      const made = buildCarGeometry(id);
      const size = (geometry) => {
        geometry.computeBoundingBox();
        return geometry.boundingBox;
      };
      const near = size(made.paint);
      for (const part of ['far', 'low']) {
        const box = size(made[part]);
        // Mirrors, aerials and the spare wheel are left out or simpler.
        assert(Math.abs(box.min.z - near.min.z) < 0.09 && box.max.y - near.max.y > -0.06, `${id}, ${part}: ${box.min.z.toFixed(2)} against ${near.min.z.toFixed(2)}`);
        assert(box.max.x >= BODIES[id].width / 2 - 0.05, `${id}, ${part}: only ${box.max.x.toFixed(2)} wide`);
      }
    }
  });

  await test('door and handle lie on the side of their car, and wheels have the size of one', () => {
    const v = new THREE.Vector3();
    for (const id of CARS) {
      const skin = createSkin(BODIES[id], STYLES[id]);
      for (const side of [-1, 1]) {
        doorPoint(v, id, side, 0, 'handle');
        const [x] = skin.side(v.z, v.y);
        assert(Math.abs(Math.abs(v.x) - x) < 0.05, `${id}: the handle is ${(Math.abs(v.x) - x).toFixed(3)} m off the door`);
      }
      const door = buildDoorGeometry(id);
      door.computeBoundingBox();
      assert(door.boundingBox.max.x < 0.05 && door.boundingBox.max.z < 1.1, `${id}: door`);
      const wheel = buildWheelGeometry(id);
      wheel.computeBoundingBox();
      assert(Math.abs(wheel.boundingBox.max.y - 1) < 0.01 && wheel.boundingBox.max.x < 0.56, `${id}: wheel`);
    }
  });
}
