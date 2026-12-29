import * as THREE from 'three';
import { PEOPLE } from '../../config.js';
import { WORLD } from '../../worlds/world.js';
import { assetAddress, twice } from '../../core/assets.js';
import { loadPicture, uploadLayer } from '../../core/ktx.js';
import { readPacked } from '../../core/packed.js';
import { createMotion } from './motion.js';
import { createPeopleMaterial, setPeoplePictures } from './people-material.js';
import { BONES } from './rig.js';

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function packed(name) {
  return twice(async () => {
    const answer = await fetch(assetAddress(name));
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    return readPacked(await answer.arrayBuffer());
  });
}

/**
 * The people of assets/people and their recorded movement. Nothing waits for them: whoever asked for one
 * stays as code made them until the files are there, and for good where they cannot be fetched.
 * @param {THREE.WebGLRenderer} renderer
 */
export function createPeople(renderer) {
  const figures = new Map();
  const waiting = []; // [character, id]
  const dressed = [];
  let file = null;
  let material = null;
  let queue = [];
  let sending = []; // pictures whose layers are in the queue
  let wanted = null;
  let failed = false; // then choosing the same level again tries again
  let shown = null; // the pictures in use
  let turn = 0;
  let ready = null;

  const figure = (id) => {
    if (figures.has(id)) return figures.get(id);
    const i = file.meta.people.findIndex((p) => p.id === id);
    if (i < 0) throw new Error(`No person ${id} in assets/people`);
    const { sex, joints, height } = file.meta.people[i];
    const list = (name) => file.lists[`${i}.${name}`];
    const count = list('part').length;
    const position = Float32Array.from(list('position'), (v) => v / 16000);
    const attributes = {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(list('normal'), 3, true),
      uv: new THREE.BufferAttribute(list('uv'), 2, true),
      skinIndex: new THREE.BufferAttribute(list('skin'), 4),
      skinWeight: new THREE.BufferAttribute(list('share'), 4, true),
      layer: new THREE.BufferAttribute(Float32Array.from({ length: count }, (_, k) => i * 3 + list('part')[k]), 1),
    };
    const geometries = Array.from({ length: file.meta.levels }, (_, level) => {
      const geometry = new THREE.BufferGeometry();
      for (const name in attributes) geometry.setAttribute(name, attributes[name]);
      geometry.setIndex(new THREE.BufferAttribute(list(`index.${level}`), 1));
      return geometry;
    });
    const [hips, thigh, shin, foot] = [BONES.hips, BONES.thighL, BONES.shinL, BONES.footL].map((b) => joints[b]);
    const made = { id, sex, joints, height, geometries, material, leg: distance(thigh, shin) + distance(shin, foot), hips: hips[1], motion: people.motion };
    figures.set(id, made);
    return made;
  };

  const tints = new Map();
  const tinted = (color) => {
    if (!tints.has(color)) tints.set(color, createPeopleMaterial(new THREE.Color(...color)));
    return tints.get(color);
  };

  const people = {
    /** 'off', 'loading', 'on' or 'missing' */
    state: 'off',
    motion: null,
    /** @param {{ color: number, relief: number } | null} spec of the level */
    setQuality(spec) {
      const key = spec ? `${spec.color}-${spec.relief}` : null;
      if (key === wanted && !failed) return;
      wanted = key;
      failed = false;
      const mine = ++turn;
      queue = [];
      for (const picture of sending.splice(0)) picture.dispose(); // half sent, and nobody shows them
      if (!spec) {
        this.state = 'off';
        for (const [character] of dressed) character.wear(null);
        waiting.push(...dressed.splice(0));
        return;
      }
      if (this.state !== 'on') this.state = 'loading';
      const names = [`assets/people/color-${spec.color}.ktx2`, ...(spec.relief ? [`assets/people/relief-${spec.relief}.ktx2`] : [])];
      ready = Promise.all([
        file ?? packed('assets/people/people.bin'),
        this.motion ?? packed('assets/people/motion.bin').then(createMotion),
        Promise.allSettled(names.map((name) => loadPicture(renderer, name))).then((all) => {
          const failed = all.find((one) => one.status === 'rejected');
          if (!failed) return all.map((one) => one.value);
          for (const one of all) one.value?.dispose();
          throw failed.reason;
        }),
      ]).then(([mesh, motion, pictures]) => {
        if (mine !== turn) {
          for (const picture of pictures) picture.dispose();
          return;
        }
        file = mesh;
        this.motion = motion;
        sending = pictures;
        for (const picture of pictures) {
          picture.anisotropy = 4;
          for (let layer = 0; layer < picture.image.depth; layer++) queue.push(() => uploadLayer(renderer, picture, layer));
        }
        queue.push(() => {
          setPeoplePictures(pictures);
          sending = [];
          for (const old of shown ?? []) old.dispose();
          shown = pictures;
          material ??= createPeopleMaterial();
          this.state = 'on';
        });
      }).catch((error) => {
        if (mine !== turn) return;
        console.info('People stay as they are made in code:', error?.message ?? error);
        failed = true;
        if (this.state !== 'on') this.state = 'missing';
      });
    },
    /** Give a character the body of a person, now or once it is there. tint: one of a few lists of three numbers, times the clothes. */
    dress(character, id, tint = null) {
      waiting.push([character, id, tint]);
    },
    /** At most one thing a frame. */
    update() {
      if (queue.length) queue.shift()();
      else if (this.state === 'on' && waiting.length) {
        const next = waiting.shift();
        const body = figure(next[1]);
        next[0].wear(next[2] ? { ...body, material: tinted(next[2]) } : body);
        dressed.push(next);
      }
    },
    /** Benchmarks, tests and pictures wait for this. */
    async settled() {
      await ready;
      while (queue.length || (this.state === 'on' && waiting.length)) {
        this.update();
        await new Promise((done) => setTimeout(done, 4));
      }
    },
    player: PEOPLE.player,
    others: WORLD.inhabitants,
  };
  return people;
}
