import * as THREE from 'three';
import { INDOORS } from '../config.js';
import { createViewCone } from '../core/view-cone.js';
import { createPlateAtlas } from '../world/atlases.js';
import { createBlobGeometry } from '../world/props.js';
import { extend } from '../world/shader-kit.js';
import { BODIES, buildCarGeometry, buildDoorGeometry, buildWheelGeometry, buildWiperGeometry, DOOR, plateSpot } from './car-models.js';
import { barsAt } from './bike-body.js';
import { DRAWN_WHEEL } from './car-body.js';
import { wheelConnection } from './car-physics.js';
import { HANDLING } from './handling.js';
import { createWrecks } from './car-wrecks.js';

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);
const NEAR_CARS = 40; // most cars drawn in full detail at once
const PLATES = 16;
const REFRESH_STEP = 3; // metres the camera moves before the lists are sorted again
const CAR_RADIUS = 2.6;
const LOW_FROM = 110; // metres to where the simplest shape is enough
const CONTACT = [[0.93, 0.68, 0.032], [0.65, 0.55, 0.036], [0.52, 0.46, 0.04]];
const SHADES = [[1.02, 0.7, 0.032], [0.74, 0.61, 0.036]]; // width, length and height of the shade under a car, as shares of its size
const FLAP = 1.05; // radians a flap stands up
const KEEP_AROUND = 25; // metres; cars nearer than this are drawn wherever the camera looks

const SHINE = `
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 n = normalize(vWorldNormal);
  float fresnel = pow(1.0 - clamp(-dot(view, n), 0.0, 1.0), 4.0);
`;

function createCarMaterials() {
  const lambert = (options) => new THREE.MeshLambertMaterial({ vertexColors: true, ...options });
  // The skin is open below. By the sides turned away from the sun, as is usual, light would fall through onto the road.
  const paint = (key, worn = '', more = {}) => extend(lambert({ shadowSide: THREE.FrontSide }), { key, ...more, color: `${SHINE}
        ${worn}
        float dust = texture2D(uNoise, vWorld.xz * 0.6 + vWorld.y).g;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.092, 0.08), 0.3 * dust * smoothstep(0.7, 0.2, vWorld.y));
        diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.12, 0.8, vWorld.y + 0.35 * n.y)); // the street below gives less light than the sky
        vec3 seen = reflect(view, n);
        float open = smoothstep(-0.1, 0.09, seen.y); // the line where the street ends and the sky begins runs along the sides
        diffuseColor.rgb *= mix(0.8, 1.0, open);
        float gloss = (0.045 + 0.46 * fresnel) * smoothstep(0.1, 0.6, vWorld.y) SCRAPED;
        totalEmissiveRadiance += envColor(seen) * uDaylight * gloss * mix(0.3, 1.0, open) + envColor(seen) * uDaylight * 0.035 * open SCRAPED;
        MIRROR(gloss)
      `.replaceAll('SCRAPED', worn ? '* (1.0 - 0.8 * bare)' : '') });
  const glass = (key, worn = '', more = {}) => extend(lambert({ transparent: true, depthWrite: false }), { key, ...more, color: `${SHINE}
        // Tinted from straight on; at low angles the sky takes over.
        float low = 1.0 - clamp(-dot(view, n), 0.0, 1.0);
        float mirror = 0.055 + 0.62 * low * low * low * low;
        diffuseColor.a = 0.84 + 0.15 * mirror;
        vec3 sky = mix(envColor(reflect(view, n)), uHorizon, 0.35 * low);
        totalEmissiveRadiance += sky * uDaylight * mirror / diffuseColor.a;
        diffuseColor.rgb *= 0.16;
        ${worn}
      ` });
  // What a dented car needs on top: how worn each corner is, and where it is on the car.
  const own = {
    vertexHead: 'attribute float worn;\nvarying float vWorn;\nvarying vec3 vOwn;\n',
    vertexBody: 'vWorn = worn; vOwn = transformed;',
    fragmentHead: 'varying float vWorn;\nvarying vec3 vOwn;\n',
  };
  return {
    paint: paint('car-paint'),
    // One mesh for the whole car: only its white parts take the colour of the car, lamps and glass keep their own.
    whole: paint('car-whole', '', { vertexBody: `
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(color.rgb, color.rgb * instanceColor.rgb, step(0.98, min(color.r, min(color.g, color.b))));
        #endif` }),
    // Down to the primer and bare metal along the scratches.
    paintWorn: paint('car-paint-worn', `
        vec2 along = vec2(vOwn.x + vOwn.z, vOwn.y);
        float mark = texture2D(uNoise, along * vec2(0.6, 2.2)).r * 0.7 + texture2D(uNoise, along * 1.7).a * 0.3;
        float bare = smoothstep(0.0, 0.12, mark - (1.0 - 0.62 * clamp(vWorn, 0.0, 1.0)) + 0.1) * step(0.02, vWorn);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.2, 0.19, 0.18), vec3(0.07, 0.065, 0.06), texture2D(uNoise, along * 3.0).g), bare * 0.85);`, own),
    trim: extend(lambert(), {
      key: 'car-trim',
      color: `${SHINE}
        float bright = smoothstep(0.25, 0.7, max(diffuseColor.r, diffuseColor.g));
        float gloss = bright * (0.12 + 0.4 * fresnel);
        totalEmissiveRadiance += envColor(reflect(view, n)) * uDaylight * gloss + diffuseColor.rgb * bright * 0.25;
        MIRROR(gloss)
      `,
    }),
    glass: glass('car-glass'),
    glassWorn: glass('car-glass-worn', `
        if (vWorn > 1.5) discard;
        vec2 pane = vec2(vOwn.x + vOwn.z * 0.8, vOwn.y);
        float wave = texture2D(uNoise, pane * 0.35).r * 7.0 + texture2D(uNoise, pane * 0.9).g * 2.0;
        float crack = smoothstep(0.1, 0.0, abs(fract(wave) - 0.5)) * step(0.5, vWorn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62), crack * 0.7);
        diffuseColor.a = mix(diffuseColor.a, 0.95, crack * 0.6);`, own),
  };
}

