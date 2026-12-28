/**
 * The effects round L compares. Each can be changed while the page runs, so a script can switch
 * one on and off in turn. What needs its own passes is in post-webgl.js.
 */
import * as THREE from 'three';
import { createContactPaint } from './contact.js';
import { createPost } from './post-webgl.js';
import { neutralStreet } from './weather.js';
import { shared } from '../../src/world/shader-kit.js';
import { installToneCurve } from '../../src/world/tone-curve.js';

/** The first choice of each is today's picture. */
export const EFFECTS = {
  shadows: { plain: 'Shadows as now', soft: 'Softer edge', cascades: 'Three cascades' },
  ao: { none: 'No contact shade', painted: 'Painted', screen: 'Screen-space' },
  reflect: { sky: 'Sky light only', street: 'Fixed street picture', screen: 'Screen reflections' },
  color: { plain: 'Plain colour', curve: 'Tone curve', film: 'Last pass, bloom' },
  aa: { 4: '4x smoothing', 2: '2x', 0: 'None', fxaa: 'FXAA', smaa: 'SMAA' },
};

/** Distances in metres. */
export const SETTINGS = {
  ao: { radius: 0.8, samples: 16, scale: 0.5 },
  reflect: { distance: 25, scale: 0.5, rough: 0.5 },
  bloom: { strength: 0.12, radius: 0.6, threshold: 1 },
  cascades: { count: 3, size: 1024, far: 70, margin: 60 },
  softRadius: 3,
};
const STREET_SIZE = 256; // pixels along one side of the cube

/** @param {ReturnType<import('./renderers.js').createTestRenderer>} test */
export function createEffects({ renderer }, scene, camera, corner, weather) {
  installToneCurve(renderer);
  const post = createPost(renderer, scene, camera, corner, weather);
  const paint = createContactPaint();
  scene.add(paint);
  const pipelines = new Map();
  const streets = new Map();
  const { water, glass, litGlass, carGlass } = corner.materials;
  const mirrors = [water, glass, litGlass, carGlass];
  let pipeline = null;

  /**
   * What a puddle sees, drawn once per weather. The game's neutral street, not a photo of this
   * corner: a photo is right from one spot only, elsewhere it shows the wrong shop.
   */
  function streetPicture() {
    if (!streets.has(weather.id)) {
      const picture = neutralStreet(weather.id);
      const pmrem = new THREE.PMREMGenerator(renderer);
      streets.set(weather.id, {
        cube: new THREE.WebGLCubeRenderTarget(STREET_SIZE).fromEquirectangularTexture(renderer, picture).texture,
        light: pmrem.fromEquirectangular(picture).texture,
      });
      pmrem.dispose();
      picture.dispose();
    }
    return streets.get(weather.id);
  }

  const effects = {
    options: Object.fromEntries(Object.entries(EFFECTS).map(([name, choices]) => [name, name === 'aa' ? '4' : Object.keys(choices)[0]])),
    /** @param {Partial<typeof effects.options>} changes */
    set(changes = {}) {
      const o = Object.assign(effects.options, changes);
      for (const name in o) if (!(o[name] in EFFECTS[name])) throw new Error(`No effect ${name}=${o[name]}`);
      const mirrored = o.reflect !== 'sky';
      post.setCascades(o.shadows === 'cascades');
      const street = mirrored ? streetPicture() : null;
      // Glass sees the sky as bright as the sky that lights everything else.
      const streetLight = weather.skyLight ? scene.environmentIntensity : 1;
      for (const m of mirrors) {
        m.envMapIntensity = streetLight;
        if (Boolean(m.envMap) !== mirrored) m.needsUpdate = true;
        m.envMap = street?.light ?? null;
      }
      for (const light of weather.casters) light.shadow.radius = o.shadows === 'plain' ? 1 : SETTINGS.softRadius;
      paint.visible = o.ao === 'painted';
      renderer.toneMapping = o.color === 'plain' ? THREE.LinearToneMapping : THREE.CustomToneMapping;
      shared.uGrade.value.set(...weather.grade);

      const parts = { aa: o.aa, ao: o.ao === 'screen', reflect: o.reflect === 'screen', film: o.color === 'film' };
      const direct = o.aa === '4' && !parts.ao && !parts.reflect && !parts.film;
      const key = JSON.stringify([parts, o.color]);
      if (!direct && !pipelines.has(key)) pipelines.set(key, post.createPipeline(parts));
      pipeline = direct ? null : pipelines.get(key);
      pipeline?.setStreet?.(street?.cube ?? null, streetLight);
    },
    resize: () => post.resize(),
    draw() {
      post.update();
      if (pipeline) pipeline.render();
      else renderer.render(scene, camera);
    },
  };
  weather.onChange = () => effects.set();
  return effects;
}
