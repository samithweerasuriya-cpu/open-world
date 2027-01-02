import { BOUNDS, CITY_EDGE } from './regions.js';
import { CHUNK_SIZE, DAY, GARAGE, QUALITY, STREAMING } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createAtmosphere } from './atmosphere.js';
import { buildChunkColliders, buildLayer, CHUNK_LAYERS } from './chunk-builder.js';
import { createCityLights } from './city-lights.js';
import { chunkKey, chunkOf } from './city-plan.js';
import { createPropBodies } from './prop-bodies.js';
import { createClockTower } from './clock-tower.js';
import { createSky, skyAt, underWeather } from './daylight.js';
import { createCover } from './cover.js';
import { createDrift } from './drift.js';
import { createLampCones } from './lamp-cones.js';
import { createNeon, planNeon } from './neon.js';
import { createParticles } from './particles.js';
import { createProps } from './props.js';
import { createRain } from './rain.js';
import { shared } from './shader-kit.js';
import { createSteam } from './steam.js';
import { createPhotoSurfaces } from './photo-surfaces.js';
import { createMaterials } from './surfaces.js';

const CAR_ROOF = 2.2; // metres around the driver's eye without rain

/**
 * Streams chunks around the player. Visuals and colliders load separately: visuals by view
 * distance and in layers of detail, colliders close by and along the direction of travel.
 */
