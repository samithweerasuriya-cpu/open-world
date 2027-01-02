import * as THREE from 'three';
import { CROWD } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createCharacter } from '../player/character/character.js';
import { tipOf } from '../player/character/pose.js';
import { createLimbs, grip } from '../player/character/limbs.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { createBlobGeometry } from '../world/props.js';
import { extend } from '../world/shader-kit.js';

const SKINS = [0xb48a6e, 0x8a5c42, 0x5e3d2c, 0xcaa285, 0x9c7150];
const HAIRS = [0x2c211b, 0x17130f, 0x5b3d25, 0x8a6f4a, 0x6d6a66];
const TOPS = [0x454a4c, 0x6e3b34, 0x3c5247, 0x7d7564, 0x34445c, 0x8d8a84];
const STYLES = ['short', 'crop', 'bob', 'bun', 'beanie', 'bald'];
/** Times the colours of the clothes. */
const CLOTHS = [[1, 1, 1], [0.62, 0.68, 0.82], [0.95, 0.72, 0.62], [0.66, 0.78, 0.66], [0.6, 0.58, 0.56], [1.08, 1, 0.84]];
const CANOPIES = [0x23272c, 0x2c3b52, 0x5a2f33, 0x34473c, 0x6b6459, 0x1f2226, 0x7b3b34];

function umbrella() {
  const g = new GeoBuilder();
  // The hand is at the origin.
  g.prism(0, -0.1, 0, 0.012, 0.012, 0.92, 5, 0x2b2b2b, { top: null });
  const [low, high, wide] = [0.62, 0.84, 0.52];
  const at = (i, r, y) => [Math.cos((i / 8) * Math.PI * 2) * r, y, Math.sin((i / 8) * Math.PI * 2) * r];
  for (let i = 0; i < 8; i++) {
    g.quad(at(i + 1, wide, low), at(i, wide, low), at(i, 0.27, high - 0.05), at(i + 1, 0.27, high - 0.05), 0xffffff);
    g.quad(at(i + 1, 0.27, high - 0.05), at(i, 0.27, high - 0.05), at(i, 0.01, high), at(i + 1, 0.01, high), 0xffffff);
  }
  return g.build();
}
function phone() {
  const g = new GeoBuilder();
  g.box(0, -0.06, 0, 0.066, 0.13, 0.012, 0x17191c, { bottom: true });
  return g.build();
}

