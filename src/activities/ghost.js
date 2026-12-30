import * as THREE from 'three';
import { GHOST } from '../config.js';
import { CAR_NAMES } from '../names.js';
import { WORLD } from '../worlds/world.js';
import { buildCarGeometry } from '../vehicles/car-models.js';
import { shared } from '../world/shader-kit.js';
import { createPath, GHOST_RATE, LONGEST_GHOST, placeAt, readPath, samplesFor } from './ghost-path.js';
import { RACE_RULES, recordKey } from './race.js';

const DAY_COLOR = new THREE.Color(GHOST.color);
/** The ghost gets no light of its own, so its colour follows the hour and the weather. */
export function ghostColor(out, daylight, night) {
  return out.copy(DAY_COLOR).multiplyScalar(Math.min(1, daylight) * (1 - (1 - GHOST.night) * Math.min(1, night)));
}

/** Records the player's race and shows their own best run as a see-through car that nothing can touch. */
export function createGhostSystem(ctx) {
  const { race, events, entities, plan, scene } = ctx;
  const store = ctx.save.ghosts;
  const path = createPath();
  const meshes = Object.fromEntries(Object.keys(CAR_NAMES).filter((car) => car !== WORLD.patrol).map((car) => [car, createMesh(car)]));
  let run = 0;
  let recording = false;
  let shown = null; // { path, time, mesh }

  function createMesh(car) {
    const material = new THREE.MeshBasicMaterial({ color: GHOST.color, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(buildCarGeometry(car).far, material);
    mesh.renderOrder = 4;
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  const hide = () => {
    if (shown) shown.mesh.visible = false;
    shown = null;
  };
  /** @returns {boolean} false once there is no more room, which ends the recording */
  const record = () => {
    const { current } = entities.get(race.vehicleId, 'transform');
    recording = path.add(current.position, current.rotation);
    return recording;
  };

  events.on('race_started', () => {
    path.clear();
    recording = true;
    record();
  });
  events.on('race_finished', ({ course, car, time, record: isBest }) => {
    const whole = recording && time <= LONGEST_GHOST;
    if (isBest && !whole && race.records.stored) ctx.hud.toast(`Your best time is saved. It has no ghost: that ends after ${LONGEST_GHOST / 60} minutes`, 6);
    if (isBest && whole) keep(course, car, time);
    recording = false;
  });
  function keep(course, car, time) {
    const samples = samplesFor(time);
    while (path.count < samples && record());
    if (path.count !== samples) return;
    const stored = store.put({ rules: RACE_RULES, seed: plan.seed, car: recordKey(course, car), time, path: path.toText() });
    if (!stored && race.records.stored) ctx.hud.toast('Your best time is saved, but this browser had no room for its ghost', 6);
  }

  return {
    get shown() {
      return shown;
    },
    fixedUpdate() {
      if (race.runs !== run) {
        // A new start: the ghost waits on the line during the countdown.
        run = race.runs;
        recording = false;
        hide();
        const best = store.get(RACE_RULES, plan.seed, recordKey(race.courseId, race.car));
        const data = best && best.time === race.best ? readPath(best.path, best.time) : null;
        if (data) shown = { path: data, time: best.time, mesh: meshes[race.car] };
      }
      if (race.phase === 'idle') {
        recording = false;
        hide();
      }
      if (recording && race.phase === 'running' && race.time * GHOST_RATE + 1e-6 >= path.count) record();
    },
    update(alpha) {
      if (!shown) return;
      if (race.vehicleId === null) return hide(); // ended since the last step
      const { mesh, time } = shown;
      const at = race.phase === 'countdown' ? 0 : race.time + (race.phase === 'running' ? alpha / 60 : 0);
      mesh.visible = at < time;
      if (!mesh.visible) return;
      placeAt(shown.path, time, at, mesh.position, mesh.quaternion);
      ghostColor(mesh.material.color, shared.uDaylight.value, shared.uNight.value);
      // Faint where it would cover the player's own car.
      const away = mesh.position.distanceTo(entities.get(race.vehicleId, 'transform').render.position);
      mesh.material.opacity = GHOST.opacity * Math.max(GHOST.least, Math.min(1, (away - 1) / GHOST.clear));
    },
  };
}
