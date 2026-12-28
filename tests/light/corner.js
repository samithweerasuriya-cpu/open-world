/**
 * The street corner the light test draws: a brick walk-up with four shops, a concrete office on
 * either side, asphalt with a puddle, lamp posts, trees, a parked car and one person. Shapes come
 * from the game's own generators; materials are plain physically based ones, which the effects
 * need for roughness. The brick building's corner is at the origin; +x is east.
 */
import * as THREE from 'three';
import { PAVEMENT_HEIGHT } from '../../src/config.js';
import { createRng } from '../../src/core/rng.js';
import { buildCharacterGeometry, SLOT } from '../../src/player/character/body.js';
import { DEFAULT_LOOK } from '../../src/player/character/character.js';
import { applyPose, gaitPose, POSE_SIZE } from '../../src/player/character/pose.js';
import { createSkeleton } from '../../src/player/character/rig.js';
import { BODIES, buildCarGeometry, buildWheelGeometry } from '../../src/vehicles/car-models.js';
import { GeoBuilder } from '../../src/world/geo-builder.js';
import { lamp, tree } from '../../src/world/props.js';
import { asphaltSurface, brickSurface, concreteSurface, createFoliageTexture, pavingSurface, shopRow, signTexture } from './textures.js';

const PAVEMENT = 3; // metres from the walls to the kerb
const KERB = 0.15;
const ROAD = 10;
const SHOP_HEIGHT = 4;
const BRICK = 0x9a5f4b;
const PALE = 0xb5afa3;
/** Metres one repeat of each texture covers. */
const TILE = { brick: 2, asphalt: 2, paving: 2.4, concrete: 3 };
/** Lamp posts: x, z and the turn that points the arm over the road. */
const LAMPS = [[2.4, 2.4, Math.PI], [-13.5, 2.4, Math.PI], [2.4, -13, -Math.PI / 2]];

/** Upright rectangle at `out` metres from a wall, textured in metres. */
function panel(g, at, s0, s1, y0, y1, out, hex, tile) {
  g.quad(at(s0, y0, out), at(s1, y0, out), at(s1, y1, out), at(s0, y1, out), hex, [s0 / tile, y0 / tile, s1 / tile, y1 / tile]);
}

/** A block set against a wall: sills, frames, cornices. */
function ledge(g, at, s0, s1, y0, y1, out0, out1, hex) {
  // In this order the faces point outward. Mirrored, the back shows instead, level with the glass, and flickers against it.
  g.hexa([
    at(s0, y0, out0), at(s1, y0, out0), at(s1, y0, out1), at(s0, y0, out1),
    at(s0, y1, out0), at(s1, y1, out0), at(s1, y1, out1), at(s0, y1, out1),
  ], hex, { bottom: true });
}

/**
 * One side of a building with recessed windows.
 * @param {{ wall: GeoBuilder, trim: GeoBuilder, dark: GeoBuilder, lit: GeoBuilder }} parts
 * @param {(s: number, y: number, out: number) => number[]} at s runs left to right from outside
 */
function facade(parts, at, { width, y0, floors, floorHeight, bays, window, hex, tile, rng, litShare = 0.3 }) {
  const { wall, trim, dark, lit } = parts;
  const bay = width / bays;
  const deep = 0.16;
  for (let f = 0; f < floors; f++) {
    const base = y0 + f * floorHeight;
    const low = base + window.sill, high = low + window.height, end = base + floorHeight;
    panel(wall, at, 0, width, base, low, 0, hex, tile);
    panel(wall, at, 0, width, high, end, 0, hex, tile);
    for (let i = 0; i < bays; i++) {
      const left = i * bay + (bay - window.width) / 2, right = left + window.width;
      panel(wall, at, i * bay, left, low, high, 0, hex, tile);
      panel(wall, at, right, (i + 1) * bay, low, high, 0, hex, tile);
      // Reveals, so the glass sits back and the edge catches shade.
      trim.quad(at(left, low, 0), at(left, low, -deep), at(left, high, -deep), at(left, high, 0), PALE);
      trim.quad(at(right, low, -deep), at(right, low, 0), at(right, high, 0), at(right, high, -deep), PALE);
      trim.quad(at(left, high, -deep), at(right, high, -deep), at(right, high, 0), at(left, high, 0), PALE);
      ledge(trim, at, left - 0.08, right + 0.08, low - 0.1, low, -deep, 0.08, PALE);
      ledge(trim, at, left - 0.05, right + 0.05, high, high + 0.18, 0, 0.03, PALE);
      panel(rng.chance(litShare) ? lit : dark, at, left, right, low, high, -deep, 0xffffff, 1);
      const middle = (low + high) / 2;
      for (const [a, b, c, d] of [[left, right, middle - 0.03, middle + 0.03], [left, left + 0.05, low, high], [right - 0.05, right, low, high], [left, right, high - 0.05, high]]) {
        ledge(trim, at, a, b, c, d, -deep, -deep + 0.05, 0xd8d4c8);
      }
    }
  }
}

