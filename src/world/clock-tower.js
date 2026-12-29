import * as THREE from 'three';
import * as exact from '../core/exact-math.js';
import { DAY } from '../config.js';
import { GeoBuilder } from './geo-builder.js';
import { extend } from './shader-kit.js';

/** Metres. half: from the middle to the wall of the room with the dials. */
const SIZE = { shaft: 1.45, half: 1.75, dial: 1.42, room: 3.7, top: 21.5 };
const DIAL = { face: 0xe9e2cf, ink: 0x23262a, rim: 0x3d4a4a };
const CORNER = Math.SQRT2; // from the middle of a wall to a corner of a square
const BRICK = 0x82685c;
const STONE = 0xb9b2a2;
const COPPER = 0x68766e;
const HANDS = [{ length: 0.82, width: 0.13, turn: 60 * 12 }, { length: 1.2, width: 0.08, turn: 60 }]; // turn: minutes for one round

/**
 * The tower on the market square as plain structures. Its four dials look along the streets around the square.
 * @param {{ x: number, z: number, angle: number }} spot @param {number} y @param {object} add of city-plan.js
 */
export function planClockTower({ x, z, angle }, y, add) {
  const spin = angle + Math.PI / 4;
  const square = (from, half, height, top, hex, options) =>
    add.cylinder(x, y + from, z, half * CORNER, height, top * CORNER, hex, { sides: 4, spin, solid: false, ...options });
  add.cylinder(x, y, z, 2.15, 1.1, 2.05, STONE, { sides: 8, spin: angle + Math.PI / 8 });
  add.cylinder(x, y, z, SIZE.shaft * 1.15, SIZE.top, SIZE.shaft * 1.15, STONE, { hidden: true });
  square(1.1, SIZE.shaft, SIZE.top - 5.3, SIZE.shaft - 0.12, BRICK, { top: null });
  for (const from of [5.4, 10.6]) square(from, SIZE.shaft + 0.05, 0.28, SIZE.shaft + 0.02, STONE);
  const room = SIZE.top - SIZE.room;
  square(room - 0.5, SIZE.shaft, 0.5, SIZE.half + 0.12, STONE);
  square(room, SIZE.half, SIZE.room, SIZE.half, STONE, { top: null });
  square(SIZE.top, SIZE.half + 0.28, 0.3, SIZE.half + 0.28, STONE);
  square(SIZE.top + 0.3, SIZE.half + 0.05, 4.4, 0.12, COPPER);
  add.cylinder(x, y + SIZE.top + 4.6, z, 0.06, 1.7, 0.03, DIAL.rim, { sides: 5, solid: false });
}

function buildDial() {
  const g = new GeoBuilder();
  const SIDES = 28;
  const point = (radius, i, z) => [exact.sin((-i / SIDES) * Math.PI * 2) * radius, exact.cos((i / SIDES) * Math.PI * 2) * radius, z];
  const centre = [0, 0, 0.03];
  for (let i = 0; i < SIDES; i++) {
    const end = point(SIZE.dial, i + 1, 0.03);
    g.quad(centre, point(SIZE.dial, i, 0.03), end, end, DIAL.face);
    g.quad(point(SIZE.dial, i, 0.035), point(SIZE.dial + 0.13, i, 0.035), point(SIZE.dial + 0.13, i + 1, 0.035), point(SIZE.dial, i + 1, 0.035), DIAL.rim);
  }
  for (let hour = 0; hour < 12; hour++) {
    const [s, c] = [exact.sin((hour / 6) * Math.PI), exact.cos((hour / 6) * Math.PI)];
    const [from, wide] = hour % 3 ? [1.14, 0.04] : [1, 0.075];
    const at = (across, up) => [c * across + s * up, c * up - s * across, 0.04];
    g.quad(at(-wide, from), at(wide, from), at(wide, 1.33), at(-wide, 1.33), DIAL.ink);
  }
  return g;
}

/** How far a hand has turned to the right of twelve, in radians, at the time the clock on screen shows. */
export function handAngle(minutes, turn) {
  const shown = Math.floor(minutes / DAY.step) * DAY.step;
  return ((shown % turn) / turn) * Math.PI * 2;
}

/**
 * Dials and hands of the clock tower: two draw calls near it. The dials glow at night by themselves; that light
 * falls on nothing.
 * @param {{ x: number, z: number, y: number, angle: number }} tower
 */
export function createClockTower(scene, tower) {
  const material = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    key: 'clock-dial',
    color: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.5) * uNight * 0.85;',
  });
  const y = tower.y + SIZE.top - SIZE.room / 2;
  const sides = Array.from({ length: 4 }, (_, i) => {
    const turn = tower.angle + (i * Math.PI) / 2;
    const [nx, nz] = [exact.cos(turn), exact.sin(turn)];
    return new THREE.Matrix4().makeRotationY(exact.atan2(nx, nz)).setPosition(tower.x + nx * SIZE.half, y, tower.z + nz * SIZE.half);
  });
  const all = new GeoBuilder();
  for (const side of sides) all.merge(buildDial().transform(side));
  const dials = new THREE.Mesh(all.build(), material);
  const bar = new GeoBuilder();
  bar.quad([-0.5, -0.16, 0], [0.5, -0.16, 0], [0.32, 1, 0], [-0.32, 1, 0], DIAL.ink);
  const hands = new THREE.InstancedMesh(bar.build(), material, sides.length * HANDS.length);
  scene.add(dials, hands);

  const local = new THREE.Matrix4();
  const scale = new THREE.Matrix4();
  let shown = -1;
  let reach = Infinity;
  return {
    /** @param {number} metres beyond which the haze hides the tower */
    setReach(metres) {
      reach = metres;
    },
    update(minutes, camera) {
      dials.visible = hands.visible = exact.hypot(camera.position.x - tower.x, camera.position.z - tower.z) < reach;
      const now = Math.floor(minutes / DAY.step);
      if (now === shown) return;
      shown = now;
      HANDS.forEach(({ length, width, turn }, k) => {
        local.makeRotationZ(-handAngle(minutes, turn)).multiply(scale.makeScale(width, length, 1));
        local.elements[14] = 0.06 + k * 0.02;
        sides.forEach((side, i) => hands.setMatrixAt(i * HANDS.length + k, matrix.multiplyMatrices(side, local)));
      });
      hands.instanceMatrix.needsUpdate = true;
      hands.computeBoundingSphere();
    },
  };
}
const matrix = new THREE.Matrix4();
