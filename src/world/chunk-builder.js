import * as THREE from 'three';
import { CHUNK_SIZE, DECK_HEIGHT, PAVEMENT_HEIGHT } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createRng } from '../core/rng.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { pointAlong } from '../roads/polyline.js';
import { YELLOW } from './plan-streets.js';
import { DECALS } from './atlases.js';
import { addRoofDetails, addBuildingRelief, addBuildingShell, addBuildingStreetLevel } from './building-mesh.js';
import { GeoBuilder } from './geo-builder.js';
import { PROP_BEHAVIOUR, standingShapes } from './prop-behaviour.js';
import { FACADE, GROUND } from './surfaces.js';
import { GRASS_HEIGHT, TARMAC_HEIGHT } from './block-shapes.js';
import { clipSpan, clipToRect, insetPolygon } from './polygon.js';

const CELLS = 16;
const CELL = CHUNK_SIZE / CELLS;
const GROUND_THICKNESS = 2;
const DECK_THICKNESS = 0.5;
const GRASS = 0x4a5236;
const ASPHALT = 0x4b4d4e;
const PAVEMENT = 0x85837c;
const KERB = 0x7c7a73;
const PLANK = 0x75695c;

const chunkRect = ({ cx, cz }) => ({
  x0: cx * CHUNK_SIZE, x1: (cx + 1) * CHUNK_SIZE, z0: cz * CHUNK_SIZE, z1: (cz + 1) * CHUNK_SIZE,
});
const clip = (r, c) => {
  const out = { x0: Math.max(r.x0, c.x0), x1: Math.min(r.x1, c.x1), z0: Math.max(r.z0, c.z0), z1: Math.min(r.z1, c.z1) };
  return out.x1 - out.x0 > 0.01 && out.z1 - out.z0 > 0.01 ? out : null;
};
const overlaps = (r, c) => r.x0 < c.x1 && r.x1 > c.x0 && r.z0 < c.z1 && r.z1 > c.z0;
const contains = (r, c) => c.x0 >= r.x0 && c.x1 <= r.x1 && c.z0 >= r.z0 && c.z1 <= r.z1;

/** Terrain grid for a chunk, shared by the mesh and the collider. */
function terrainGrid(chunk, terrain) {
  const { x0, z0 } = chunkRect(chunk);
  const vertices = new Float32Array((CELLS + 1) ** 2 * 3);
  const indices = new Uint32Array(CELLS * CELLS * 6);
  let v = 0;
  for (let j = 0; j <= CELLS; j++) {
    for (let i = 0; i <= CELLS; i++) {
      const x = x0 + i * CELL;
      const z = z0 + j * CELL;
      vertices[v++] = x;
      vertices[v++] = terrain.height(x, z);
      vertices[v++] = z;
    }
  }
  let k = 0;
  const row = CELLS + 1;
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const a = j * row + i;
      indices.set([a, a + row, a + 1, a + 1, a + row, a + row + 1], k);
      k += 6;
    }
  }
  return { vertices, indices };
}