/**
 * Every car in the city. Nearby cars use separate paint, trim and glass, spoked wheels and
 * plates; the rest are one mesh per type. Lists are rebuilt when a car or the camera moves.
 */
export function createCarVisuals(scene, counts, decalMaterial) {
  const materials = createCarMaterials();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const make = (geometry, material, count, shadow = false) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.layers.enable(INDOORS);
    scene.add(mesh);
    return mesh;
  };
  /** Seen by the sun only: cars behind the camera still throw a shadow into the picture. */
  const makeShadow = (geometry, count) => {
    const mesh = make(geometry, materials.paint, count, true);
    let shadows = 0;
    mesh.onBeforeShadow = () => (mesh.count = shadows);
    mesh.onBeforeRender = () => (mesh.count = 0);
    mesh.userData.settle = () => (shadows = mesh.count);
    return mesh;
  };
  const tinted = (mesh) => {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
    return mesh;
  };
  const types = {};
  const shapes = {};
  for (const [id, count] of Object.entries(counts)) {
    const { paint, trim, glass, far, low, lamps, wipers: wiper, bars } = buildCarGeometry(id);
    shapes[id] = { paint, trim, glass, lamps };
    const near = Math.min(count, NEAR_CARS);
    types[id] = {
      paint: tinted(make(paint, materials.paint, near, true)),
      trim: make(trim, materials.trim, near),
      glass: make(glass, materials.glass, near),
      far: tinted(make(far, materials.whole, count)),
      low: tinted(make(low, materials.whole, count)),
      farShadow: makeShadow(low, count),
      wheels: make(buildWheelGeometry(id), materials.trim, near * 4, true),
      twins: BODIES[id].boom ? make(buildWheelGeometry(id, true), materials.trim, near * 2, true) : null,
      bars: bars ? make(bars, materials.trim, near, true) : null,
      door: buildDoorGeometry(id),
      plate: plateSpot(id),
      lamps,
      wiper,
    };
    types[id].glass.renderOrder = 3; // after the sea and ground decals
  }
  const wrecks = createWrecks(scene, shapes, { paint: materials.paintWorn, trim: materials.trim, glass: materials.glassWorn });
  const wipers = make(buildWiperGeometry(), materials.trim, NEAR_CARS * 3); // and the flaps, which are drawn as very wide ones
  const blobs = make(createBlobGeometry(), decalMaterial, total * CONTACT.length);
  const plates = make(createPlates(), createPlateMaterial(), NEAR_CARS);
  const plateIndex = plates.geometry.getAttribute('plate');
  const all = [wipers, blobs, plates, ...Object.values(types).flatMap((t) => [t.paint, t.trim, t.glass, t.far, t.low, t.farShadow, t.wheels, t.twins, t.bars].filter(Boolean))];

  const door = new THREE.Mesh(Object.values(types)[0].door, extend(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'car-door' }));
  const doorway = new THREE.Mesh(new THREE.PlaneGeometry(DOOR.L * 0.94, 0.48), new THREE.MeshBasicMaterial({ color: 0x0a0b0c }));
  door.visible = doorway.visible = false;
  door.castShadow = true;
  for (const mesh of [door, doorway]) mesh.layers.enable(INDOORS);
  scene.add(door, doorway);

  const cars = new Set();
  const free = new Map();
  const matrix = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const steering = new THREE.Quaternion();
  const rolling = new THREE.Quaternion();
  const last = new THREE.Vector3(Infinity, 0, 0);
  let dirty = true;
  let reach = 48;
  let limit = 540;
  let shades = SHADES;
  let shadowRange = 0;
  let level = null; // only cars at this height are drawn: those in the garage
  const cone = createViewCone(REFRESH_STEP);

  const put = (mesh, slot, source = slot.matrix) => {
    const n = mesh.count++;
    source.toArray(mesh.instanceMatrix.array, n * 16);
    if (mesh.instanceColor) slot.color.toArray(mesh.instanceColor.array, n * 3);
    return n;
  };

  return {
    materials,
    /** Where a type has its lamps, see car-lights.js. */
    lampsOf: (id) => types[id].lamps,
    /** Reserve a place for one car. */
    release(slot) {
      if (slot.wreck) this.mend(slot);
      cars.delete(slot);
      if (!free.has(slot.id)) free.set(slot.id, []);
      free.get(slot.id).push(slot);
      dirty = true;
    },
    allocate(id, hex, number = cars.size) {
      const old = free.get(id)?.pop();
      if (old) {
        cars.add(old);
        old.wipe = old.flap = 0;
        old.plate = (number * 7) % PLATES;
        this.setHidden(old, false, hex);
        return old;
      }
      const slot = {
        id, color: new THREE.Color(hex), matrix: new THREE.Matrix4(), hideGlass: false, hidden: false, wipe: 0, flap: 0, wreck: null,
        wheels: Array.from({ length: 4 }, () => new THREE.Matrix4()), plate: (number * 7) % PLATES, bars: BODIES[id].bike ? new THREE.Matrix4() : null,
      };
      cars.add(slot);
      return slot;
    },
    /**
     * @param {{ position: THREE.Vector3, rotation: THREE.Quaternion }} pose
     * @param {{ drop: number[], spin: number[], steer: number }} wheelState drop is suspension length
     */
    place(slot, pose, wheelState, hideGlass = false) {
      slot.matrix.compose(pose.position, pose.rotation, ONE);
      slot.hideGlass = hideGlass;
      const { radius, width } = BODIES[slot.id].wheel;
      for (let i = 0; i < 4; i++) {
        const c = wheelConnection(slot.id, i);
        steering.setFromAxisAngle(Y_AXIS, i < 2 ? wheelState.steer : -wheelState.steer * (HANDLING[slot.id].rearSteer ?? 0));
        rolling.setFromAxisAngle(X_AXIS, wheelState.spin[i]);
        local.compose(position.set(c.x, c.y - wheelState.drop[i] - radius * (1 - DRAWN_WHEEL), c.z), steering.multiply(rolling), scale.set(width, radius * DRAWN_WHEEL, radius * DRAWN_WHEEL));
        if (!(i % 2)) local.multiply(FLIP); // hub caps face outward
        slot.wheels[i].multiplyMatrices(slot.matrix, local);
      }
      if (slot.bars) slot.bars.multiplyMatrices(slot.matrix, barsAt(local, BODIES[slot.id], wheelState.steer));
      dirty = true;
    },
    /** Take a car out of the picture, or bring it back in another colour. */
    setHidden(slot, hidden, hex = null) {
      slot.hidden = hidden;
      if (hex !== null) slot.color.set(hex);
      dirty = true;
    },
    /** @param {number | null} height of the floor whose cars are drawn, null: all of them */
    setLevel(height) {
      level = height;
      dirty = true;
    },
    /** Turn both wipers. @param {number} angle from lying along the foot of the windscreen */
    setWipers(slot, angle) {
      if (slot.wipe === angle) return;
      slot.wipe = angle;
      dirty = true;
    },
    /**
     * @param {number} metres to full-detail cars @param {number} viewDistance where haze hides everything
     * @param {number} [shadows] metres to the last car that casts a shadow
     */
    setReach(metres, viewDistance, shadows = 0) {
      reach = metres;
      limit = viewDistance;
      shadowRange = shadows;
      dirty = true;
    },
    /** @param {number} level as in surfaces.js: above 0, reflections show the street picture */
    setDetail(level, mirrors = false) {
      shades = level > 0 && !mirrors ? CONTACT : SHADES;
      dirty = true;
      for (const material of [...Object.values(materials), ...wrecks.materials]) {
        material.defines = { ...material.defines, DETAIL: level };
        if (mirrors) material.defines.MIRRORS = '';
        else delete material.defines.MIRRORS;
        material.needsUpdate = true;
      }
    },
    /** Swing a front door. @param {number} side -1 left, 1 right @param {number} open 0..1 */
    setDoor(slot, side, open) {
      door.visible = doorway.visible = open > 0.01;
      if (!door.visible) return;
      const { width, cabin, hull } = BODIES[slot.id];
      door.geometry = types[slot.id].door;
      door.material.color.copy(slot.color);
      local.makeRotationY(side * open * DOOR.swing).scale(scale.set(side, 1, 1));
      local.setPosition(side * (width / 2 + 0.012), hull * 0.08, cabin.z0 + DOOR.hinge);
      door.matrixAutoUpdate = doorway.matrixAutoUpdate = false;
      door.material.side = THREE.DoubleSide; // mirrored for the other side
      door.matrix.multiplyMatrices(slot.matrix, local);
      local.makeRotationY((side * Math.PI) / 2).setPosition(side * (width / 2 + 0.006), hull * 0.06, cabin.z0 + DOOR.hinge + DOOR.L / 2);
      doorway.matrix.multiplyMatrices(slot.matrix, local);
      door.matrixWorldNeedsUpdate = doorway.matrixWorldNeedsUpdate = true;
    },
    /** A hit, as `takeHit` of damage.js left it. @returns the slot of a car that is whole again to make room, or null */
    dent(slot, at, strength, damage) {
      dirty = true;
      return wrecks.dent(slot, at, strength, damage);
    },
    mend(slot) {
      wrecks.mend(slot);
      dirty = true;
    },
    warmWrecks: () => wrecks.warm(),
    /** Sort cars into near and far lists around the camera. @param {THREE.PerspectiveCamera} view */
    flush(view) {
      const camera = view.position;
      if (!dirty && last.distanceToSquared(camera) < REFRESH_STEP ** 2 && !cone.turned(view)) return;
      dirty = false;
      last.copy(camera);
      cone.aim(view);
      for (const mesh of all) mesh.count = 0;
      wrecks.hide();
      for (const slot of cars) {
        if (slot.hidden) continue;
        const e = slot.matrix.elements;
        if (level !== null && Math.abs(e[13] - level) > 10) continue;
        const distance = Math.hypot(e[12] - camera.x, e[14] - camera.z);
        if (distance > limit) continue;
        const type = types[slot.id];
        const seen = cone.sees(e[12], e[14], CAR_RADIUS, KEEP_AROUND);
        if (!seen && distance > shadowRange) continue;
        const { width, length, clearance, hull } = BODIES[slot.id];
        if (seen && distance < reach * 1.6) {
          // Two of them: a soft edge that reaches out, and the dark right under the floor.
          for (const [wide, long, up] of shades) {
            local.makeScale(width * wide, 1, length * long).setPosition(0, -hull / 2 - clearance + up, 0);
            put(blobs, slot, matrix.multiplyMatrices(slot.matrix, local));
          }
        }
        if (!seen || distance > reach || plates.count >= NEAR_CARS || type.trim.count >= type.trim.instanceMatrix.count) {
          if (seen) put(distance > LOW_FROM ? type.low : type.far, slot);
          if (distance < shadowRange) put(type.farShadow, slot);
          continue;
        }
        if (slot.wreck) wrecks.show(slot);
        else {
          put(type.paint, slot);
          put(type.trim, slot);
          if (!slot.hideGlass) put(type.glass, slot);
        }
        if (type.bars) put(type.bars, slot, slot.bars);
        for (let i = 0; i < 4; i += type.bars ? 2 : 1) put(i > 1 && type.twins ? type.twins : type.wheels, slot, slot.wheels[i]);
        const { pivots, y, z, up, out } = type.wiper;
        const cos = Math.cos(slot.wipe);
        const sin = Math.sin(slot.wipe);
        for (const x of pivots) {
          local.set(
            cos, out[0], -sin, x,
            sin * up[1], out[1], cos * up[1], y,
            sin * up[2], out[2], cos * up[2], z,
            0, 0, 0, 1,
          );
          put(wipers, slot, matrix.multiplyMatrices(slot.matrix, local));
        }
        if (BODIES[slot.id].flap) {
          const [wide, deep, up, front] = BODIES[slot.id].flap;
          const [c, s] = [Math.cos(slot.flap * FLAP), Math.sin(slot.flap * FLAP)];
          // The box of a wiper is 0.46 long and 0.014 thick: made as wide and deep as the flap, turned about its front edge.
          const [sx, sz] = [wide / 0.46, deep / 0.014];
          local.set(
            sx, 0, 0, -wide / 2,
            0, 1.7 * c, sz * s, hull / 2 + up + (deep / 2) * s,
            0, -1.7 * s, sz * c, front + (deep / 2) * c,
            0, 0, 0, 1,
          );
          put(wipers, slot, matrix.multiplyMatrices(slot.matrix, local));
        }
        local.makeScale(type.plate.wide ?? 1, 1, type.plate.reach).setPosition(0, type.plate.y, type.plate.aft ?? 0);
        plateIndex.setX(put(plates, slot, matrix.multiplyMatrices(slot.matrix, local)), slot.plate);
      }
      plateIndex.needsUpdate = true;
      for (const mesh of all) {
        mesh.userData.settle?.();
        mesh.visible = mesh.count > 0;
        for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
          if (!attribute) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      }
    },
  };
}

/** Front and back plates of one car, at z = -1 and 1; `plate` picks the number. */
function createPlates() {
  const w = 0.24;
  const h = 0.06;
  const geometry = new THREE.BufferGeometry();
  const quad = (z, s) => [[-w * s, -h], [w * s, -h], [w * s, h], [-w * s, -h], [w * s, h], [-w * s, h]].flatMap(([x, y]) => [x, y, z]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...quad(1, 1), ...quad(-1, -1)], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 12 }, (_, i) => [0, 0, i < 6 ? 1 : -1]).flat(), 3));
  const uv = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([...uv, ...uv], 2));
  geometry.setAttribute('plate', new THREE.InstancedBufferAttribute(new Float32Array(NEAR_CARS), 1));
  return geometry;
}

const createPlateMaterial = () => extend(new THREE.MeshLambertMaterial({ map: createPlateAtlas() }), {
  key: 'plates',
  vertexHead: 'attribute float plate;\n',
  vertexBody: 'vMapUv = (uv + vec2(mod(plate, 4.0), floor(plate / 4.0))) * 0.25;',
});
