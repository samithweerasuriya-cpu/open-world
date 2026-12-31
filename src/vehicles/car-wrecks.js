import * as THREE from 'three';
import { DAMAGE, INDOORS } from '../config.js';
import { BODIES } from './car-models.js';
import { PANES, soundCar } from './damage.js';

/** The longest edge of a face that can bend, by type and part. */
export const bendable = (id, name) => DAMAGE.dent.edge[name] * (BODIES[id].coarse ?? 1);

/** Splits every edge longer than `limit` at its middle. Both sides of an edge do the same, so no gaps open. */
export function refine(geometry, limit) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const names = ['position', 'normal', 'color'];
  const out = [];
  const width = 9;
  const read = (i) => names.flatMap((name) => {
    const a = source.getAttribute(name);
    return [a.getX(i), a.getY(i), a.getZ(i)];
  });
  const far = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const middle = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const stack = [];
  for (let i = 0; i < source.getAttribute('position').count; i += 3) stack.push([read(i), read(i + 1), read(i + 2)]);
  while (stack.length) {
    const t = stack.pop();
    let longest = 0;
    let at = -1;
    for (let k = 0; k < 3; k++) {
      const d = far(t[k], t[(k + 1) % 3]);
      if (d > longest) [longest, at] = [d, k];
    }
    if (longest <= limit * limit) {
      out.push(...t[0], ...t[1], ...t[2]);
      continue;
    }
    const [a, b, c] = [t[at], t[(at + 1) % 3], t[(at + 2) % 3]];
    const m = middle(a, b);
    stack.push([a, m, c], [m, b, c]);
  }
  const count = out.length / width;
  const parts = Object.fromEntries(names.map((name) => [name, new Float32Array(count * 3)]));
  for (let i = 0; i < count; i++) names.forEach((name, n) => {
    for (let k = 0; k < 3; k++) parts[name][i * 3 + k] = out[i * width + n * 3 + k];
  });
  return { count, ...parts };
}