/** Run a layer to the end in one go. */
export function buildLayer(name, chunk, plan, materials) {
  const work = CHUNK_LAYERS[name](chunk, plan, materials);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/** Yields after each mesh: copying a large one takes a millisecond or more. */
function* groupOf(parts) {
  const group = new THREE.Group();
  for (const { builder, material, cast = false, reach = null, basicCount, ...options } of parts) {
    if (builder.isEmpty) continue;
    const mesh = new THREE.Mesh(builder.build(options), material);
    mesh.userData.reach = reach;
    if (basicCount !== undefined) mesh.userData.basicCount = basicCount;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    yield;
  }
  return group;
}

/** One builder per quarter of a chunk, so quarters out of view or out of reach are not drawn. */
function quarters(chunk) {
  const { x0, z0 } = chunkRect(chunk);
  const builders = Array.from({ length: 4 }, () => new GeoBuilder());
  const half = CHUNK_SIZE / 2;
  return { builders, at: ({ x, z }) => builders[(x < x0 + half ? 0 : 1) + (z < z0 + half ? 0 : 2)] };
}

/**
 * Meshes for one chunk, in three layers. `mid` and `near` load together, well before anything of them shows:
 * `far` is always there, `mid` adds rooftop and wall relief, `near` adds street level.
 * Generators: each yields between buildings and between meshes so the work can be spread over
 * frames, and returns the finished group. A part's `reach` names the distance past which world.js hides it.
 */
export const CHUNK_LAYERS = {
  *far(chunk, plan, materials) {
    const rect = chunkRect(chunk);
    const terrain = new GeoBuilder({ surface: true });
    const ground = new GeoBuilder({ surface: true });
    const paint = new GeoBuilder();
    const walls = new GeoBuilder({ facade: true });
    const details = new GeoBuilder();
    if (!contains(plan.network.cityRect, rect)) addTerrain(chunk, plan, terrain);
    yield;
    addGround(rect, plan, ground, details);
    yield;
    for (const m of chunk.markings) {
      if (m.hex === YELLOW && m.rise === undefined) addCentre(m, plan.network, paint);
      else addMarking(m, paint);
    }
    for (const building of chunk.buildings) {
      addBuildingShell(building, walls, details);
      yield;
    }
    for (const s of chunk.structures) if (!s.hidden) addStructure(s, walls, details, ground);
    return yield* groupOf([
      { builder: walls, material: materials.walls, cast: true },
      { builder: details, material: materials.plain, cast: true },
      { builder: ground, material: materials.ground },
      { builder: terrain, material: materials.terrain },
      { builder: paint, material: materials.markings, uv: true },
    ]);
  },
  *mid(chunk, plan, materials) {
    const relief = quarters(chunk);
    const fine = quarters(chunk);
    for (const building of chunk.buildings) {
      addBuildingRelief(building, relief.at(building), fine.at(building));
      yield;
    }
    for (const s of chunk.structures) if (s.skin === 'container') addContainerEnds(s, relief.at(s));
    // Append to an existing mesh. Low and phone stop at its original end.
    const counts = relief.builders.map((builder) => builder.position.length / 3);
    for (const building of chunk.buildings) {
      const builder = relief.at(building);
      if (!builder.isEmpty) addRoofDetails(building, builder);
      yield;
    }
    // Bars and rungs are thinner than a shadow texel, and than a pixel past `fine`.
    return yield* groupOf([
      ...relief.builders.map((builder, i) => ({ builder, basicCount: counts[i], material: materials.mid, cast: true, reach: 'mid' })),
      ...fine.builders.map((builder) => ({ builder, material: materials.fine, reach: 'fine' })),
    ]);
  },
  *near(chunk, plan, materials) {
    const near = quarters(chunk);
    const decals = new GeoBuilder({ alpha: true });
    for (const building of chunk.buildings) {
      addBuildingStreetLevel(building, near.at(building), decals);
      yield;
    }
    for (const s of chunk.structures) if (s.skin === 'container') addLettering(s, decals);
    addKerbShade(chunkRect(chunk), plan, decals);
    for (const d of chunk.decals) {
      // The road oil tile reads as a detached contact shadow.
      if (d.tile !== 'oil' || d.y !== 0.034) addDecal(d, decals);
    }
    return yield* groupOf([
      ...near.builders.map((builder) => ({ builder, material: materials.near, reach: 'near' })),
      { builder: decals, material: materials.lettering, uv: true, reach: 'mid' },
    ]);
  },
};

/** Smooth-shaded ground; its colour comes from the shader. */
function addTerrain(chunk, plan, builder) {
  const { height } = plan.terrain;
  const { vertices, indices } = terrainGrid(chunk, plan.terrain);
  const normals = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i];
    const z = vertices[i + 2];
    const nx = height(x - 2, z) - height(x + 2, z);
    const nz = height(x, z - 2) - height(x, z + 2);
    const length = Math.hypot(nx, 4, nz);
    normals.push([nx / length, 4 / length, nz / length]);
  }
  builder.surface = GROUND.terrain;
  const at = (i) => [vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    const end = at(c);
    builder.quad(at(a), at(b), end, end, 0xffffff);
    const n = builder.normal.length - 9;
    [a, b, c].forEach((index, k) => normals[index].forEach((v, axis) => (builder.normal.data[n + k * 3 + axis] = v)));
  }
}

