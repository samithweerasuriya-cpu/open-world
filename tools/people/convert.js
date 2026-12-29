/**
 * The part of make-people.py that needs Three.js: reads FBX files in a headless browser and answers with small
 * files of our own. Every person is put into the resting pose of src/player/character/rig.js (arms hanging,
 * facing -z) and bound to its 17 joints, so all poses and clips fit everybody.
 */
import * as THREE from 'three';
import { FBXLoader } from 'addons/loaders/FBXLoader.js';
import { simplify } from './simplify.js';
import { BONES, JOINT, PARENT } from '/repo/src/player/character/rig.js';

const NAMES = Object.keys(BONES);
/** Our joint -> the bone of the source. Everything else follows its nearest parent in this list. */
const SOURCE = {
  hips: 'Pelvis', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head',
  ...Object.fromEntries(['L', 'R'].flatMap((s) => [[`upperArm${s}`, `${s} UpperArm`], [`foreArm${s}`, `${s} Forearm`], [`hand${s}`, `${s} Hand`], [`thigh${s}`, `${s} Thigh`], [`shin${s}`, `${s} Calf`], [`foot${s}`, `${s} Foot`]])),
};
const clean = (name) => name.replace(/^.*Bip01[_ ]?/, '').replace(/_/g, ' ').trim();
const loader = new FBXLoader();
const world = (o) => o.getWorldPosition(new THREE.Vector3());
const turnOf = (o) => o.getWorldQuaternion(new THREE.Quaternion());

/** Turn a bone in world space. */
function turnWorld(bone, turn) {
  const parent = turnOf(bone.parent).invert();
  bone.quaternion.copy(parent.multiply(turn).multiply(turnOf(bone)));
  bone.updateMatrixWorld(true);
}

/** A busy computer drops a request now and then. */
async function bytes(url) {
  for (let left = 5; ; left--) {
    try {
      const answer = await fetch(url, { cache: 'no-store' });
      if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
      return await answer.arrayBuffer();
    } catch (error) {
      if (!left) throw error;
      await new Promise((done) => setTimeout(done, 300));
    }
  }
}

async function open(url) {
  const root = loader.parse(await bytes(url), '');
  const bones = {};
  root.traverse((o) => {
    if (o.isBone || /Bip01/.test(o.name)) bones[clean(o.name)] ??= o;
  });
  root.updateMatrixWorld(true);
  return { root, bones };
}

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]].map((v) => new THREE.Vector3(...v));
/** A person leans and twists, the file does not: the axis nearest to a direction. */
const axisNear = (direction) => AXES.reduce((best, axis) => (axis.dot(direction) > best.dot(direction) ? axis : best)).clone();

/** Standing up, facing -z. */
function upright({ root, bones }) {
  const turn = (from, to) => {
    root.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(from, to));
    root.updateMatrixWorld(true);
  };
  turn(axisNear(world(bones.Head).sub(world(bones.Pelvis)).normalize()), new THREE.Vector3(0, 1, 0));
  const right = axisNear(world(bones['R Thigh']).sub(world(bones['L Thigh'])).setY(0).normalize());
  if (right.x < -0.9) root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
  else turn(right, new THREE.Vector3(1, 0, 0));
  root.updateMatrixWorld(true);
}

/** Limbs into the directions they have in our rig. */
function intoRest({ bones }) {
  const chain = [['Spine', 'Neck', 'spine', 'neck'], ['Neck', 'Head', 'neck', 'head'], ...['L', 'R'].flatMap((s) => [
    [`${s} UpperArm`, `${s} Forearm`, `upperArm${s}`, `foreArm${s}`], [`${s} Forearm`, `${s} Hand`, `foreArm${s}`, `hand${s}`],
    [`${s} Thigh`, `${s} Calf`, `thigh${s}`, `shin${s}`], [`${s} Calf`, `${s} Foot`, `shin${s}`, `foot${s}`]])];
  for (const [from, to, a, b] of chain) {
    if (from === 'Neck') continue;
    const now = world(bones[to]).sub(world(bones[from])).normalize();
    const want = new THREE.Vector3(...JOINT[b]).sub(new THREE.Vector3(...JOINT[a])).normalize();
    turnWorld(bones[from], new THREE.Quaternion().setFromUnitVectors(now, want));
  }
}

