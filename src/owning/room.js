import * as THREE from 'three';
import { GARAGE, INDOORS, OWNING } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { BODIES } from '../vehicles/car-models.js';
import { rideHeight } from '../vehicles/car-physics.js';
import { GeoBuilder } from '../world/geo-builder.js';

const { width: W, depth: D, height: H, more: MORE } = GARAGE.room;
const [X, Z] = [W / 2, D / 2];
const LEFT = -X - MORE; // the wall with the roller door
const BRICK = 0x7a5346;
const PLASTER = 0xb1aca0;
const CONCRETE = 0x8d8b84;
const STEEL = 0x5f676c;
const DARK = 0x3a3f43;
const WOOD = 0x8a6b48;
const PAINT = 0xc2a24a; // of the lines on the floor

/** Where a car stands in the room, in its coordinates: eight bays along the back, the last four behind a barrier until they are bought, the guest by the roller door, and what hangs behind the guest. */
const BAYS = [-8.6, -4.9, -1.2, 2.5, -12.3, -16, -19.7, -23.4].map((x) => ({ x, z: -Z + 3.9, yaw: Math.PI }));
const GUEST = { x: 2.2, z: 2.7, yaw: -Math.PI / 2 };
const HOOKED = { x: -4.6, z: 2.7, yaw: -Math.PI / 2 };

/** Places for people. */
const DOOR = { x: 7.4, z: Z - 0.7 };
const DESK = { x: X - 1.9, z: -1.4 };
const BENCH = { x: 7.6, z: -Z + 1.5 };
const START = { x: 7.4, z: Z - 1.9, yaw: 0.75 };