function addGround(rect, plan, ground, details) {
  const { cityRect, outerRects, blocks } = plan.network;
  const lay = (area, y, hex, surface) => {
    const r = clip(area, rect);
    ground.surface = surface;
    if (r) ground.flat(r.x0, r.z0, r.x1, r.z1, y, hex);
  };
  for (const road of [cityRect, ...outerRects]) lay(road, 0, ASPHALT, GROUND.asphalt);
  const layShapes = (pieces, y, hex, surface) => {
    ground.surface = surface;
    for (const piece of pieces) {
      const points = overlaps(piece, rect) && clipToRect(piece.points, rect);
      if (points) ground.shape(points, y, hex);
    }
  };
  if (plan.network.curves) layShapes(plan.network.curves, 0, ASPHALT, GROUND.asphalt);
  for (const block of blocks) {
    if (!overlaps(block, rect)) continue;
    const y = PAVEMENT_HEIGHT;
    layShapes(block.paving, y, PAVEMENT, GROUND.pavement);
    layShapes(block.kerb, y, KERB, GROUND.kerb);
    for (const { points: [a, b] } of block.kerb) {
      const span = clipSpan(a, b, rect);
      if (!span) continue;
      const [p, q] = span.map((t) => [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]);
      ground.quad([q[0], 0, q[1]], [p[0], 0, p[1]], [p[0], y, p[1]], [q[0], y, q[1]], KERB);
    }
    if (block.green) layShapes(block.green.pieces, GRASS_HEIGHT, GRASS, GROUND.grass);
    if (block.tarmac) layShapes(block.tarmac.pieces, TARMAC_HEIGHT, ASPHALT, GROUND.asphalt);
  }
  for (const deck of plan.decks) {
    const r = clip(deck, rect);
    if (!r) continue;
    lay(deck, DECK_HEIGHT, PLANK, deck.boardwalk ? GROUND.deckAcrossZ : GROUND.deckAcrossX);
    details.box((r.x0 + r.x1) / 2, DECK_HEIGHT - DECK_THICKNESS, (r.z0 + r.z1) / 2, r.x1 - r.x0, DECK_THICKNESS - 0.005, r.z1 - r.z0, 0x4a4139, { bottom: true, top: null });
  }
}

// Use one of the centre stripes as the span for both directions. The
// lateral coordinate travels with the road, including on the ring bends.
function addCentre(mark, network, paint) {
  const { x, z, sx, sz, y, hex } = mark;
  const { segment, along, across } = nearestRoad(network, x, z);
  if (!segment) return addMarking(mark, paint);
  const edge = (s, offset, height = 0.006) => {
    const p = pointAlong(segment, s, offset);
    return [p.x, height, p.z];
  };
  // Neighbouring strips used to project their own midpoint tangents.
  // Snap the recovered stations to a millimetre and share both end edges.
  const station = (s) => Math.round(s * 1000) / 1000;
  const a = station(along - sx / 2), b = station(along + sx / 2);
  const offset = station(across);
  const lo = offset - sz / 2, hi = offset + sz / 2;
  paint.quad(edge(a, hi, y), edge(b, hi, y), edge(b, lo, y), edge(a, lo, y), hex);
  if (offset < -0.1) return;
  for (let lane = -segment.lanes; lane < segment.lanes; lane++) {
    const centre = (lane + 0.5) * 3.5;
    const left = centre - 1.2, right = centre + 1.2;
    paint.quad(edge(a, right), edge(b, right), edge(b, left), edge(a, left), 0x101215, [1, 1.2, 1, -1.2]);
  }
}

/** A strip of paint, its length turned like a decal. rise: how much higher its far end lies, on a bridge. */
function addMarking({ x, z, sx, sz, yaw, y, hex, rise = 0 }, paint) {
  const [cos, sin] = [Math.cos(yaw) / 2, Math.sin(yaw) / 2];
  const at = (u, v) => [x + cos * u * sx - sin * v * sz, y + (rise * u) / 2, z - sin * u * sx - cos * v * sz];
  paint.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), hex);
}

/** A square bar from one point to another. */
function addBeam({ x, y, z, to, sx: thick, hex }, details) {
  const d = [to[0] - x, to[1] - y, to[2] - z];
  const length = Math.hypot(...d);
  for (let i = 0; i < 3; i++) d[i] /= length;
  const flat = Math.hypot(d[0], d[2]);
  const side = flat > 0.05 ? [d[2] / flat, 0, -d[0] / flat] : [1, 0, 0];
  const up = [side[1] * d[2] - side[2] * d[1], side[2] * d[0] - side[0] * d[2], side[0] * d[1] - side[1] * d[0]];
  const corner = (p, u, v) => p.map((c, i) => c + ((side[i] * u + up[i] * v) * thick) / 2);
  const ring = (p) => [corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1)];
  details.hexa([...ring([x, y, z]), ...ring(to)], hex, { bottom: thick > 0.1, top: thick > 0.1 ? hex : null });
}

