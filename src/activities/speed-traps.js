import * as THREE from 'three';
import { TRAPS } from '../config.js';
import { PLACE_NAMES } from '../names.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { besideRoad } from './more-runs.js';
import { NOT_KEPT } from './race.js';

function box() {
  const g = new GeoBuilder();
  g.box(0, 0, 0, 0.09, 2.5, 0.09, 0x70767a);
  g.box(0, 2.3, 0, 0.42, 0.5, 0.42, 0xc9b23c, { bottom: true });
  g.box(0, 2.42, 0, 0.46, 0.2, 0.3, 0x1c2024, { bottom: true });
  return g.build();
}

/** Yellow boxes beside four streets that remember the fastest the player has passed them, in either direction and any car. */
export function createSpeedTraps(ctx, spots) {
  const { scene, plan, player, focus, events, runs, world } = ctx;
  const kinds = Object.keys(spots);
  const mesh = new THREE.InstancedMesh(box(), world.materials.plain, Math.max(1, kinds.length));
  mesh.castShadow = true;
  const posts = kinds.map((kind) => besideRoad(plan.network, spots[kind], TRAPS.kerb));
  const matrix = new THREE.Matrix4();
  posts.forEach(({ x, z, yaw }, i) => {
    posts[i].y = plan.terrain.height(x, z);
    mesh.setMatrixAt(i, matrix.makeRotationY(yaw).setPosition(x, posts[i].y, z));
  });
  mesh.count = kinds.length;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const before = kinds.map(() => null); // which side of the line the car was on, in metres along the street
  let flashing = -1;
  let flash = 0;
  const traps = {
    spots,
    kinds,
    /** @type {{ kind: string, value: number } | null} the last pass that was a new best, or beat a challenge */
    result: null,
    fixedUpdate(dt) {
      flash = Math.max(0, flash - dt);
      const driving = player.state.vehicleId !== null;
      const { x, z } = focus.position;
      for (let i = 0; i < kinds.length; i++) {
        const spot = spots[kinds[i]];
        const [dx, dz] = [x - spot.x, z - spot.z];
        const along = dx * spot.dirX + dz * spot.dirZ;
        const across = dz * spot.dirX - dx * spot.dirZ;
        const was = before[i];
        before[i] = driving && Math.abs(along) < 20 && Math.abs(across) < spot.half + TRAPS.across ? along : null;
        // A jump over the line is the game putting the car somewhere.
        if (was === null || before[i] === null || Math.sign(was) === Math.sign(along) || Math.abs(along - was) > 3) continue;
        const { x: vx, z: vz } = focus.velocity;
        pass(i, Math.round(Math.hypot(vx, vz) * 3.6));
      }
    },
    /** Each frame, for the flash and to leave them out far away. */
    update() {
      mesh.visible = posts.some((p) => Math.hypot(p.x - ctx.camera.position.x, p.z - ctx.camera.position.z) < TRAPS.seen);
      if (flash > 0) world.lights.addCarGlow(posts[flashing].x, posts[flashing].y + 2.5, posts[flashing].z, 3, 3, 2.8, 2.2);
    },
  };
  function pass(i, value) {
    if (value < TRAPS.least) return;
    const kind = kinds[i];
    const busy = ctx.race.active || runs.active; // their own words come first
    if ((ctx.driving?.standardFor ?? Infinity) < TRAPS.standard) {
      // A contest as well: only standard driving compares.
      [flashing, flash] = [i, TRAPS.flash];
      if (!busy) ctx.hud.toast(`${PLACE_NAMES[kind]}: ${value} km/h, not counted. Standard driving has to be on for ${TRAPS.standard} seconds`, 5);
      return;
    }
    const best = runs.records.best(kind);
    const record = runs.records.submit(kind, value);
    [flashing, flash] = [i, TRAPS.flash];
    const aim = runs.challenge?.kind === kind ? runs.challenge.value : null;
    const won = aim !== null && value > aim;
    if (record || won) traps.result = { kind, value };
    const said = won ? `challenge won, ${aim} to beat` : record ? (best === null ? 'the first time here' : `new best, it was ${best}`) : `best ${best}`;
    const lost = record && !runs.records.stored;
    if (!busy || record) ctx.hud.toast(`${PLACE_NAMES[kind]}: ${value} km/h, ${said}${lost ? `. ${NOT_KEPT}` : ''}`, lost ? 6 : undefined);
    events.emit('trap_passed', { kind, speed: value, record, position: { x: posts[i].x, y: posts[i].y, z: posts[i].z } });
  }
  return traps;
}