/** One mesh of boxes in the plain colours of the city. */
function build() {
  const g = new GeoBuilder();
  g.flat(LEFT, -Z, X, Z, 0, CONCRETE);
  g.quad([LEFT, H, -Z], [X, H, -Z], [X, H, Z], [LEFT, H, Z], 0x77746d);
  // Walls: brick below, plaster above, with a band between them. Seen from inside only.
  const wall = (a, b) => {
    const strip = (y0, y1, hex) => g.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], hex);
    strip(0, 1.3, BRICK);
    strip(1.3, 1.42, 0x5b5148);
    strip(1.42, H, PLASTER);
  };
  wall([LEFT, -Z], [X, -Z]);
  wall([X, -Z], [X, Z]);
  wall([X, Z], [LEFT, Z]);
  wall([LEFT, Z], [LEFT, -Z]);
  for (const x of [LEFT + 0.2, -21.55, -17.85, -14.15, -10.45, -6.75, -3.05, 0.65, 4.4, X - 0.2]) g.box(x, 0, -Z + 0.18, 0.4, H, 0.36, 0x9a958a);
  for (const z of [-4, 0, 4]) g.box(-MORE / 2, H - 0.34, z, W + MORE, 0.34, 0.24, STEEL, { bottom: true });
  // Lines between the bays, a yellow kerb at each, and old oil.
  for (const x of [-25.25, -21.55, -17.85, -14.15, -10.45, -6.75, -3.05, 0.65, 4.35]) g.flat(x - 0.05, -Z + 1, x + 0.05, -Z + 7.2, 0.006, PAINT);
  for (const { x } of BAYS) g.box(x, 0, -Z + 0.75, 1.7, 0.1, 0.16, PAINT);
  for (const [x, z, r] of [[-4.6, 3.1, 0.6], [-8.3, -3.2, 0.4], [2.9, 2.2, 0.75], [2.4, -4.6, 0.35]]) g.prism(x, 0.001, z, r, r * 0.9, 0.003, 9, 0x5d5a54);
  // The roller door the cars come in by.
  for (let i = 0; i < 12; i++) g.box(LEFT + 0.08, i * 0.29, 2.7, 0.1, 0.25, 4.4, i % 2 ? 0x74808a : 0x6b767f);
  g.box(LEFT + 0.2, 3.45, 2.7, 0.4, 0.42, 4.7, STEEL);
  for (const z of [0.42, 4.98]) g.box(LEFT + 0.1, 0, z, 0.2, 3.45, 0.14, PAINT);
  // The door to the street.
  g.box(DOOR.x, 0, Z - 0.05, 1.3, 2.35, 0.1, DARK);
  g.box(DOOR.x, 0.04, Z - 0.1, 1.05, 2.2, 0.08, 0x4d6b5c);
  g.box(DOOR.x, 1.25, Z - 0.13, 0.62, 0.75, 0.05, 0xc9d2d0);
  g.box(DOOR.x + 0.42, 1, Z - 0.16, 0.06, 0.16, 0.08, 0xb9b4a6);
  // The desk with its papers, and the board with the keys.
  g.box(X - 0.75, 0, DESK.z, 0.8, 0.98, 2.6, WOOD, { top: 0x6b543a });
  g.box(X - 0.75, 0.98, DESK.z - 0.75, 0.42, 0.24, 0.42, DARK, { topX: 0.3 });
  g.box(X - 0.8, 0.98, DESK.z + 0.3, 0.3, 0.05, 0.42, 0xd9d4c4);
  g.box(X - 0.72, 0.98, DESK.z + 0.85, 0.24, 0.1, 0.34, 0x8c3b32);
  g.box(X - 0.05, 1.55, DESK.z, 0.08, 1.05, 1.9, WOOD);
  for (let i = 0; i < 8; i++) g.box(X - 0.12, 1.75 + (i % 2) * 0.42, DESK.z - 0.7 + Math.floor(i / 2) * 0.46, 0.05, 0.2, 0.1, [0xb9b4a6, 0xc2a24a, 0x8c3b32, 0x4d6b5c][i % 4]);
  // A bench with a vice, tools above it, and tyres in the corner.
  g.box(7.6, 0.86, -Z + 0.5, 4.8, 0.1, 0.9, WOOD);
  for (const x of [5.4, 7.6, 9.8]) g.box(x, 0, -Z + 0.5, 0.12, 0.86, 0.8, STEEL);
  g.box(7.6, 0.3, -Z + 0.5, 4.6, 0.06, 0.8, STEEL);
  g.box(6.2, 0.96, -Z + 0.55, 0.3, 0.26, 0.42, 0x35506a);
  g.box(8.8, 0.96, -Z + 0.45, 0.8, 0.34, 0.4, 0x8c3b32);
  g.box(7.2, 0.36, -Z + 0.5, 0.7, 0.36, 0.5, WOOD);
  g.box(8.4, 0.36, -Z + 0.5, 0.6, 0.3, 0.5, 0x6d7466);
  g.box(7.6, 1.55, -Z + 0.05, 4.4, 1.15, 0.06, 0x57625c);
  for (let i = 0; i < 11; i++) g.box(5.7 + i * 0.38, 1.72 + (i % 3) * 0.12, -Z + 0.11, 0.07 + (i % 2) * 0.05, 0.42 + (i % 4) * 0.1, 0.05, i % 3 ? 0xa3a6a6 : 0x8c3b32);
  for (const [x, z, n] of [[X - 0.75, -Z + 2.1, 4], [X - 0.8, -Z + 2.95, 3], [X - 0.7, 4.6, 5]]) {
    for (let i = 0; i < n; i++) g.prism(x, i * 0.25, z, 0.36, 0.36, 0.23, 14, i % 2 ? 0x24272a : 0x2b2f32, { top: 0x1c1f21 });
  }
  // Drums and boxes on the other side.
  for (const [x, z, hex] of [[LEFT + 0.6, 6.7, 0x35506a], [LEFT + 1.3, 7.2, 0x8c3b32]]) g.prism(x, 0, z, 0.3, 0.3, 0.9, 12, hex, { top: 0x4a4f52 });
  g.box(LEFT + 2.6, 0, Z - 0.5, 1, 0.7, 0.8, WOOD);
  g.box(LEFT + 2.7, 0.7, Z - 0.5, 0.7, 0.45, 0.6, 0xa1845c);
  return g.build();
}

/** A barrier in front of a place that is not paid for: two posts, a board with stripes, and a lamp. */
function barrier() {
  const g = new GeoBuilder();
  for (const x of [-1.35, 1.35]) {
    g.box(x, 0, 0, 0.09, 1.02, 0.09, STEEL);
    g.box(x, 0, 0, 0.4, 0.06, 0.4, DARK);
  }
  for (let i = 0; i < 10; i++) g.box(-1.35 + 0.15 + i * 0.3, 0.72, 0.06, 0.3, 0.24, 0.03, i % 2 ? 0xd8d2c2 : 0x9c4a2c, { bottom: true });
  g.prism(1.35, 1.02, 0, 0.07, 0.06, 0.12, 8, 0xd98a2b);
  return g.build();
}

/** The strip lights, and a sign with the name of the shop. */
function lamps() {
  const g = new GeoBuilder();
  for (const z of [-5.4, 0.8, 5.4]) for (const x of [-21.5, -14, -7, 0, 7]) {
    g.quad([x - 1.5, H - 0.4, z - 0.12], [x + 1.5, H - 0.4, z - 0.12], [x + 1.5, H - 0.4, z + 0.12], [x - 1.5, H - 0.4, z + 0.12], 0xfff6e0);
  }
  return g.build();
}
function sign(name) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 96];
  const g = canvas.getContext('2d');
  g.fillStyle = '#2f4a57';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#e4dcc6';
  g.font = '700 58px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 256, 50, 480);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.86), new THREE.MeshBasicMaterial({ map }));
}