function addStructure(s, walls, details, ground) {
  if (s.shape === 'hexa') {
    details.hexa(s.corners, s.hex, { top: s.road ? null : s.hex, bottom: s.bottom });
    if (!s.road) return;
    const [a, b, c, d] = s.corners.slice(4);
    ground.surface = GROUND.asphalt;
    ground.quad(d, c, b, a, ASPHALT);
    return;
  }
  if (s.shape === 'beam') {
    addBeam(s, details);
    return;
  }
  if (s.shape !== 'box') {
    details.prism(s.x, s.y, s.z, s.sx, s.sz, s.sy, s.sides, s.hex, { top: s.top, spin: s.spin });
    return;
  }
  const { topX, topZ, shiftX, top, bottom } = s;
  if (!s.skin) {
    details.box(s.x, s.y, s.z, s.sx, s.sy, s.sz, s.hex, { topX, topZ, shiftX, top, bottom });
    return;
  }
  const seed = createRng('skin', s.x.toFixed(1), s.y.toFixed(1), s.z.toFixed(1)).next();
  walls.box(s.x, s.y, s.z, s.sx, s.sy, s.sz, s.hex, {
    topX, topZ, top: null,
    wallUv(width, y0, y1) {
      walls.facade = [FACADE.corrugated, seed, width, y1 - y0];
      return [0, 0, width, y1 - y0];
    },
  });
  if (!topZ) details.flat(s.x - s.sx / 2, s.z - s.sz / 2, s.x + s.sx / 2, s.z + s.sz / 2, s.y + s.sy, s.hex);
}

/** Corner posts, door bars and hinges. */
function addContainerEnds(s, builder) {
  for (const kx of [-1, 1]) {
    const x = s.x + kx * (s.sx / 2 + 0.03);
    for (const dz of [-0.9, -0.35, 0.35, 0.9]) builder.box(x, s.y + 0.1, s.z + dz, 0.05, s.sy - 0.2, 0.05, 0x8d8f8c);
    builder.box(x, s.y + 1, s.z - 0.62, 0.05, 0.05, 0.6, 0x8d8f8c);
    builder.box(x, s.y + 1, s.z + 0.62, 0.05, 0.05, 0.6, 0x8d8f8c);
    builder.box(x, s.y + 0.06, s.z, 0.03, s.sy - 0.12, 0.03, 0x1f2122);
    for (const kz of [-1, 1]) {
      builder.box(s.x + kx * (s.sx / 2 - 0.05), s.y, s.z + kz * (s.sz / 2 - 0.05), 0.16, s.sy, 0.16, s.hex);
    }
  }
}

function addLettering(s, decals) {
  const rng = createRng('lettering', s.x.toFixed(1), s.y.toFixed(1), s.z.toFixed(1));
  if (rng.chance(0.3)) return;
  const tile = `carrier${rng.int(0, 1)}`;
  for (const yaw of [0, Math.PI]) {
    addDecal({ tile, x: s.x + rng.range(-0.6, 0.6), y: s.y + 1.6, z: s.z + Math.cos(yaw) * (s.sz / 2 + 0.02), sx: 4, sz: 0.55, yaw, upright: true }, decals);
  }
}

/** Dirt and shade gathered in the gutter. */
function addKerbShade(rect, { network }, decals) {
  const WIDTH = 0.7;
  const y = 0.026;
  decals.alpha = 0.6;
  for (const { points, sides, ...box } of network.blocks) {
    if (box.x0 > rect.x1 + WIDTH || box.x1 < rect.x0 - WIDTH || box.z0 > rect.z1 + WIDTH || box.z1 < rect.z0 - WIDTH) continue;
    const street = sides.map(({ type }) => type === 'road' || type === 'corner');
    const outer = insetPolygon(points, street.map((on) => (on ? -WIDTH : 0)));
    points.forEach((a, i) => {
      const j = (i + 1) % points.length;
      const b = points[j];
      const span = street[i] && clipSpan(a, b, rect);
      if (!span) return;
      const between = (p, q, t) => [p.x + (q.x - p.x) * t, y, p.z + (q.z - p.z) * t];
      const [from, to] = span;
      decals.quad(between(a, b, from), between(a, b, to), between(outer[i], outer[j], to), between(outer[i], outer[j], from), 0xffffff, DECALS.edge);
    });
  }
  decals.alpha = 1;
}