/** An irregular flat patch: water, or the damp ground around it. */
function patch(g, key, cx, cz, rx, rz, y, hex) {
  const rng = createRng('light-test', key);
  const waves = [2, 3, 5, 8].map((n) => [n, rng.range(0, 6.28), 0.2 / Math.sqrt(n)]);
  const SIDES = 72;
  const rim = (i) => {
    const a = ((i % SIDES) / SIDES) * Math.PI * 2;
    const r = waves.reduce((sum, [n, shift, size]) => sum + Math.sin(a * n + shift) * size, 1);
    return [cx + Math.cos(a) * r * rx, y, cz + Math.sin(a) * r * rz];
  };
  for (let i = 0; i < SIDES; i++) {
    const [a, b, c] = [[cx, y, cz], rim(i + 1), rim(i)];
    g.quad(a, b, c, c, hex);
  }
}

/** Flat ground gets its texture from its place, so neighbouring pieces join up. */
function groundUv(geometry, tile) {
  const p = geometry.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) uv.set([p.getX(i) / tile, -p.getZ(i) / tile], i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

function createPerson(material) {
  const geometry = buildCharacterGeometry();
  const look = geometry.getAttribute('look');
  const palette = Object.keys(SLOT).map((name) => new THREE.Color(DEFAULT_LOOK.colors[name]));
  const colors = new Float32Array(look.count * 3);
  for (let i = 0; i < look.count; i++) {
    const { r, g, b } = palette[Math.round(look.getX(i))];
    colors.set([r, g, b].map((v) => v * look.getY(i)), i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  for (const unused of ['look', 'rest']) geometry.deleteAttribute(unused);
  const skeleton = createSkeleton();
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.add(skeleton.bones[0]);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
  const pose = new Float32Array(POSE_SIZE);
  gaitPose(pose, 0.12, 1.4);
  applyPose(skeleton.bones, pose);
  return mesh;
}

/**
 * @param {THREE.Scene} scene
 * @returns {{ setWet: (wet: boolean) => void, setNight: (night: boolean) => void,
 *   lampHeads: THREE.Vector3[], materials: Record<string, THREE.MeshStandardMaterial> }}
 */
export function createCorner(scene) {
  const standard = (options) => new THREE.MeshStandardMaterial(options);
  const textured = (maps, relief, options) => standard({ ...maps, vertexColors: true, roughness: 1, normalScale: new THREE.Vector2(relief, relief), ...options });
  const shops = shopRow(['grocery', 'diner', 'laundry', 'bakery'], BRICK);
  const asphalt = asphaltSurface();
  const materials = {
    asphalt: textured(asphalt, 0.8),
    paint: textured({ normalMap: asphalt.normalMap }, 0.5, { roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    paving: textured(pavingSurface(), 0.8),
    brick: textured(brickSurface(), 1),
    concrete: textured(concreteSurface(), 0.8),
    trim: standard({ vertexColors: true, roughness: 0.75 }),
    glass: standard({ color: 0x161d21, roughness: 0.06 }),
    litGlass: standard({ color: 0x2a2a26, roughness: 0.08, emissive: 0xffc27a, emissiveIntensity: 0 }),
    shops: standard({ ...shops, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0 }),
    water: standard({ color: 0x0d0f10, roughness: 0.03, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    damp: standard({ color: 0x141516, roughness: 0.35, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    pole: standard({ vertexColors: true, roughness: 0.55, metalness: 0.4 }),
    bulb: standard({ color: 0xd8d2bd, roughness: 0.4, emissive: 0xffd9a0, emissiveIntensity: 0 }),
    leaves: standard({ map: createFoliageTexture(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, color: 0xa9b874 }),
    carPaint: standard({ vertexColors: true, color: BODIES.saloon.colors[3], roughness: 0.3, metalness: 0.15 }),
    carTrim: standard({ vertexColors: true, roughness: 0.5, metalness: 0.3 }),
    carGlass: standard({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.72 }),
    person: standard({ vertexColors: true, roughness: 0.85 }),
  };
  const add = (geometry, material, { casts = true, parent = scene } = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Ground. The road lies at 0, pavements a kerb higher.
  const edge = PAVEMENT + KERB;
  const far = edge + ROAD;
  const road = new GeoBuilder();
  road.flat(-40, edge, 40, 40, 0, 0x8b8d8e);
  road.flat(edge, -70, far, edge, 0, 0x8b8d8e);
  add(groundUv(road.build(), TILE.asphalt), materials.asphalt, { casts: false });
  const paving = new GeoBuilder();
  paving.flat(-40, -70, PAVEMENT, PAVEMENT, PAVEMENT_HEIGHT, 0xa8a59d);
  paving.flat(far + KERB, -70, 40, PAVEMENT, PAVEMENT_HEIGHT, 0xa8a59d);
  add(groundUv(paving.build(), TILE.paving), materials.paving, { casts: false });
  const kerb = new GeoBuilder();
  const STONE = 0x85827b;
  kerb.box(-18.5, 0, PAVEMENT + KERB / 2, 43 + KERB * 2, PAVEMENT_HEIGHT, KERB, STONE);
  kerb.box(PAVEMENT + KERB / 2, 0, -33.5, KERB, PAVEMENT_HEIGHT, 73, STONE);
  kerb.box(far + KERB / 2, 0, -33.5, KERB, PAVEMENT_HEIGHT, 73 + KERB * 2, STONE);
  kerb.box(27, 0, PAVEMENT + KERB / 2, 27, PAVEMENT_HEIGHT, KERB, STONE);
  add(groundUv(kerb.build(), TILE.concrete), materials.concrete, { casts: false });
  const paint = new GeoBuilder();
  const WHITE = 0x9d9c94;
  for (let i = 0; i < 8; i++) paint.flat(edge + 0.6 + i * 1.2, -2.6, edge + 1.2 + i * 1.2, 0.4, 0.004, WHITE);
  for (let i = 0; i < 12; i++) paint.flat(-40 + i * 4, 8.1, -38 + i * 4, 8.22, 0.004, 0xa3904f);
  add(groundUv(paint.build(), TILE.asphalt), materials.paint, { casts: false });

  // Buildings.
  const parts = () => ({ wall: new GeoBuilder(), trim: new GeoBuilder(), dark: new GeoBuilder(), lit: new GeoBuilder() });
  const brick = parts();
  const concrete = parts();
  const base = PAVEMENT_HEIGHT;
  const rng = createRng('light-test', 'windows');
  const south = (x) => (s, y, out) => [x + s, y, out];
  const east = (x, z) => (s, y, out) => [x + out, y, z - s];
  const west = (x, z) => (s, y, out) => [x - out, y, z + s];
  const upstairs = { y0: base + SHOP_HEIGHT, floors: 3, floorHeight: 3.2, window: { width: 1.15, height: 1.8, sill: 0.75 }, hex: BRICK, tile: TILE.brick, rng };
  facade(brick, south(-16), { ...upstairs, width: 16, bays: 7 });
  facade(brick, east(0, 0), { ...upstairs, width: 14, bays: 5 });
  facade(brick, east(0, 0), { ...upstairs, y0: base, floors: 1, floorHeight: SHOP_HEIGHT, width: 14, bays: 5, window: { width: 1.15, height: 1.8, sill: 1.3 } });
  const top = upstairs.y0 + 3 * 3.2;
  for (const [at, width] of [[south(-16), 16], [east(0, 0), 14]]) {
    panel(brick.wall, at, 0, width, top, top + 0.7, 0, BRICK, TILE.brick);
    ledge(brick.trim, at, -0.25, width + 0.25, top + 0.7, top + 1, -0.3, 0.3, 0x5d5a52);
    ledge(brick.trim, at, -0.05, width + 0.05, upstairs.y0 - 0.05, upstairs.y0 + 0.16, 0, 0.1, PALE);
  }
  const office = { y0: base, floors: 6, floorHeight: 3.3, window: { width: 2.2, height: 1.9, sill: 0.8 }, hex: 0xa7a59d, tile: TILE.concrete, rng, litShare: 0.4 };
  facade(concrete, south(-38), { ...office, width: 22, bays: 7 });
  facade(concrete, east(0, -14), { ...office, floors: 5, width: 24, bays: 8, hex: 0x9a978c });
  facade(concrete, west(far + KERB + PAVEMENT, -44), { ...office, floors: 7, width: 44, bays: 14 });
  facade(concrete, south(far + KERB + PAVEMENT), { ...office, floors: 7, width: 22, bays: 7 });
  // Solid cores: they stop light leaking in from behind and close the view at the far end.
  const core = new GeoBuilder();
  core.box(-8, base, -7.2, 15.6, top + 0.5, 13.6, 0x4a4a48);
  core.box(-27, base, -7.2, 21.6, 19.7, 13.6, 0x4a4a48);
  core.box(-8, base, -26.2, 15.6, 16.4, 23.6, 0x4a4a48);
  core.box(far + 14.2, base, -22.2, 21.6, 23, 43.6, 0x4a4a48);
  core.box(-14, 0, -64, 34, 17, 8, 0x8a8880);
  core.box(9, 0, -74, 26, 24, 8, 0x7c7b76);
  add(core.build(), materials.trim);
  for (const [set, wall] of [[brick, materials.brick], [concrete, materials.concrete]]) {
    add(set.wall.build({ uv: true }), wall);
    add(set.trim.build(), materials.trim);
    add(set.dark.build(), materials.glass, { casts: false });
    add(set.lit.build(), materials.litGlass, { casts: false });
  }

  // Shops, with real depth where the light shows it: signs and one awning.
  const shopWall = new GeoBuilder();
  const front = south(-16);
  shopWall.quad(front(0, base, 0), front(16, base, 0), front(16, base + SHOP_HEIGHT, 0), front(0, base + SHOP_HEIGHT, 0), 0xffffff, [0, 0, 1, 1]);
  add(shopWall.build({ uv: true }), materials.shops);
  const signs = [];
  [[0, '#2f4a3c', '#e8dfc4'], [3, '#7a2f28', '#f0e2c0'], [1, '#d8d4c6', '#2d4a66'], [12, '#3a3128', '#e2b866']].forEach(([name, back, ink], i) => {
    const map = signTexture(name, back, ink);
    const material = standard({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0 });
    const face = new GeoBuilder();
    const [s0, s1] = [i * 4 + 0.2, i * 4 + 3.8];
    face.quad(front(s0, base + 3.42, 0.14), front(s1, base + 3.42, 0.14), front(s1, base + 3.87, 0.14), front(s0, base + 3.87, 0.14), 0xffffff, [0, 0, 1, 1]);
    add(face.build({ uv: true }), material);
    const box = new GeoBuilder();
    ledge(box, front, s0 - 0.04, s1 + 0.04, base + 3.38, base + 3.91, 0, 0.13, 0x2c2d2d);
    add(box.build(), materials.trim);
    signs.push(material);
  });
  const awning = new GeoBuilder();
  for (let i = 0; i < 12; i++) {
    const [s0, s1] = [12.2 + i * 0.3, 12.5 + i * 0.3];
    const hex = i % 2 ? 0xc9c0a8 : 0x5b3430;
    const [y0, y1] = [base + 2.75, base + 3.35];
    awning.quad(front(s0, y0, 1.25), front(s1, y0, 1.25), front(s1, y1, 0.02), front(s0, y1, 0.02), hex);
    awning.quad(front(s1, y0 - 0.01, 1.25), front(s0, y0 - 0.01, 1.25), front(s0, y1 - 0.02, 0.02), front(s1, y1 - 0.02, 0.02), 0x4a3a34);
    awning.quad(front(s0, y0 - 0.2, 1.25), front(s1, y0 - 0.2, 1.25), front(s1, y0, 1.25), front(s0, y0, 1.25), hex);
  }
  add(awning.build(), materials.trim);

  // Water. The first puddle is always there; rain adds the others.
  const water = new GeoBuilder();
  const damp = new GeoBuilder();
  patch(water, 'puddle', 2.6, 6.4, 2.1, 1.15, 0.006, 0xffffff);
  patch(damp, 'puddle', 2.6, 6.4, 2.45, 1.45, 0.005, 0xffffff);
  add(water.build(), materials.water, { casts: false });
  add(damp.build(), materials.damp, { casts: false });
  const more = new GeoBuilder();
  for (const [key, ...place] of [['a', -4.5, 7.4, 1.6, 0.7], ['b', 6.8, 3.4, 1.3, 0.8], ['c', 5.2, -7, 0.7, 2.2], ['d', -11, 3.75, 3.2, 0.42], ['e', 7.4, 8.2, 0.9, 0.5]]) patch(more, key, ...place, 0.006, 0xffffff);
  const rainWater = add(more.build(), materials.water, { casts: false });

  // Street furniture and life.
  const pole = lamp(true).build();
  const bulb = new GeoBuilder();
  bulb.box(0, 6.81, -2, 0.2, 0.03, 0.48, 0xffffff, { bottom: true });
  const bulbGeometry = bulb.build();
  const lampHeads = LAMPS.map(([x, z, turn]) => {
    const post = new THREE.Group();
    post.position.set(x, base, z);
    post.rotation.y = turn;
    scene.add(post);
    add(pole, materials.pole, { parent: post });
    add(bulbGeometry, materials.bulb, { parent: post, casts: false });
    post.updateMatrixWorld();
    return new THREE.Vector3(0, 6.7, -2).applyMatrix4(post.matrixWorld);
  });
  [[2, -7, 0], [2, -20, 1]].forEach(([x, z, shape]) => {
    const mesh = add(tree(shape, 120, 0.62).build({ uv: true }), materials.leaves);
    mesh.position.set(x, base, z);
    mesh.rotation.y = shape * 2 + 0.6;
  });

  const { clearance, hull, wheel } = BODIES.saloon;
  const car = new THREE.Group();
  car.position.set(-6.4, 0, edge + 1.15);
  car.rotation.y = Math.PI / 2;
  scene.add(car);
  const body = new THREE.Group();
  body.position.y = clearance + hull / 2;
  car.add(body);
  const shape = buildCarGeometry('saloon');
  shape.far.dispose();
  add(shape.paint, materials.carPaint, { parent: body });
  add(shape.trim, materials.carTrim, { parent: body });
  add(shape.glass, materials.carGlass, { parent: body, casts: false });
  const tyre = buildWheelGeometry();
  for (const side of [-1, 1]) {
    for (const z of [wheel.front, wheel.back]) {
      const mesh = add(tyre, materials.carTrim, { parent: car });
      mesh.position.set(side * wheel.track, wheel.radius, z);
      mesh.scale.set(wheel.width * side, wheel.radius, wheel.radius * side);
    }
  }

  const person = createPerson(materials.person);
  person.castShadow = person.receiveShadow = true;
  person.position.set(0.9, base, 1.5);
  person.rotation.y = -2.3;
  scene.add(person);

  const dry = Object.fromEntries(['asphalt', 'paving', 'paint', 'concrete', 'brick'].map((id) => [id, materials[id].normalScale.x]));
  return {
    materials,
    lampHeads,
    /** Wet ground is darker and smoother, and water fills the relief. */
    setWet(wet) {
      for (const [id, shade, rough, relief] of [['asphalt', 0.5, 0.36, 0.45], ['paving', 0.6, 0.42, 0.5], ['paint', 0.75, 0.5, 0.5], ['concrete', 0.8, 0.8, 1], ['brick', 0.8, 0.8, 1]]) {
        materials[id].color.setScalar(wet ? shade : 1);
        materials[id].roughness = (id === 'paint' ? 0.7 : 1) * (wet ? rough : 1);
        materials[id].normalScale.setScalar(dry[id] * (wet ? relief : 1));
      }
      rainWater.visible = wet;
    },
    setNight(night) {
      materials.litGlass.emissiveIntensity = night ? 0.55 : 0;
      materials.shops.emissiveIntensity = night ? 0.9 : 0.08;
      materials.bulb.emissiveIntensity = night ? 4 : 0;
      for (const sign of signs) sign.emissiveIntensity = night ? 0.45 : 0;
    },
  };
}
