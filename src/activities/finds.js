import * as THREE from 'three';
import { FINDS, PHOTO_TASKS } from '../config.js';
import { COLLISION } from '../core/physics.js';
import * as exact from '../core/exact-math.js';
import { hashSeed, createRng } from '../core/rng.js';
import { FIND_NAME, PHOTO_NAMES } from '../names.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { LAYOUT_VERSION } from '../roads/road-network.js';
import { cornersOf } from '../world/footprint.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { distanceToEdge, insidePolygon } from '../world/polygon.js';

/**
 * A boat is known by its place, see `boatId`: one that moves is a new one, and all others stay found. So this rises only when
 * the ids are made in another way, not when single boats move.
 */
export const FINDS_VERSION = 3;
/** Boats count for their places. New shops or fences elsewhere in the city take nothing away. */
export const BOAT_RULES = `${LAYOUT_VERSION}.${FINDS_VERSION}`;
/** Photo tasks count for the city, whatever is built in it. */
export const PHOTO_RULES = `${LAYOUT_VERSION}.0`;
const rulesOf = (id) => (id.startsWith('photo-') ? PHOTO_RULES : BOAT_RULES);
export const NOT_KEPT_FIND = 'This browser could not store it: what you find now is gone when the page closes';
const FOUND = /^(?:boat-[0-9a-f]{8}|photo-[a-z]{1,20})$/;
/** The name of a tin boat, made from where it lies, to 5 cm. */
export const boatId = (seed, x, z) => `boat-${hashSeed(seed, 'boat', Math.round(x * 20), Math.round(z * 20)).toString(16).padStart(8, '0')}`;
/** Is this something that can be found? The save and its file keep nothing else. */
export const isFind = (id) => typeof id === 'string' && FOUND.test(id);

/** The things that were found, by rules and city, in the save. */
export function createFound(save, seed) {
  const all = () => {
    const stored = save.get('found', null);
    return stored && typeof stored === 'object' ? stored : {};
  };
  let warned = false;
  return {
    has: (id) => all()[rulesOf(id)]?.[seed]?.[id] === 1,
    /** @returns {boolean} true the first time */
    add(id) {
      save.sync?.();
      if (this.has(id)) return false;
      const found = all();
      const rules = rulesOf(id);
      this.stored = save.set('found', { ...found, [rules]: { ...found[rules], [seed]: { ...found[rules]?.[seed], [id]: 1 } } }) !== false;
      return true;
    },
    stored: true,
    /** What to add to the message about a find, once in a visit. @returns {string} */
    warning() {
      if (this.stored || warned) return '';
      warned = true;
      return NOT_KEPT_FIND;
    },
  };
}

/**
 * Where the tin boats are hidden: behind things that stand off the street, some in every part of the city, and never where
 * somebody on foot cannot get to them. Every thing to hide behind has a rank of its own, from where it stands, so that a
 * bench more at one end of the city leaves the boats at the other end alone.
 * @param {ReturnType<typeof import('../world/city-plan.js').createCityPlan>} plan
 * @returns {{ id: string, x: number, y: number, z: number, yaw: number }[]}
 */
export function planFinds({ seed, network, terrain, chunks, decks }) {
  const { cityRect } = network;
  const all = [...chunks.values()];
  const walls = all.flatMap((c) => c.buildings.map((b) => cornersOf(b, b.tiers[0])));
  const props = all.flatMap((c) => c.props);
  const boxes = all.flatMap((c) => c.structures).filter((s) => s.shape !== 'beam');
  const isFree = (x, z, own) => {
    if (nearestRoad(network, x, z).beyond < FINDS.offRoad) return false;
    if (walls.some((quad) => insidePolygon(quad, x, z) || distanceToEdge(quad, x, z) < FINDS.clear)) return false;
    if (props.some((p) => p !== own && Math.abs(p.x - x) < 1 && Math.abs(p.z - z) < 1)) return false;
    return !boxes.some((s) => exact.hypot(s.x - x, s.z - z) < Math.max(s.sx, s.shape === 'cylinder' ? s.sx * 2 : s.sz) / 2 + FINDS.clear);
  };
  const part = ({ x, z }) => (x > cityRect.x1 ? 'waste' : x < cityRect.x0 ? 'water' : z < (cityRect.z0 + cityRect.z1) / 2 ? 'north' : 'south');
  const hiders = { waste: [], water: [], north: [], south: [] };
  for (const prop of props) if (FINDS.behind.includes(prop.type) && Math.abs(prop.x) < FINDS.reach && Math.abs(prop.z) < FINDS.reach) hiders[part(prop)].push(prop);
  const finds = [];
  for (const [name, count] of Object.entries(FINDS.parts)) {
    const list = hiders[name].map((prop) => ({ prop, rank: hashSeed(seed, 'finds', prop.type, Math.round(prop.x * 20), Math.round(prop.z * 20)) }));
    list.sort((a, b) => a.rank - b.rank || a.prop.x - b.prop.x || a.prop.z - b.prop.z);
    let here = 0;
    for (const { prop, rank } of list) {
      if (here === count) break;
      const road = nearestRoad(network, prop.x, prop.z);
      const far = exact.hypot(prop.x - road.x, prop.z - road.z) || 1;
      // On the side that cannot be seen from the street.
      const [x, z] = [prop.x + ((prop.x - road.x) / far) * FINDS.beside, prop.z + ((prop.z - road.z) / far) * FINDS.beside];
      const deck = decks.some((d) => x > d.x0 + 1 && x < d.x1 - 1 && z > d.z0 + 1 && z < d.z1 - 1);
      const ground = terrain.height(x, z);
      if (!deck && (terrain.waterDepth(x, ground, z) > 0 || Math.abs(ground - prop.y) > 0.5)) continue;
      if (finds.some((f) => exact.hypot(f.x - x, f.z - z) < FINDS.apart) || !isFree(x, z, prop)) continue;
      finds.push({ id: boatId(seed, x, z), x, y: deck ? prop.y : ground, z, yaw: createRng(rank).range(0, 6.28) });
      here += 1;
    }
  }
  return finds;
}