export function createWorldSystem(ctx) {
  const { scene, physics, events, plan, profiler } = ctx;
  const materials = createMaterials(plan, ctx.renderer.getContext().getContextAttributes().antialias, Boolean(QUALITY[ctx.qualityName]?.photos?.physical));
  const photos = createPhotoSurfaces(ctx.renderer);
  const props = createProps(scene, materials);
  const steam = createSteam(scene, plan.vents);
  const visuals = new Map(); // chunk key -> { far, mid, near } groups
  const solids = new Map();
  const layerReach = { far: 380, mid: 160, near: 160 };
  const partReach = { mid: 120, near: 45, fine: 40 };
  const atmosphere = createAtmosphere(scene, plan);
  const neon = createNeon(scene, planNeon(plan));
  const lights = createCityLights(scene, plan, props, neon.signs);
  const cones = createLampCones(scene, lights.lamps, props);
  const cover = createCover();
  const rain = createRain(scene, cover);
  const particles = createParticles(scene);
  const drift = createDrift(ctx, particles);
  let covered = false; // on this level rain stops at roofs
  let shownLayers = 0; // counts layers that came or went
  const clockTower = plan.clockTower && createClockTower(scene, plan.clockTower);
  const sky = createSky();
  let indoors = null; // height of the room the camera is in
  const skyNow = () => (indoors !== null ? Object.assign(skyAt(sky, DAY.standard), GARAGE.sky) : ctx.weather ? underWeather(skyAt(sky, ctx.clock.minutes), ctx.weather.now) : skyAt(sky, ctx.clock.minutes));
  const roofs = [];
  let sinceSky = Infinity;
  createEdgeWalls(physics);
  const isSolidAt = (x, z) => solids.has(chunkKey(chunkOf(x), chunkOf(z)));
  const propBodies = createPropBodies(ctx, props, isSolidAt);

  const each = (x, z, radius, visit) => {
    for (let cx = chunkOf(x - radius); cx <= chunkOf(x + radius); cx++) {
      for (let cz = chunkOf(z - radius); cz <= chunkOf(z + radius); cz++) {
        const key = chunkKey(cx, cz);
        const chunk = plan.chunks.get(key);
        if (chunk) visit(chunk, key);
      }
    }
  };
  const distanceTo = (chunk, x, z) => {
    const x0 = chunk.cx * CHUNK_SIZE;
    const z0 = chunk.cz * CHUNK_SIZE;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - CHUNK_SIZE), Math.max(z0 - z, 0, z - z0 - CHUNK_SIZE));
  };

  const loadSolid = (chunk, key) => {
    if (solids.has(key)) return;
    const start = performance.now();
    const builtProps = [];
    solids.set(key, buildChunkColliders(chunk, plan, physics, builtProps));
    propBodies.addChunk(key, chunk, builtProps);
    profiler.mark('solids', start);
    events.emit('chunk_loaded', { cx: chunk.cx, cz: chunk.cz });
  };
  const showLayer = (chunk, key, name, group) => {
    scene.add(group);
    if (!visuals.has(key)) visuals.set(key, {});
    visuals.get(key)[name] = group;
    if (name === 'far') props.addChunk(key, chunk);
  };
  const findRoofs = () => {
    roofs.length = 0;
    for (const layers of visuals.values()) for (const name in layers) roofs.push(layers[name]);
  };
  let job = null; // the layer being built, a slice per frame
  const arriving = []; // { group, mesh } still to be added to a layer on show
  /** Show a layer one mesh per frame, since each uploads its geometry when first drawn. */
  const showGradually = (chunk, key, name, group) => {
    for (const mesh of group.children) arriving.push({ group, mesh });
    group.clear();
    showLayer(chunk, key, name, group);
  };
  const addArriving = () => {
    const next = arriving.shift();
    if (!next) return;
    next.group.add(next.mesh);
    shownLayers += 1;
  };
  const wanted = [];
  const ahead = { x: 0, z: 0 }; // where the way leads
  /** Metres to a chunk from here or from where the player will soon be, whichever is less. */
  const distanceSoon = (chunk, x, z) => Math.min(distanceTo(chunk, x, z), distanceTo(chunk, ahead.x, ahead.z));
  const lookAhead = (x, z) => {
    const { velocity } = ctx.focus;
    ahead.x = x + velocity.x * STREAMING.visualLookahead;
    ahead.z = z + velocity.z * STREAMING.visualLookahead;
  };
  /** Missing layers, nearest first; a chunk's far layer always comes before its details. */
  const collectWanted = (x, z) => {
    wanted.length = 0;
    lookAhead(x, z);
    each((x + ahead.x) / 2, (z + ahead.z) / 2, layerReach.far + Math.hypot(ahead.x - x, ahead.z - z) / 2, (chunk, key) => {
      const distance = distanceSoon(chunk, x, z);
      const layers = visuals.get(key);
      for (const name in layerReach) {
        if (distance < layerReach[name] && !layers?.[name]) wanted.push({ chunk, key, name, order: distance + (name === 'far' ? 0 : 60) });
      }
    });
    return wanted.sort((a, b) => a.order - b.order);
  };

  /** A chunk is large; hide its quarters that are still further away than their detail matters. */
  const hideOutOfReach = (camera) => {
    for (const layers of visuals.values()) {
      for (const name in layers) {
        for (const mesh of layers[name].children) {
          if (mesh.userData.basicCount !== undefined) {
            mesh.geometry.drawRange.count = ctx.quality.shaderDetail ? Infinity : mesh.userData.basicCount;
          }
          const limit = partReach[mesh.userData.reach];
          if (!limit) continue;
          const { center, radius } = mesh.geometry.boundingSphere;
          mesh.visible = center.distanceTo(camera) - radius < limit;
        }
      }
    }
  };

  const system = {
    stats: { emergencyLoads: 0, slowestBuildMs: 0 },
    atmosphere,
    lights,
    particles,
    photos,
    neon,
    cones,
    cover,
    /** Give the sky the time of the clock now, for a jump in time. */
    showTime() {
      atmosphere.set(skyNow());
      sinceSky = 0;
    },
    /** The camera is in a room without weather or hours, or out again. @param {number | null} floor its height */
    setIndoors(floor) {
      indoors = floor;
      atmosphere.ground = floor ?? 0;
      system.showTime();
    },
    materials,
    propBodies,
    isSolidAt,
    get solidCount() {
      return solids.size;
    },
    get visualCount() {
      return visuals.size;
    },

    /** Build everything needed around a point right now (start-up and teleports). */
    preload(x, z) {
      const steps = system.preloadSteps(x, z);
      while (!steps.next().done);
    },
    /** The same in pieces. Yields the share done, 0 to 1. Nothing else may run the world meanwhile. */
    *preloadSteps(x, z) {
      each(x, z, STREAMING.colliderRadius, loadSolid);
      const missing = [...collectWanted(x, z)];
      for (let i = 0; i < missing.length; i++) {
        yield i / missing.length;
        const { chunk, key, name } = missing[i];
        showLayer(chunk, key, name, buildLayer(name, chunk, plan, materials));
      }
      job = null;
      while (arriving.length) addArriving();
      props.update(ctx.camera);
    },

    fixedUpdate() {
      const { position: p, velocity: v } = ctx.focus;
      // Anything the player could touch within the next second must exist now.
      for (let t = 0; t <= 1; t += 0.5) {
        const s = t * STREAMING.mustHaveSeconds;
        each(p.x + v.x * s, p.z + v.z * s, 25, (chunk, key) => {
          if (solids.has(key)) return;
          system.stats.emergencyLoads += 1;
          loadSolid(chunk, key);
        });
      }
      // Everything else further along the path is queued, nearest first, one per step.
      let next = null;
      for (let s = 0; s <= STREAMING.lookaheadSeconds && !next; s += 0.5) {
        each(p.x + v.x * s, p.z + v.z * s, STREAMING.colliderRadius, (chunk, key) => {
          if (solids.has(key)) return;
          const distance = distanceTo(chunk, p.x, p.z);
          if (!next || distance < next.distance) next = { chunk, key, distance };
        });
      }
      if (next) loadSolid(next.chunk, next.key);

      const keep = STREAMING.colliderRadius + STREAMING.unloadMargin + Math.hypot(v.x, v.z) * STREAMING.lookaheadSeconds;
      for (const [key, colliders] of solids) {
        const chunk = plan.chunks.get(key);
        if (distanceTo(chunk, p.x, p.z) <= keep) continue;
        events.emit('chunk_unloaded', { cx: chunk.cx, cz: chunk.cz });
        propBodies.removeChunk(key);
        for (const collider of colliders) physics.world.removeCollider(collider, false);
        solids.delete(key);
      }
    },

    update(dt) {
      const { x, z } = ctx.camera.position;
      steam.update(dt, ctx.camera.position, ctx.renderer.domElement.height);
      // Without a clock, as in some tests, the sky stays as it is set.
      if (ctx.clock && !ctx.clock.still && (sinceSky += dt) > DAY.refresh) {
        sinceSky = 0;
        atmosphere.follow(skyNow());
      }
      if (ctx.weather) {
        const { weather } = ctx;
        const outside = indoors === null ? 1 : 0;
        shared.uWet.value = weather.wet * outside;
        shared.uRain.value = weather.now.rain * outside;
        atmosphere.setFlash(weather.flash * outside);
        const driving = ctx.cameraRig?.view === 'first' && ctx.player.state.vehicleId !== null;
        const { height } = ctx.renderer.domElement;
        if (covered && weather.now.rain > 0.02) {
          const start = performance.now();
          findRoofs();
          cover.update(ctx.renderer, ctx.camera.position, roofs, shownLayers);
          profiler.mark('cover', start);
        }
        rain.update(dt, weather.now.rain, ctx.camera, driving ? CAR_ROOF : 0.4, height);
        cones.update(ctx.camera, Math.min(1, weather.now.haze + 0.35 * weather.now.rain));
        if (dt > 0) drift.update(dt);
      }
      clockTower?.update(ctx.clock?.minutes ?? DAY.standard, ctx.camera);
      lights.update(ctx.camera, ctx.renderer.domElement.height, ctx.quality.shaderDetail);
      particles.update(ctx.renderer.domElement.height);
      atmosphere.update(dt, ctx.focus.renderPosition, ctx.camera);
      const start = performance.now();
      addArriving();
      while (performance.now() - start < STREAMING.visualBuildMs) {
        if (!job) {
          const [next] = collectWanted(x, z);
          if (!next) break;
          job = { ...next, work: CHUNK_LAYERS[next.name](next.chunk, plan, materials) };
        }
        const began = performance.now();
        const { done, value } = job.work.next();
        if (done) {
          const shown = performance.now();
          showGradually(job.chunk, job.key, job.name, value);
          profiler.mark('show', shown);
          job = null;
        }
        system.stats.slowestBuildMs = Math.max(system.stats.slowestBuildMs, performance.now() - began);
      }
      profiler.mark('build', start);
      const unloading = performance.now();
      lookAhead(x, z);
      for (const [key, layers] of visuals) {
        const distance = distanceSoon(plan.chunks.get(key), x, z);
        for (const name in layers) {
          if (distance < layerReach[name] + (name === 'far' ? 60 : 25)) continue;
          scene.remove(layers[name]);
          for (let i = arriving.length - 1; i >= 0; i--) if (arriving[i].group === layers[name]) arriving.splice(i, 1);
          for (const mesh of layers[name].children) mesh.geometry.dispose();
          delete layers[name];
          if (name !== 'far') continue;
          visuals.delete(key);
          props.removeChunk(key);
        }
      }
      profiler.mark('unload', unloading);
      photos.update(dt);
      hideOutOfReach(ctx.camera.position);
      const sorting = performance.now();
      props.update(ctx.camera);
      profiler.mark('props', sorting);
    },

    /** Fade lamp posts and signals that stand between the camera and what it follows. */
    fadePoles: (dt, camera, target) => props.fadePoles(dt, camera, target),

    /** Draw what only bad weather needs once, while loading: its first time takes 50 ms. */
    warmUp() {
      if (!covered) return;
      findRoofs();
      cover.update(ctx.renderer, ctx.camera.position, roofs, -1);
      cover.clear();
    },

    setQuality(quality) {
      layerReach.far = quality.viewDistance;
      layerReach.mid = layerReach.near = quality.mid + STREAMING.detailMargin;
      for (const name in partReach) partReach[name] = materials.ranges[name].value = quality[name];
      materials.setDetail(quality.shaderDetail, quality.lastPass, quality.photos);
      photos.setQuality(quality.photos);
      props.setReach(quality.props, quality.viewDistance, quality.shadow?.trees, quality.life);
      atmosphere.setQuality(quality);
      rain.setShare(quality.life);
      particles.setShare(quality.life);
      covered = quality.cover;
      if (!covered) cover.clear();
      cones.setOn(quality.cones);
      neon.setReach(quality.viewDistance);
      clockTower?.setReach(quality.viewDistance);
    },
  };
  return system;
}

/** Invisible walls behind the ridge, and out at sea past the deep-water reset. */
function createEdgeWalls({ RAPIER, world }) {
  const { west, east, north, south } = BOUNDS;
  const xMid = (east + west) / 2, zMid = (north + south) / 2;
  const w = (east - west) / 2 + 4, h = (south - north) / 2 + 4;
  const walls = [[east + 2, zMid, 2, h], [west - 2, zMid, 2, h], [xMid, south + 2, w, 2], [xMid, north - 2, w, 2]];
  for (const end of [north, south]) {
    const start = Math.sign(end) * CITY_EDGE.z;
    walls.push([(west + CITY_EDGE.x) / 2, (start + end) / 2, (CITY_EDGE.x - west) / 2, Math.abs(end - start) / 2]);
  }
  for (const [x, z, hx, hz] of walls) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, 100, hz).setTranslation(x, 60, z).setCollisionGroups(COLLISION.wall).setFriction(0),
    );
  }
}
