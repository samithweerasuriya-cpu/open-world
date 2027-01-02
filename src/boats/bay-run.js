import * as THREE from 'three';
import { GHOST, LEFT_CAR, SEA_LEVEL } from '../config.js';
import { createPath, GHOST_RATE, LONGEST_GHOST, placeAt, readPath, samplesFor } from '../activities/ghost-path.js';
import { ghostColor } from '../activities/ghost.js';
import { RACE_RULES } from '../activities/race.js';
import { createRng } from '../core/rng.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { shared } from '../world/shader-kit.js';
import { buildBoat } from './boat-shape.js';
import { BAY_RUN as B } from './boat-spec.js';

/**
 * The course between the buoys: out from the first dock, a wide round through the bay with a slalom in it, and back to where it began.
 * @returns {{ start: { x: number, z: number }, stops: { x: number, z: number, name: string }[] }}
 */
export function planBayRun(seed, berth) {
  const rng = createRng(seed, 'bay-run');
  const start = { x: berth.x - B.out, z: berth.z - 22 };
  const stops = B.buoys.map(([x, z]) => ({ x: Math.round(x + rng.range(-B.stray, B.stray)), z: Math.round(z + rng.range(-B.stray, B.stray)) }));
  stops.push({ ...start });
  return { start, stops: stops.map((s, i) => ({ ...s, name: i === stops.length - 1 ? 'the start' : `buoy ${i + 1}` })) };
}

function buildBuoy() {
  const g = new GeoBuilder();
  g.prism(0, -0.5, 0, 0.55, 0.62, 0.75, 8, 0xa8402e, { top: 0x3a3c3d });
  g.prism(0, 0.25, 0, 0.3, 0.1, 1.5, 6, 0xc9c5b8);
  g.prism(0, 1.1, 0, 0.17, 0.14, 0.34, 6, 0xa8402e);
  g.prism(0, 1.75, 0, 0.13, 0.13, 0.2, 6, 0xd9a63c);
  return g;
}

/** The buoys on the water, and the player's own best run as a see-through boat. The clock, the best time and the link are those of every small activity. */
export function createBayRun(ctx, sea, surface, boat) {
  const plan = ctx.runs.plans.bay;
  const { runs, events } = ctx;
  const store = ctx.save.ghosts;
  const buoys = new THREE.InstancedMesh(buildBuoy().build(), ctx.world.materials.plain, plan.stops.length - 1);
  buoys.frustumCulled = false;
  buoys.castShadow = true;
  ctx.scene.add(buoys);
  const at = new THREE.Matrix4();
  const leans = new THREE.Quaternion();
  const turned = new THREE.Euler();
  const spot = new THREE.Vector3();
  const ONE = new THREE.Vector3(1, 1, 1);
  const ghost = new THREE.Mesh(buildBoat(0xffffff, 0xffffff).build(), new THREE.MeshBasicMaterial({ color: GHOST.color, transparent: true, depthWrite: false }));
  ghost.renderOrder = 4;
  ghost.visible = false;
  ctx.scene.add(ghost);
  const path = createPath();
  let recording = false;
  let best = null;
  let away = 0; // seconds out of the boat

  const record = () => (recording = path.add(boat.transform.current.position, boat.transform.current.rotation));
  const stops = [
    events.on('run_started', ({ kind }) => {
      recording = false;
      best = null;
      if (kind !== 'bay') return;
      path.clear();
      record();
      const kept = store.get(RACE_RULES, ctx.plan.seed, B.ghost);
      const data = kept && kept.time === runs.records.best('bay') ? readPath(kept.path, kept.time) : null;
      best = data && { path: data, time: kept.time };
    }),
    events.on('run_finished', ({ kind, value, record: isBest }) => {
      if (kind !== 'bay') return;
      best = null;
      const whole = recording && isBest && value <= LONGEST_GHOST;
      const samples = samplesFor(value);
      while (whole && path.count < samples && record());
      if (whole && path.count === samples) store.put({ rules: RACE_RULES, seed: ctx.plan.seed, car: B.ghost, time: value, path: path.toText() });
      recording = false;
    }),
  ];
  return {
    get ghost() {
      return best;
    },
    fixedUpdate(dt) {
      const on = runs.active && runs.kind === 'bay';
      away = on && !boat.ride ? away + dt : 0;
      if (away > LEFT_CAR.seconds) return void runs.quit('You left the motorboat: that ends the run');
      if (!on) {
        recording = false;
        best = null;
      } else if (recording && runs.time * GHOST_RATE + 1e-6 >= path.count) record();
    },
    update(alpha) {
      const { camera } = ctx;
      buoys.visible = camera.position.x < sea.shoreX + 200;
      if (buoys.visible) {
        for (let i = 0; i < buoys.count; i++) {
          const { x, z } = plan.stops[i];
          const near = Math.hypot(x - camera.position.x, z - camera.position.z) < 120;
          const y = near ? surface(x, z) : SEA_LEVEL;
          leans.setFromEuler(turned.set(near ? (surface(x, z + 1) - y) * 0.9 : 0, 0, near ? (surface(x - 1, z) - y) * 0.9 : 0));
          buoys.setMatrixAt(i, at.compose(spot.set(x, y, z), leans, ONE));
        }
        buoys.instanceMatrix.needsUpdate = true;
      }
      const time = runs.time + alpha / 60;
      ghost.visible = best !== null && time < best.time;
      if (!ghost.visible) return;
      placeAt(best.path, best.time, time, ghost.position, ghost.quaternion);
      ghostColor(ghost.material.color, shared.uDaylight.value, shared.uNight.value);
      const away = ghost.position.distanceTo(boat.transform.render.position);
      ghost.material.opacity = GHOST.opacity * Math.max(GHOST.least, Math.min(1, (away - 1) / GHOST.clear));
    },
    dispose: () => stops.forEach((stop) => stop()),
  };
}