/** Turns of all bones in the resting pose, by name: the same skeleton lies under every person of a sex. */
const restOf = (it) => Object.fromEntries(Object.entries(it.bones).map(([name, bone]) => [name, turnOf(bone)]));
const nameOf = (bone) => {
  for (let b = bone; b; b = b.parent) {
    const n = NAMES.findIndex((name) => SOURCE[name] === clean(b.name));
    if (n >= 0) return n;
  }
  return 0;
};

/** How the fingers lie in a clip, at one moment. */
export async function fingersOf(url, seconds) {
  const it = await open(url);
  const mixer = new THREE.AnimationMixer(it.root);
  mixer.clipAction(it.root.animations[0]).play();
  mixer.setTime(seconds);
  return Object.fromEntries(Object.entries(it.bones).filter(([name]) => name.includes('Finger')).map(([name, bone]) => [name, bone.quaternion.clone()]));
}

const KIND = ['body', 'head', 'opacity'];

/**
 * @param {string} url
 * @param {Record<string, THREE.Quaternion>} fingers
 * @param {number[]} levels triangles of the simpler versions
 * @returns {Promise<{ joints: number[][], height: number, rest: object, vertices: object, indices: Uint32Array[] }>} metres
 */
export async function person(url, fingers, levels) {
  const it = await open(url);
  upright(it);
  for (const [name, turn] of Object.entries(fingers)) it.bones[name]?.quaternion.copy(turn);
  it.root.updateMatrixWorld(true);
  intoRest(it);
  const middle = world(it.bones.Pelvis);
  let mesh = null;
  it.root.traverse((o) => o.isSkinnedMesh && (mesh ??= o));
  const g = mesh.geometry;
  const count = g.attributes.position.count;
  const own = mesh.skeleton.bones.map(nameOf);
  const materials = [mesh.material].flat().map((m) => KIND.findIndex((kind) => m.name.endsWith(kind)));
  const part = new Uint8Array(count);
  for (const { start, count: n, materialIndex } of g.groups) part.fill(materials[materialIndex], start, start + n);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const sum = new THREE.Matrix4();
  const one = new THREE.Matrix4();
  const found = new Map();
  const index = [];
  const vertices = { position: [], normal: [], uv: [], skin: [], share: [], part: [] };
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < count; i++) {
    const w = new Map();
    sum.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const amount = g.attributes.skinWeight.getComponent(i, k);
      if (!amount) continue;
      const b = g.attributes.skinIndex.getComponent(i, k);
      one.multiplyMatrices(mesh.skeleton.bones[b].matrixWorld, mesh.skeleton.boneInverses[b]);
      for (let e = 0; e < 16; e++) sum.elements[e] += one.elements[e] * amount;
      w.set(own[b], (w.get(own[b]) ?? 0) + amount);
    }
    v.fromBufferAttribute(g.attributes.position, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld).multiplyScalar(0.01);
    one.multiplyMatrices(mesh.bindMatrixInverse, sum).multiply(mesh.bindMatrix).premultiply(mesh.matrixWorld);
    n.fromBufferAttribute(g.attributes.normal, i).transformDirection(one);
    const uv = [g.attributes.uv.getX(i), g.attributes.uv.getY(i)];
    const key = [...v.toArray().map((x) => x.toFixed(4)), ...n.toArray().map((x) => x.toFixed(1)), ...uv.map((x) => x.toFixed(4)), part[i]].join();
    low = Math.min(low, v.y);
    high = Math.max(high, v.y);
    if (!found.has(key)) {
      found.set(key, found.size);
      vertices.position.push(v.x, v.y, v.z - middle.z * 0.01);
      vertices.normal.push(n.x, n.y, n.z);
      vertices.uv.push(...uv);
      vertices.part.push(part[i]);
      const list = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const all = list.reduce((s, x) => s + x[1], 0);
      const shares = list.map((x) => Math.round((x[1] / all) * 255));
      shares[0] += 255 - shares.reduce((a, b) => a + b, 0);
      for (let k = 0; k < 4; k++) {
        vertices.skin.push(list[k]?.[0] ?? 0);
        vertices.share.push(shares[k] ?? 0);
      }
    }
    index.push(found.get(key));
  }
  for (let i = 1; i < vertices.position.length; i += 3) vertices.position[i] -= low;
  const joints = NAMES.map((name) => world(it.bones[SOURCE[name]]).toArray().map((x, k) => x * 0.01 - (k === 1 ? low : k === 2 ? middle.z * 0.01 : 0)));
  const mesh0 = { position: Float32Array.from(vertices.position), index };
  const worth = (i) => (vertices.part[i] === 1 ? 4 : vertices.skin[i * 4] === BONES.handL || vertices.skin[i * 4] === BONES.handR ? 0.5 : 1);
  return { joints, height: high - low, rest: restOf(it), vertices, indices: [Uint32Array.from(index), ...levels.map((triangles) => simplify(mesh0, triangles, worth))] };
}

