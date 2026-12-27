import * as THREE from 'three';
import { BODIES, buildCarGeometry, SEAT_COLOR } from '../src/vehicles/car-models.js';
import { assert } from './run.js';

const GAP = 0.03;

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
    for (const id of Object.keys(BODIES)) {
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
}
