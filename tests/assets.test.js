import { QUALITY } from '../src/config.js';
import { assetAddress } from '../src/core/assets.js';
import { createPeople } from '../src/player/character/people.js';
import { createPhotoSurfaces, PHOTO_LAYER, photoUniforms } from '../src/world/photo-surfaces.js';
import { assert } from './run.js';

const versions = async () => JSON.parse(new DOMParser().parseFromString(await (await fetch('./index.html')).text(), 'text/html').getElementById('asset-versions').textContent);

export default async function (test) {
  await test('every file in assets/ is credited, and every credited file is there', async () => {
    const credits = await (await fetch('./assets/CREDITS.md')).text();
    const files = Object.keys(await versions()).filter((name) => name.startsWith('assets/')).map((name) => name.slice(7));
    assert(files.length >= 5, 'files are listed in index.html');
    for (const file of files) assert(credits.includes(`\`${file}\``), `${file} is not in assets/CREDITS.md`);
    for (const [, file] of credits.matchAll(/^- `([^`]+)`$/gm)) assert(files.includes(file), `${file} is credited but missing`);
    assert(credits.split('ambientcg.com/view').length - 1 === Object.keys(PHOTO_LAYER).length, 'one source for each layer');
  });

  await test('the credits page names what is not our own', async () => {
    const page = new DOMParser().parseFromString(await (await fetch('./index.html')).text(), 'text/html').querySelector('[data-page="credits"]').textContent;
    for (const name of ['ambientCG', 'CC0', 'Rocketbox', 'Basis Universal', 'Three.js', 'Rapier']) assert(page.includes(name), name);
  });

  await test('each level finds its own pictures, and a phone needs none', async () => {
    const files = await versions();
    assert(QUALITY.phone.photos === null);
    for (const [level, { photos }] of Object.entries(QUALITY)) {
      if (!photos) continue;
      assert(files[`assets/surfaces/color-${photos.color}.ktx2`], `${level}: colours`);
      assert(!photos.relief || files[`assets/surfaces/relief-${photos.relief}.ktx2`], `${level}: relief`);
      assert(assetAddress(`assets/surfaces/color-${photos.color}.ktx2`).includes('?v='), 'the address has a version');
    }
  });

  /** A renderer that notes which layers of each picture were sent. */
  const watched = async () => {
    const real = globalThis.openWorld?.renderer ?? new (await import('three')).WebGLRenderer();
    const sent = new Map();
    const gone = new Set();
    const initTexture = (texture) => {
      if (!sent.has(texture)) {
        sent.set(texture, new Set());
        texture.addEventListener('dispose', () => gone.add(texture));
      }
      for (const layer of texture.layerUpdates) sent.get(texture).add(layer);
      real.initTexture(texture);
    };
    return { renderer: Object.create(real, { initTexture: { value: initTexture } }), sent, gone, whole: (texture) => sent.get(texture)?.size === texture.image.depth && !gone.has(texture) };
  };
  const until = async (ready, step = () => {}) => {
    for (const end = performance.now() + 60000; !ready();) {
      if (performance.now() > end) throw new Error('waited too long');
      step();
      await new Promise((done) => setTimeout(done, 2));
    }
  };
  const some = ({ sent }) => [...sent.values()].reduce((n, layers) => n + layers.size, 0);

  await test('changing the level or switching textures off and on while layers are being sent leaves none black', async () => {
    const before = Object.fromEntries(Object.entries(photoUniforms).map(([name, { value }]) => [name, value]));
    const { high, medium } = QUALITY;
    try {
      for (const steps of [[high, medium, high], [high, medium], [medium, high, medium], [high, null, high], [high, null, medium]]) {
        const seen = await watched();
        const photos = createPhotoSurfaces(seen.renderer);
        for (const [i, level] of steps.entries()) {
          photos.setQuality(level?.photos ?? null);
          if (i === steps.length - 1) break;
          const now = some(seen);
          if (level) await until(() => some(seen) >= now + 3 || photos.state === 'on', () => {
            assert(photos.state !== 'missing', 'the pictures could not be fetched');
            photos.update(0);
          });
        }
        await photos.settled();
        const name = steps.map((level) => level?.photos.relief ?? 'off').join(' to ');
        assert(photos.state === 'on', `${name}: ${photos.state}`);
        assert(seen.whole(photoUniforms.uPhoto.value), `${name}: ${seen.sent.get(photoUniforms.uPhoto.value)?.size} of ${photoUniforms.uPhoto.value.image.depth} colours`);
        if (steps.at(-1).photos.relief) assert(seen.whole(photoUniforms.uRelief.value), `${name}: relief`);
        photos.dispose();
        assert(seen.gone.size === seen.sent.size, `${name}: ${seen.sent.size - seen.gone.size} never freed`);
      }
    } finally {
      for (const name in before) photoUniforms[name].value = before[name];
    }
  });

  await test('a relief that could not be fetched is tried again when the level is chosen again', async () => {
    const before = Object.fromEntries(Object.entries(photoUniforms).map(([name, { value }]) => [name, value]));
    const real = globalThis.fetch;
    const seen = await watched();
    const photos = createPhotoSurfaces(seen.renderer);
    try {
      globalThis.fetch = (at, ...rest) => (String(at?.url ?? at).includes('relief-') ? Promise.reject(new TypeError('blocked')) : real(at, ...rest));
      photos.setQuality(QUALITY.high.photos);
      await until(() => photos.state === 'missing', () => photos.update(0));
      globalThis.fetch = real;
      photos.setQuality(QUALITY.high.photos);
      assert(photos.state === 'loading', `not tried again: ${photos.state}`);
      await photos.settled();
      assert(photos.state === 'on' && seen.whole(photoUniforms.uPhoto.value) && seen.whole(photoUniforms.uRelief.value), photos.state);
    } finally {
      globalThis.fetch = real;
      photos.dispose();
      for (const name in before) photoUniforms[name].value = before[name];
    }
  });

  await test('pictures of people that are dropped while being sent are freed, and a failed level can be tried again', async () => {
    const seen = await watched();
    const people = createPeople(seen.renderer);
    const { high, medium } = QUALITY;
    for (const level of [high, null, medium, high, null]) {
      people.setQuality(level?.people ?? null);
      const now = some(seen);
      if (level) await until(() => some(seen) >= now + 2, () => people.update());
    }
    assert(seen.sent.size >= 3 && seen.gone.size === seen.sent.size, `${seen.gone.size} of ${seen.sent.size} freed`);
    const real = globalThis.fetch;
    try {
      globalThis.fetch = (at, ...rest) => (String(at?.url ?? at).includes('assets/people') ? Promise.reject(new TypeError('blocked')) : real(at, ...rest));
      people.setQuality(high.people);
      await until(() => people.state === 'missing');
    } finally {
      globalThis.fetch = real;
    }
    people.setQuality(high.people);
    assert(people.state === 'loading', people.state);
    people.setQuality(null);
  });

  await test('one failed fetch of the picture decoder is not kept: the next picture can still be read', async () => {
    const { loadPicture } = await import(new URL(`../src/core/ktx.js?fresh=${performance.now()}`, import.meta.url)); // one that has fetched nothing yet
    const { renderer } = await watched();
    const real = globalThis.fetch;
    const name = `assets/surfaces/color-${QUALITY.low.photos.color}.ktx2`;
    try {
      globalThis.fetch = (at, ...rest) => (String(at?.url ?? at).includes('basis') ? Promise.reject(new TypeError('blocked')) : real(at, ...rest));
      const failed = await loadPicture(renderer, name).then(() => false, () => true);
      assert(failed, 'read without a decoder');
    } finally {
      globalThis.fetch = real;
    }
    const texture = await loadPicture(renderer, name);
    assert(texture.image.depth > 0, 'layers');
    texture.dispose();
  });

  await test('without the files the game keeps the surfaces made in code', async () => {
    const before = photoUniforms.uPhotos.value;
    const real = globalThis.fetch;
    globalThis.fetch = (at, ...rest) => (String(at?.url ?? at).includes('assets/') ? Promise.reject(new TypeError('blocked')) : real(at, ...rest));
    try {
      photoUniforms.uPhotos.value = 0;
      const photos = createPhotoSurfaces(globalThis.openWorld?.renderer ?? new (await import('three')).WebGLRenderer());
      photos.setQuality({ color: 512, relief: 0, anisotropy: 1 });
      await photos.settled();
      photoUniforms.uPhotos.value = 0; // the game around this test has pictures of its own
      photos.update(1);
      assert(photos.state === 'missing' && photoUniforms.uPhotos.value === 0, photos.state);
      photos.setQuality(null);
      assert(photos.state === 'off');
    } finally {
      globalThis.fetch = real;
      photoUniforms.uPhotos.value = before;
    }
  });
}