/** Flat decals lie on the ground, top of the picture toward -z at yaw 0. Upright ones face +z. */
function addDecal({ tile, x, y, z, sx, sz, yaw, upright = false, both = false, alpha = 1 }, decals) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const uv = DECALS[tile];
  decals.alpha = alpha;
  const at = (u, v) => (upright
    ? [x + (cos * u * sx) / 2, y + (v * sz) / 2, z - (sin * u * sx) / 2]
    : [x + (cos * u * sx) / 2 - (sin * v * sz) / 2, y, z - (sin * u * sx) / 2 - (cos * v * sz) / 2]);
  decals.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), 0xffffff, uv);
  if (both) decals.quad(at(1, -1), at(-1, -1), at(-1, 1), at(1, 1), 0xffffff, uv);
  decals.alpha = 1;
}

/** A solid with the same convex outline from bottom to top. */
function upright(RAPIER, points, bottom, top) {
  const corners = new Float32Array(points.length * 6);
  points.forEach(({ x, z }, i) => corners.set([x, bottom, z, x, top, z], i * 6));
  return RAPIER.ColliderDesc.convexHull(corners);
}

/**
 * Fixed colliders for one chunk.
 * @param {{ prop: object, colliders: any[] }[]} [builtProps] filled with the colliders of each prop
 * @returns {any[]}
 */
export function buildChunkColliders(chunk, plan, physics, builtProps = []) {
  const { RAPIER, world } = physics;
  const rect = chunkRect(chunk);
  const { cityRect, outerRects, blocks } = plan.network;
  const colliders = [];
  const add = (desc, group = COLLISION.world) => colliders.push(world.createCollider(desc.setCollisionGroups(group).setFriction(0.8)));
  const slab = (r, top, thickness = GROUND_THICKNESS) => add(
    RAPIER.ColliderDesc.cuboid((r.x1 - r.x0) / 2, thickness / 2, (r.z1 - r.z0) / 2)
      .setTranslation((r.x0 + r.x1) / 2, top - thickness / 2, (r.z0 + r.z1) / 2),
  );

  for (const road of [cityRect, ...outerRects]) {
    const r = clip(road, rect);
    if (r) slab(r, 0);
  }
  for (const piece of plan.network.curves ?? []) {
    const points = overlaps(piece, rect) && clipToRect(piece.points, rect);
    if (points) add(upright(RAPIER, points, -GROUND_THICKNESS, 0));
  }
  for (const block of blocks) {
    if (!overlaps(block, rect)) continue;
    for (const piece of block.solid) {
      const points = overlaps(piece, rect) && clipToRect(piece.points, rect);
      if (points) add(upright(RAPIER, points, PAVEMENT_HEIGHT - GROUND_THICKNESS, PAVEMENT_HEIGHT));
    }
  }
  if (!contains(cityRect, rect)) {
    const { vertices, indices } = terrainGrid(chunk, plan.terrain);
    add(RAPIER.ColliderDesc.trimesh(vertices, indices));
  }
  for (const deck of plan.decks) {
    const r = clip(deck, rect);
    if (r) slab(r, DECK_HEIGHT, DECK_THICKNESS);
  }
  for (const b of chunk.buildings) {
    for (const t of b.tiers) {
      if (t.quad) add(upright(RAPIER, t.quad, t.y, t.y + t.h));
      else add(RAPIER.ColliderDesc.cuboid(t.sx / 2, t.h / 2, t.sz / 2).setTranslation(b.x + t.ox, t.y + t.h / 2, b.z + t.oz));
    }
  }
  for (const s of chunk.structures) {
    if (!s.solid) continue;
    if (s.shape === 'hexa') {
      add(RAPIER.ColliderDesc.convexHull(new Float32Array(s.corners.flat())));
      continue;
    }
    const shape = s.shape === 'box'
      ? RAPIER.ColliderDesc.cuboid(s.sx / 2, s.sy / 2, s.sz / 2)
      : RAPIER.ColliderDesc.cylinder(s.sy / 2, s.sx);
    add(shape.setTranslation(s.x, s.y + s.sy / 2, s.z));
  }
  for (const p of chunk.props) {
    const { kind, pole, low } = PROP_BEHAVIOUR[p.type];
    const loose = low ? COLLISION.looseLow : COLLISION.loose;
    const first = colliders.length;
    for (const desc of standingShapes(RAPIER, p)) add(desc, pole ? COLLISION.pole : kind === 'loose' ? loose : COLLISION.world);
    if (colliders.length > first) builtProps.push({ prop: p, colliders: colliders.slice(first) });
  }
  return colliders;
}