/**
 * The room of the garage, far below the shop: nothing of the city is near it, and the streets above stay loaded.
 * It is drawn on the layer INDOORS only, so the city needs nothing taken away.
 */
export function createRoom({ scene, physics, world }, { x, z, name }) {
  const { RAPIER } = physics;
  const y = -GARAGE.below;
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const shell = new THREE.Mesh(build(), world.materials.plain);
  shell.receiveShadow = true;
  const board = sign(name);
  board.position.set(-2.9, 3.1, Z - 0.03);
  board.rotation.y = Math.PI;
  group.add(shell, new THREE.Mesh(lamps(), new THREE.MeshBasicMaterial({ vertexColors: true })), board);
  for (const mesh of group.children) mesh.layers.set(INDOORS);
  group.traverse((o) => (o.matrixAutoUpdate = false, o.updateMatrix()));
  const fence = barrier();
  const fences = BAYS.map(({ x: bx, z: bz }, i) => {
    if (i < OWNING.places) return null;
    const mesh = new THREE.Mesh(fence, world.materials.plain);
    mesh.position.set(bx, 0, bz + 3.2);
    mesh.layers.set(INDOORS);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  });
  scene.add(group);

  const solid = (cx, cy, cz, sx, sy, sz) => physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(x + cx, y + cy, z + cz).setCollisionGroups(COLLISION.world),
  );
  const spots = [...BAYS, GUEST, HOOKED];
  let boxes = null;
  const makeSolid = () => {
    const middle = -MORE / 2;
    const wide = W + MORE + 2;
    solid(middle, -0.5, 0, wide, 1, D + 2);
    solid(middle, H + 0.5, 0, wide, 1, D + 2);
    solid(X + 0.5, H / 2, 0, 1, H, D + 2);
    solid(LEFT - 0.5, H / 2, 0, 1, H, D + 2);
    for (const side of [-1, 1]) solid(middle, H / 2, side * (Z + 0.5), wide, H, 1);
    solid(X - 0.75, 0.5, DESK.z, 0.8, 1, 2.6);
    solid(7.6, 0.5, -Z + 0.5, 4.8, 1, 0.9);
    solid(X - 0.75, 0.5, -Z + 2.5, 0.8, 1, 1.7);
    solid(X - 0.7, 0.6, 4.6, 0.75, 1.2, 0.75);
    solid(LEFT + 1.6, 0.5, Z - 0.6, 3.2, 1, 1.2);
    boxes = spots.map(({ x: cx, z: cz }) => {
      const collider = solid(cx, 0.8, cz, 1, 1.6, 1);
      collider.setEnabled(false);
      return collider;
    });
  };
  const placed = ({ x: px, z: pz, ...more }) => ({ ...more, x: x + px, y, z: z + pz });

  return {
    y,
    /** Before somebody goes in for the first time: until then the physics of the city is as if there were no room. */
    open() {
      if (!boxes) makeSolid();
    },
    bays: BAYS.map((_, i) => i),
    guest: BAYS.length,
    hooked: BAYS.length + 1,
    /** Where somebody stands who wants the place behind it. */
    barrier: (at) => placed({ x: BAYS[at].x, z: BAYS[at].z + 3.9 }),
    /** Take the barriers away from those that are paid for. */
    setPlaces(count) {
      fences.forEach((mesh, i) => mesh && (mesh.visible = i >= count));
    },
    door: placed(DOOR),
    desk: placed(DESK),
    bench: placed(BENCH),
    start: placed(START),
    /** Where a car of a type stands, and something solid in its place. @param {number} at one of the numbers above @param {string | null} type null: nothing stands there */
    stand(at, type) {
      const collider = boxes[at];
      collider.setEnabled(type !== null);
      if (type === null) return null;
      const spot = spots[at];
      const { width, length } = BODIES[type];
      const across = Math.abs(Math.sin(spot.yaw)) > 0.5;
      collider.setHalfExtents({ x: (across ? length : width) / 2, y: 0.8, z: (across ? width : length) / 2 });
      return { ...placed(spot), y: y + rideHeight(type) };
    },
    /** Metres from a point to what stands somewhere. */
    apart(at, type, px, pz) {
      const { x: cx, z: cz, yaw } = placed(spots[at]);
      const { width, length } = BODIES[type];
      const across = Math.abs(Math.sin(yaw)) > 0.5;
      return Math.hypot(Math.max(0, Math.abs(px - cx) - (across ? length : width) / 2), Math.max(0, Math.abs(pz - cz) - (across ? width : length) / 2));
    },
  };
}