/** 0 to 1, the same for the same place: corners that meet must move together. */
const crumple = (x, y, z) => {
  const s = Math.sin(Math.round(x * 90) * 12.9898 + Math.round(y * 90) * 78.233 + Math.round(z * 90) * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

/** Pushes in what lies around a hit. @param {Float32Array} worn grows where it was hit, or null */
export function pushIn(position, whole, count, at, strength, worn = null) {
  const reach = DAMAGE.dent.reach[0] + (DAMAGE.dent.reach[1] - DAMAGE.dent.reach[0]) * strength;
  const deep = DAMAGE.dent.deep[0] + (DAMAGE.dent.deep[1] - DAMAGE.dent.deep[0]) * strength;
  const flat = Math.hypot(at.x, at.z * 0.5) || 1;
  const way = [-at.x / flat, (-at.z * 0.5) / flat];
  let moved = false;
  const { x: ax, y: ay, z: az } = at;
  for (let i = 0; i < count * 3; i += 3) {
    const dz = whole[i + 2] - az;
    const dx = whole[i] - ax;
    if (dz >= reach || dz <= -reach || dx >= reach || dx <= -reach) continue; // most of the car
    const dy = (whole[i + 1] - ay) * 0.8;
    const far = dx * dx + dy * dy + dz * dz;
    if (far >= reach * reach) continue;
    moved = true;
    const share = (1 - far / (reach * reach)) ** 2;
    const push = deep * share * (0.82 + 0.36 * crumple(whole[i], whole[i + 1], whole[i + 2]));
    const [x, z] = [position[i] + way[0] * push - whole[i], position[i + 2] + way[1] * push - whole[i + 2]];
    const scale = Math.min(1, DAMAGE.dent.most / (Math.sqrt(x * x + z * z) || 1)); // however often it is hit
    position[i] = whole[i] + x * scale;
    position[i + 1] = whole[i + 1] - push * 0.18;
    position[i + 2] = whole[i + 2] + z * scale;
    if (worn) worn[i / 3] = Math.min(1, worn[i / 3] + share * (0.35 + strength));
  }
  return moved;
}

const [ab, ac, facing] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/** New normals for the faces that moved; the others keep their smooth ones. */
function turnFaces(normal, position, whole, count) {
  for (let i = 0; i < count * 3; i += 9) {
    // Whatever moves also sinks a little.
    if (position[i + 1] === whole[i + 1] && position[i + 4] === whole[i + 4] && position[i + 7] === whole[i + 7]) continue;
    let moved = 0;
    for (let k = 0; k < 9; k++) moved = Math.max(moved, Math.abs(position[i + k] - whole[i + k]));
    if (moved < 0.004) continue;
    ab.set(position[i + 3] - position[i], position[i + 4] - position[i + 1], position[i + 5] - position[i + 2]);
    ac.set(position[i + 6] - position[i], position[i + 7] - position[i + 1], position[i + 8] - position[i + 2]);
    facing.crossVectors(ab, ac);
    if (facing.lengthSq() < 1e-12) continue;
    facing.normalize();
    for (let k = 0; k < 9; k += 3) facing.toArray(normal, i + k);
  }
}

/**
 * The few cars with dents. Each has meshes of its own whose corners can move; every other car stays an instance. All of
 * them are made while loading, and the one that was hit longest ago makes room.
 * @param {Record<string, { paint: THREE.BufferGeometry, trim: THREE.BufferGeometry, glass: THREE.BufferGeometry, lamps: object }>} parts
 * @param {{ paint: THREE.Material, trim: THREE.Material, glass: THREE.Material }} materials
 */
export function createWrecks(scene, parts, materials) {
  const PARTS = ['paint', 'trim', 'glass'];
  const whole = {};
  const room = { paint: 0, trim: 0, glass: 0 };
  for (const [id, part] of Object.entries(parts)) {
    whole[id] = { lamps: part.lamps };
    for (const name of PARTS) {
      whole[id][name] = refine(part[name], bendable(id, name));
      room[name] = Math.max(room[name], whole[id][name].count);
    }
    const { position, normal, count } = whole[id].glass;
    const pane = (whole[id].pane = new Uint8Array(count));
    for (let i = 0; i < count; i++) {
      const nz = normal[i * 3 + 2];
      const nx = normal[i * 3];
      pane[i] = Math.abs(nz) > Math.abs(nx) ? (nz < 0 ? 0 : 1) : position[i * 3] < 0 ? 2 : 3;
    }
  }
  const make = (name) => {
    const geometry = new THREE.BufferGeometry();
    for (const [key, size] of [['position', 3], ['normal', 3], ['color', 3], ['worn', 1]]) {
      geometry.setAttribute(key, new THREE.BufferAttribute(new Float32Array(room[name] * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    const material = name === 'paint' ? materials[name].clone() : materials[name];
    if (name === 'paint') { // `clone` leaves out what extend() added
      material.onBeforeCompile = materials.paint.onBeforeCompile;
      material.customProgramCacheKey = materials.paint.customProgramCacheKey;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = name === 'paint';
    mesh.receiveShadow = true;
    if (name === 'glass') mesh.renderOrder = 3;
    mesh.layers.enable(INDOORS);
    scene.add(mesh);
    return mesh;
  };
  const wrecks = Array.from({ length: DAMAGE.cars }, () => ({ slot: null, hit: -1, meshes: Object.fromEntries(PARTS.map((name) => [name, make(name)])) }));
  let hits = 0;

  const write = (mesh, count) => {
    mesh.geometry.setDrawRange(0, count);
    for (const attribute of Object.values(mesh.geometry.attributes)) {
      attribute.clearUpdateRanges(); // the buffers have room for the largest car: send only this one
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  };
  /** @returns {object | null} the slot of the car that had it */
  const begin = (wreck, slot) => {
    const before = wreck.slot;
    if (before) before.wreck = null;
    wreck.slot = slot;
    slot.wreck = wreck;
    wreck.meshes.paint.material.color.copy(slot.color);
    for (const name of PARTS) {
      const from = whole[slot.id][name];
      const { attributes } = wreck.meshes[name].geometry;
      for (const key of ['position', 'normal', 'color']) attributes[key].array.set(from[key]);
      attributes.worn.array.fill(0);
    }
    return before;
  };

  let warming = false;

  const system = {
    wrecks,
    materials: wrecks.map((wreck) => wreck.meshes.paint.material),
    /** @param {THREE.Vector3} at on the skin, in the car's own frame @param {object} damage as in damage.js
     * @returns {object | null} the slot of the car that had to make room: it is drawn whole from now on */
    dent(slot, at, strength, damage) {
      let { wreck } = slot;
      let lost = null;
      if (!wreck) {
        const free = wrecks.filter(({ slot: other }) => !other?.kept); // the cars of the player keep their dents
        wreck = (free.length ? free : wrecks).reduce((a, b) => (b.hit < a.hit ? b : a));
        lost = begin(wreck, slot);
      }
      wreck.hit = ++hits;
      const from = whole[slot.id];
      const { width, length } = BODIES[slot.id];
      for (const name of PARTS) {
        const mesh = wreck.meshes[name];
        const { position, normal, worn, color } = mesh.geometry.attributes;
        const { count, position: rest } = from[name];
        pushIn(position.array, rest, count, at, strength, name === 'paint' ? worn.array : null);
        if (name !== 'glass') {
          for (const [end, z] of [['front', -1], ['back', 1]]) {
            // A bumper hangs down on the side that was hit: part of the body on the cars, and whatever is fixed to it.
            const loose = damage.bruise[end] >= DAMAGE.bumper.from;
            const [, y] = from.lamps[end];
            if (!loose && (name === 'paint' || damage.lamps[end].every(Boolean))) continue;
            for (let i = 0; i < count * 3; i += 3) {
              const along = rest[i + 2] * z - length / 2 + 0.5;
              if (along < 0) continue;
              if (loose && rest[i + 1] < y - 0.1) {
                const much = Math.min(1, along / 0.3) * Math.min(1, (y - 0.1 - rest[i + 1]) / 0.05);
                position.array[i + 1] = rest[i + 1] - DAMAGE.bumper.drop * much * (0.5 + (rest[i] / width) * (at.x < 0 ? -1 : 1));
              }
              if (name === 'paint' || along < 0.05) continue;
              for (let side = 0; side < 2; side++) {
                if (damage.lamps[end][side]) continue;
                const [lx, ly] = from.lamps[end];
                if (Math.abs(rest[i] - (side ? lx : -lx)) > 0.24 || Math.abs(rest[i + 1] - ly) > 0.2) continue;
                for (let k = 0; k < 3; k++) color.array[i + k] = from.trim.color[i + k] * 0.16;
              }
            }
          }
        } else {
          for (let i = 0; i < count; i++) worn.array[i] = damage.panes[PANES[from.pane[i]]];
        }
        turnFaces(normal.array, position.array, rest, count);
        write(mesh, count);
      }
      return lost;
    },
    mend(slot) {
      const { wreck } = slot;
      if (!wreck) return;
      slot.wreck = null;
      Object.assign(wreck, { slot: null, hit: -1 });
    },
    hide() {
      if (warming) return;
      for (const { meshes } of wrecks) for (const name of PARTS) meshes[name].visible = false;
    },
    /**
     * Before the first picture: all of them are drawn once with nothing in them, so that their buffers and programs are
     * ready. Otherwise the first crash of two cars takes longer than a frame. Call the returned function after it.
     */
    warm() {
      warming = true;
      for (const { meshes } of wrecks) for (const name of PARTS) {
        meshes[name].geometry.setDrawRange(0, 0);
        meshes[name].visible = true;
      }
      return () => {
        warming = false;
        system.hide();
      };
    },
    /** Draw one where its car is. */
    show({ matrix, wreck, hideGlass }) {
      for (const name of PARTS) {
        const mesh = wreck.meshes[name];
        mesh.visible = name !== 'glass' || !hideGlass;
        mesh.matrix.copy(matrix);
        mesh.matrixWorldNeedsUpdate = true;
      }
    },
  };
  // A few hits that nobody sees: the first real one would otherwise take 10 ms, which is a lost frame.
  for (const wreck of wrecks) {
    for (const id in whole) {
      const slot = { id, color: new THREE.Color(), wreck: null };
      wreck.hit = -2; // so that this one is taken
      system.dent(slot, new THREE.Vector3(0.3, 0, -BODIES[id].length / 2), 0.5, soundCar());
      system.mend(slot);
    }
  }
  return system;
}