function tinBoat() {
  const g = new GeoBuilder();
  g.box(0, 0.03, 0, 0.13, 0.09, 0.34, 0xb8432f, { topX: 0.17, topZ: 0.42, bottom: true });
  g.box(0, 0.12, 0.01, 0.15, 0.02, 0.38, 0xe6dfcb);
  g.box(0, 0.14, 0.05, 0.09, 0.08, 0.13, 0xe6dfcb);
  g.prism(0, 0.22, 0.06, 0.024, 0.024, 0.08, 6, 0x2f6f8f);
  g.box(0, 0.14, -0.12, 0.012, 0.13, 0.012, 0xc9b23c);
  return g.build();
}

/** Small tin boats to find on foot, and things to photograph. */
export function createFinds(ctx, spots) {
  const { scene, plan, player, events, camera, physics } = ctx;
  const found = createFound(ctx.save, plan.seed);
  const mesh = new THREE.InstancedMesh(tinBoat(), ctx.world.materials.plain, Math.max(1, spots.length));
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const matrix = new THREE.Matrix4();
  const target = new THREE.Vector3();
  const seen = new THREE.Vector3();
  let turn = 0;
  const finds = {
    spots,
    found,
    get count() {
      return spots.reduce((n, { id }) => n + Number(found.has(id)), 0);
    },
    photos: Object.keys(PHOTO_TASKS),
    fixedUpdate() {
      if (player.state.vehicleId !== null) return;
      const { x, y, z } = player.transform.current.position;
      for (const spot of spots) {
        if (Math.abs(spot.x - x) > (spot.take ?? FINDS.take) || Math.abs(spot.z - z) > (spot.take ?? FINDS.take) || Math.abs(spot.y - y) > 2.5 || found.has(spot.id)) continue;
        if (!found.add(spot.id)) continue;
        const { count } = finds;
        const lost = found.warning();
        ctx.hud.toast(`${FIND_NAME.one} ${count} of ${spots.length}${count === spots.length ? ': that was the last one' : ''}${lost && `. ${lost}`}`, lost ? 6 : 4);
        events.emit('thing_found', { id: spot.id, count, of: spots.length, position: { x: spot.x, y: spot.y, z: spot.z } });
      }
    },
    update(dt) {
      turn += dt * 0.7;
      let n = 0;
      for (const spot of spots) {
        if (exact.hypot(spot.x - camera.position.x, spot.z - camera.position.z) > FINDS.seen || found.has(spot.id)) continue;
        mesh.setMatrixAt(n++, matrix.makeRotationY(spot.yaw + turn).setPosition(spot.x, spot.y + 0.02, spot.z));
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    /** A picture was taken: is one of the tasks on it? @returns {string | null} the name of the new one */
    photographed() {
      if (ctx.garage?.inside) return null;
      for (const [id, task] of Object.entries(PHOTO_TASKS)) {
        if (found.has(`photo-${id}`) || !shows(id, task)) continue;
        found.add(`photo-${id}`);
        events.emit('thing_found', { id: `photo-${id}`, count: finds.photos.filter((p) => found.has(`photo-${p}`)).length, of: finds.photos.length, position: { x: target.x, y: target.y, z: target.z } });
        return PHOTO_NAMES[id];
      }
      return null;
    },
  };

  function shows(id, { type, height, near, far, slack }) {
    if (id === 'gull') {
      const bird = ctx.shoreGulls.birds.find((b) => inPicture(target.set(b.x, b.y + 0.2, b.z), near, far));
      return Boolean(bird);
    }
    const place = ctx.locations.find((l) => l.type === type);
    if (!place || !inPicture(target.set(place.x, height, place.z), near, far)) return false;
    // Nothing solid in between; its own walls may be in front of its middle.
    seen.copy(target).sub(camera.position);
    const away = seen.length();
    const hit = physics.world.castRay(new physics.RAPIER.Ray(camera.position, seen.divideScalar(away)), away, true, undefined, COLLISION.castCamera, player.collider);
    return !hit || away - hit.timeOfImpact < slack;
  }
  function inPicture(point, near, far) {
    const away = point.distanceTo(camera.position);
    if (away < near || away > far) return false;
    seen.copy(point).project(camera);
    return seen.z < 1 && Math.abs(seen.x) < 0.75 && Math.abs(seen.y) < 0.8;
  }
  return finds;
}