const RATE = 30;

/**
 * One clip as turns of our joints away from rest, 30 a second, each in the frame of its parent.
 * @param {string} url
 * @param {Record<string, THREE.Quaternion>} rest of a person with the same skeleton
 * @param {{ loop?: boolean, moving?: boolean, from?: number, to?: number }} how moving: one full stride, begun when the left foot
 *   lands and with the way it covers taken out
 */
export async function clip(url, rest, { loop = false, moving = false, from = 0, to = Infinity }) {
  const it = await open(url);
  upright(it);
  const [action] = it.root.animations;
  const undo = NAMES.map((n) => rest[SOURCE[n]].clone().invert());
  const leg = ['Thigh', 'Calf'].reduce((sum, a, i) => sum + world(it.bones[`L ${a}`]).distanceTo(world(it.bones[`L ${['Calf', 'Foot'][i]}`])), 0);
  const mixer = new THREE.AnimationMixer(it.root);
  mixer.clipAction(action).play();
  const end = Math.min(to, action.duration);
  const frames = Math.round((end - from) * RATE);
  const list = [];
  for (let f = 0; f <= frames; f++) {
    mixer.setTime(Math.min(action.duration - 1e-4, from + f / RATE));
    it.root.updateMatrixWorld(true);
    list.push({
      turns: NAMES.map((n, i) => turnOf(it.bones[SOURCE[n]]).multiply(undo[i])),
      hips: world(it.bones.Pelvis), left: world(it.bones['L Foot']), right: world(it.bones['R Foot']),
    });
  }
  let stride = 0;
  if (moving) {
    const way = list[frames].hips.clone().sub(list[0].hips).setY(0);
    stride = way.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(way.clone().normalize(), new THREE.Vector3(0, 0, -1));
    for (const [f, x] of list.entries()) {
      for (const p of [x.hips, x.left, x.right]) p.addScaledVector(way, -f / frames).applyQuaternion(turn);
      x.turns = x.turns.map((q) => q.premultiply(turn));
    }
  }
  const middle = new THREE.Vector3();
  if (loop) {
    // The last frame is the first one again: spread what is left between them over the clip.
    const gap = NAMES.map((_, i) => list[0].turns[i].clone().multiply(list[frames].turns[i].clone().invert()));
    const drift = list[0].hips.clone().sub(list[frames].hips);
    const none = new THREE.Quaternion();
    for (const [f, x] of list.entries()) {
      const t = f / frames;
      x.turns = x.turns.map((q, i) => none.clone().slerp(gap[i], t).multiply(q));
      x.hips.addScaledVector(drift, t);
    }
    list.pop();
    for (const x of list) middle.addScaledVector(x.hips, 1 / list.length);
  }
  if (moving) {
    let start = 0;
    list.forEach((x, f) => x.left.z - x.hips.z < list[start].left.z - list[start].hips.z && (start = f));
    list.push(...list.splice(0, start));
  }
  const ground = Math.min(...list.flatMap((x) => [x.left.y, x.right.y]));
  const parentOf = NAMES.map((name) => PARENT[name]);
  const last = [];
  const turns = [];
  const hips = [];
  for (const x of list) {
    x.turns.forEach((q, i) => {
      const local = parentOf[i] === null ? q.clone() : x.turns[BONES[parentOf[i]]].clone().invert().multiply(q);
      if (last[i] && local.dot(last[i]) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      last[i] = local;
      turns.push(...local.toArray());
    });
    // Height of the hips above the lowest ankle, against standing straight.
    hips.push((x.hips.x - (loop ? middle.x : 0)) / leg, (x.hips.y - ground - leg) / leg, (x.hips.z - (loop ? middle.z : 0)) / leg);
  }
  const lift = list.map((x) => [x.left.y - ground, x.right.y - ground]);
  return { frames: list.length, turns, hips, stride: stride / leg, speed: moving ? (stride * 0.01 * RATE) / frames : 0, leg, lift };
}