/** Bodies for the people of walkers.js: one character each, umbrellas, phones, shades under the feet, and something solid near the player. */
export function createWalkerLooks(ctx, walkers) {
  const { scene, camera, physics } = ctx;
  const shown = new Map();
  const make = (geometry, material, shadow = false, order = 0, copies = 1) => {
    const mesh = new THREE.InstancedMesh(geometry, material, (CROWD.most + CROWD.spare) * copies);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const things = extend(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { key: 'walker-things' });
  const umbrellas = make(umbrella(), things, true);
  umbrellas.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array((CROWD.most + CROWD.spare) * 3), 3);
  const phones = make(phone(), things);
  const shades = make(createBlobGeometry(), ctx.world.materials.decals, false, 0, 2);

  const { RAPIER, world } = physics;
  const solids = Array.from({ length: CROWD.solids }, () => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -60, 0));
    world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.26).setCollisionGroups(COLLISION.person), body);
    return { body, person: null };
  });
  const near = [];

  const dress = (person) => {
    const { id, tint, look } = person;
    const at = (list, k) => list[(tint >> k) % list.length];
    const character = createCharacter({
      hair: STYLES[id % STYLES.length], build: id % 2 ? 'slim' : 'broad', sleeves: id % 3 ? 'long' : 'short',
      colors: { skin: at(SKINS, 1), hair: at(HAIRS, 4), top: at(TOPS, 7), trousers: [0x384150, 0x2b2d30, 0x5b5243][id % 3] },
    });
    character.root.scale.setScalar(person.scale);
    character.root.visible = false;
    character.root.rotation.order = 'YXZ';
    scene.add(character.root);
    ctx.people.dress(character, ctx.people.others[look % ctx.people.others.length], CLOTHS[Math.floor(id / 8 + look) % CLOTHS.length]);
    const limbs = createLimbs();
    const entry = {
      character, limbs, umbrella: 0, phone: 0, talk: 0, film: 0, shout: 0, beat: (id * 1.37) % 5, open: false, canopy: new THREE.Color(at(CANOPIES, 3)),
      state: { speed: 0, grounded: true, rise: 0, seated: 0, crouch: 0, steer: 0, turn: 0, tired: 0, bend: 0, groundAt: null, limbs: null, seat: 0.45, atTable: 0 },
    };
    shown.set(person, entry);
    return entry;
  };

  const matrix = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const v = new THREE.Vector3();
  const f = new THREE.Vector3();
  const palm = new THREE.Vector3();
  const upright = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3();
  const near01 = (value, to, rate, dt) => value + Math.max(-rate * dt, Math.min(rate * dt, to - value));

  /** A hand at a point of the body's own frame: x to the right, y up, z back. */
  const hold = (entry, k, weight, x, y, z, fingers, facing) => {
    const hand = entry.limbs.hands[k];
    hand.weight = weight;
    const { root } = entry.character;
    hand.at.set(x, y, z).applyQuaternion(root.quaternion).multiplyScalar(root.scale.x).add(root.position);
    f.set(...fingers).applyQuaternion(root.quaternion);
    palm.set(...facing).applyQuaternion(root.quaternion);
    grip(hand.turn, k, f, palm);
  };

  const gestures = (person, entry, dt) => {
    const { limbs, state } = entry;
    limbs.hands[0].weight = limbs.hands[1].weight = 0;
    const lower = person.seated * 0.46;
    if (entry.umbrella > 0.01) hold(entry, 1, entry.umbrella, 0.2, 1.18 - lower, -0.24, [-0.7, 0.2, -0.5], [-0.5, 0, 0.6]);
    if (entry.phone > 0.01) hold(entry, 0, entry.phone, -0.06, 1.24 - lower, -0.3, [0.25, 0.75, -0.5], [0.15, 0.4, 0.9]);
    if (entry.film > 0.01) {
      hold(entry, 0, entry.film, -0.05, 1.5, -0.42, [0.2, 0.9, -0.2], [0.3, 0, 0.95]);
      hold(entry, 1, entry.film, 0.07, 1.48, -0.42, [-0.2, 0.9, -0.2], [-0.3, 0, 0.95]);
    }
    if (entry.shout > 0.01) {
      entry.beat += dt;
      const shake = Math.sin(entry.beat * 9) * 0.09;
      hold(entry, 1, entry.shout, 0.32, 1.62 + shake, -0.38, [-0.1, 1, -0.4], [-0.3, 0.1, -1]);
    }
    if (entry.talk > 0.01 && entry.phone < 0.01) {
      // One talks with the hands, the other listens, in turns.
      entry.beat += dt;
      const turn = Math.sin(entry.beat * 0.55 + (person.friend && !person.leads ? Math.PI : 0));
      const lively = Math.max(0, turn) * entry.talk;
      const swing = Math.sin(entry.beat * 3.1);
      if (lively > 0.02) hold(entry, 0, Math.min(1, lively * 1.6), -0.24 + swing * 0.05, 1.02 + swing * 0.06 - lower, -0.3, [0.3, 0.25, -1], [0.6, 0.6, 0.2]);
    }
    state.limbs = limbs.hands[0].weight > 0 || limbs.hands[1].weight > 0 ? limbs : null;
  };

  return {
    shown,
    meshes: [umbrellas, phones, shades],
    /** People close by are solid for the player on foot. */
    fixedUpdate() {
      const own = walkers.player;
      near.length = 0;
      if (own.listed) for (const person of walkers.active) {
        const far = Math.hypot(person.x - own.x, person.z - own.z);
        if (far < CROWD.solid && !(person.seated > 0) && person.act !== 'down') near.push([far, person]);
      }
      near.sort((a, b) => a[0] - b[0]);
      solids.forEach((solid, i) => {
        const person = near[i]?.[1] ?? null;
        if (!person && !solid.person) return;
        // Someone else's turn: jump there, do not sweep across the street.
        const [x, y, z] = person ? [person.x, person.y + 0.87, person.z] : [0, -60, 0];
        if (person === solid.person) solid.body.setNextKinematicTranslation({ x, y, z });
        else solid.body.setTranslation({ x, y, z }, true);
        solid.person = person;
      });
    },
    /** Every frame. @param {number} alpha between the last two steps */
    update(dt, alpha) {
      camera.getWorldDirection(forward);
      const [cx, cy, cz] = camera.position.toArray();
      const reach = Math.min(CROWD.seen, ctx.quality.viewDistance);
      const { rain } = ctx.weather.now;
      let covers = 0;
      let screens = 0;
      let spots = 0;
      for (const [person, entry] of shown) if (!person.active) entry.character.root.visible = false;
      for (const person of walkers.active) {
        const entry = shown.get(person) ?? dress(person);
        const { character, state } = entry;
        const { root } = character;
        const { before } = person;
        const turned = Math.atan2(Math.sin(person.yaw - before.yaw), Math.cos(person.yaw - before.yaw));
        person.position.set(before.x + (person.x - before.x) * alpha, before.y + (person.y - before.y) * alpha, before.z + (person.z - before.z) * alpha);
        const [dx, dz] = [person.position.x - cx, person.position.z - cz];
        const far = Math.hypot(dx, dz, person.position.y - cy);
        root.visible = far < reach && (far < 12 || dx * forward.x + dz * forward.z > -4);
        const wet = rain > 0.12 && person.hasUmbrella && person.act !== 'stop' && person.act !== 'down' && person.react !== 'film' && person.react !== 'shout' && person.react !== 'dodge' && person.react !== 'flee';
        entry.umbrella = near01(entry.umbrella, wet ? 1 : 0, 1.6, dt);
        entry.phone = near01(entry.phone, person.act === 'phone' || person.react === 'call' ? 1 : 0, 1.8, dt);
        entry.film = near01(entry.film, person.react === 'film' && !(person.seated > 0) ? 1 : 0, 2, dt);
        entry.shout = near01(entry.shout, person.react === 'shout' ? 1 : 0, 4, dt);
        entry.talk = near01(entry.talk, person.act === 'talk' ? 1 : 0, 1.5, dt);
        if (!root.visible) continue;
        root.position.copy(person.position);
        root.rotation.y = before.yaw + turned * alpha;
        // Over the heels or over the toes, until the body lies flat.
        const flat = tipOf(person.falls);
        root.rotation.x = (person.fallsTo ?? 1) * flat * 1.5;
        root.position.y += flat * 0.13;
        const moved = Math.hypot(person.x - before.x, person.z - before.z) * 60;
        state.speed = person.act !== 'down' && (person.line || !person.place) ? moved / person.scale : 0;
        state.seated = person.seated;
        state.atTable = person.place?.type === 'table' ? 1 : 0;
        state.seat = person.act === 'down' ? 0.03 : (person.place?.type === 'table' ? 0.46 : 0.45) / person.scale;
        state.bend = person.act === 'stall' ? 0.12 : 0;
        state.falls = person.falls ?? 0;
        state.fallsTo = person.fallsTo ?? 1;
        gestures(person, entry, dt);
        character.update(dt, state, far);
        if (far < 45 && person.seated < 0.5) {
          matrix.makeScale(0.47, 1, 0.47).setPosition(person.position.x, person.position.y + 0.012, person.position.z);
          shades.setMatrixAt(spots++, matrix);
          if (ctx.quality.shaderDetail && !ctx.quality.lastPass && !flat && far < 24) {
            const size = 0.26 * person.scale * Math.min(1, (24 - far) / 5);
            matrix.makeScale(size, 1, size).setPosition(person.position.x, person.position.y + 0.014, person.position.z);
            shades.setMatrixAt(spots++, matrix);
          }
        }
        if (entry.umbrella > 0.05 && far < 90) {
          const { at } = entry.limbs.hands[1];
          const open = 0.15 + 0.85 * entry.umbrella;
          quaternion.setFromAxisAngle(upright, root.rotation.y);
          matrix.compose(at, quaternion, one).multiply(local.makeRotationX(-0.12)).scale(v.set(open, 1, open));
          umbrellas.setMatrixAt(covers, matrix);
          entry.canopy.toArray(umbrellas.instanceColor.array, covers++ * 3);
        }
        if ((entry.phone > 0.6 || entry.film > 0.6) && far < 25) {
          const { at } = entry.limbs.hands[0];
          matrix.compose(v.copy(at).addScaledVector(upright, 0.05), root.quaternion, one).multiply(local.makeRotationX(-0.5));
          phones.setMatrixAt(screens++, matrix);
        }
      }
      for (const [mesh, count] of [[umbrellas, covers], [phones, screens], [shades, spots]]) {
        mesh.count = count;
        if (count) mesh.instanceMatrix.needsUpdate = true;
      }
      if (covers) umbrellas.instanceColor.needsUpdate = true;
    },
  };
}
