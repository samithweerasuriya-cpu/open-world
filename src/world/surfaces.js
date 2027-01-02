import { ISLAND_YARDS } from './island.js';
import { ISLAND_GLSL } from './sea-waves.js';
import * as THREE from 'three';
import { CITY_LIGHTS, FADE_OUT, PHOTO_SURFACES, SEA_LEVEL, VERGE } from '../config.js';
import { createBrickTexture, createDecalAtlas, createFoliageTexture, createShopAtlas, LEAF_EDGE, SHOP_UNITS } from './atlases.js';
import { PHOTO_LAYER, photoUniforms } from './photo-surfaces.js';
import { yardAreas } from './plan-harbour.js';
import { OPEN_SHOPS } from './shop-fronts.js';
import { createGrainTexture, createNoiseTexture, extend, shared } from './shader-kit.js';

/** `surface` attribute on ground geometry. */
export const GROUND = { asphalt: 0, pavement: 1, terrain: 2, grass: 3, deckAcrossZ: 4, deckAcrossX: 5, kerb: 6 };
/** `facade.x` attribute on wall geometry. */
export const FACADE = { brick: 0, concrete: 1, glazed: 2, shop: 3, corrugated: 4 };

/**
 * Soft leaves put their coverage in alpha, where it would let the page show through and, on ultra, count
 * as a mirror. Added to what is there, alpha stays full.
 */
const KEEP_ALPHA = {
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
};

/**
 * World materials. Detail comes from shaders and shared textures, so it costs no geometry:
 * DETAIL 2 shows rooms behind windows from further away, 1 keeps near rooms, frames, blinds and
 * grime, 0 is the cheapest.
 * @param {boolean} smoothed the page itself has several samples a pixel
 * @param {boolean} physical walls and ground shine by how rough their photo is
 */
export function createMaterials(plan, smoothed = false, physical = false) {
  shared.uNoise.value = createNoiseTexture();
  shared.uGrain.value = createGrainTexture();
  const lambert = (options) => new THREE.MeshLambertMaterial({ vertexColors: true, ...options });
  const photographed = (options) => (physical ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...options }) : lambert(options));
  const decalMap = createDecalAtlas();
  const foliageMap = createFoliageTexture();
  const { shops, shopMask } = createShopAtlas();
  const ranges = { mid: { value: 120 }, near: { value: 45 }, fine: { value: 40 } }; // metres at which details are gone
  const materials = {
    plain: extend(lambert(), PLAIN),
    ...Object.fromEntries(Object.entries(ranges).map(([name, range]) => [name, extend(lambert(), dissolving(range))])),
    lettering: extend(lambert({ map: decalMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), {
      ...SIGNS,
      key: 'lettering',
      uniforms: { ...SIGNS.uniforms, uRange: ranges.mid },
      fragmentHead: `${SIGNS.fragmentHead}uniform float uRange;\n`,
      color: `${SIGNS.color} diffuseColor.a *= 1.0 - smoothstep(uRange * ${FADE_OUT.details.toFixed(2)}, uRange, distance(vWorld, cameraPosition));`,
    }),
    walls: extend(photographed(), {
      ...WALLS,
      uniforms: { ...photoUniforms, uBrick: { value: createBrickTexture() }, uShops: { value: shops }, uShopMask: { value: shopMask } },
    }),
    ground: extend(photographed(), { ...SOIL, uniforms: groundUniforms(plan) }),
    // Offsets settle depth ties between dirt, tarmac and paint at long range.
    terrain: extend(photographed({ polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }), { ...SOIL, uniforms: groundUniforms(plan) }),
    markings: extend(lambert({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MARKINGS),
    poles: extend(lambert(), POLES),
    decals: extend(lambert({ map: decalMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), SIGNS),
    wire: extend(lambert({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), WIRE),
    foliage: extend(lambert({ map: foliageMap, alphaTest: LEAF_EDGE, side: THREE.DoubleSide, ...KEEP_ALPHA }), { ...FOLIAGE, uniforms: { ...photoUniforms, uTreeChange: { value: TREE_CHANGE } } }),
    signals: extend(lambert(), SIGNALS),
  };
  materials.terrain.defines = { ...materials.terrain.defines, TERRAIN: '' };
  return {
    ...materials,
    ranges,
    setDetail(level, mirrors = false, photos = null) {
      for (const material of Object.values(materials)) {
        material.defines = { ...material.defines, DETAIL: level, PHOTO: photos ? (photos.relief ? 2 : 1) : 0 };
        if (mirrors) material.defines.MIRRORS = '';
        else delete material.defines.MIRRORS;
        material.needsUpdate = true;
      }
      // Soft leaf edges, through the samples of a pixel. With one sample they would only grow.
      materials.foliage.alphaToCoverage = smoothed || mirrors;
    },
  };
}

const groundUniforms = (plan) => {
  const { cityRect, outerRects } = plan.network;
  const middle = ({ x0, x1, z0, z1 }) => new THREE.Vector4((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2);
  return {
    ...photoUniforms,
    uShoreX: { value: cityRect.x0 - 14 },
    uSeaLevel: { value: SEA_LEVEL },
    uCityEnd: { value: cityRect.x1 },
    uRoads: { value: outerRects.map(middle) },
    uYards: { value: yardAreas(plan.network).map(middle) },
  };
};

/** Street furniture shrinks away before props.js leaves it out. 0, as where nothing sets it, keeps a thing as it is. */
const VANISH = {
  vertexHead: '#ifdef USE_INSTANCING\nattribute float vanish;\n#endif\n',
  vertexBody: `
    #ifdef USE_INSTANCING
      if (vanish > 0.0) transformed *= 1.0 - smoothstep(vanish * ${FADE_OUT.props.toFixed(2)}, vanish, distance(instanceMatrix[3].xz, cameraPosition.xz));
    #endif
  `,
};

/** Painted metal, wood and stone: faint grime so flat colours do not look plastic. */
const PLAIN = {
  key: 'plain',
  ...VANISH,
  color: `
    vec3 a = abs(vWorldNormal);
    vec2 q = a.y > 0.6 ? vWorld.xz : a.x > a.z ? vWorld.zy : vWorld.xy;
    float dirt = texture2D(uNoise, q * vec2(0.31, 0.12)).g;
    float grit = texture2D(uGrain, q * 1.1).g;
    diffuseColor.rgb *= 0.78 + 0.26 * dirt + 0.14 * (grit - 0.5);
  `,
};

/** Lamp posts and signals that block the view: x, z and how far gone. Set by props.fadePoles. */
export const FADED_POLES = Array.from({ length: 4 }, () => new THREE.Vector4());
const fadeHead = `
  uniform vec4 uFaded[4];
  varying float vGone;
  float goneAt(vec2 p, float reach) {
    float gone = 0.0;
    for (int i = 0; i < 4; i++) if (distance(p, uFaded[i].xy) < reach) gone = max(gone, uFaded[i].z);
    return gone;
  }
`;
const poleFade = {
  uniforms: { uFaded: { value: FADED_POLES } },
  vertexHead: `${VANISH.vertexHead}${fadeHead}`,
  vertexBody: `${VANISH.vertexBody}
    #ifdef USE_INSTANCING
      vGone = goneAt(instanceMatrix[3].xz, 0.05);
    #endif
  `,
  fragmentHead: 'varying float vGone;\n',
};
const DITHER = 'if (vGone > 0.01 && vGone > fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))))) discard;';
/** Details of buildings dissolve towards the distance at which world.js hides them, so that nothing pops up. */
const dissolving = (range) => ({
  ...PLAIN,
  key: 'dissolving',
  uniforms: { uRange: range },
  fragmentHead: 'uniform float uRange;\n',
  color: `float vGone = smoothstep(uRange * ${FADE_OUT.details.toFixed(2)}, uRange, distance(vWorld, cameraPosition)); ${DITHER} ${PLAIN.color}`,
});
const POLES = { ...PLAIN, ...poleFade, key: 'poles', color: `${DITHER} ${PLAIN.color}` };
/** Decals stay plain; street signs go with the pole they hang on. */
const SIGNS = {
  key: 'decals',
  ...poleFade,
  vertexBody: 'vGone = position.y > 2.0 ? goneAt((modelMatrix * vec4(position, 1.0)).xz, 1.0) : 0.0;',
  color: 'diffuseColor.a *= 1.0 - vGone;',
};

/** Numbers of photo-surfaces.js for the shaders below. */
const PHOTO_NUMBERS = `
  ${Object.entries(PHOTO_LAYER).map(([name, layer]) => `#define LAYER_${name.toUpperCase()} ${layer}`).join('\n  ')}
  #define STRENGTH_GROUND ${PHOTO_SURFACES.strength.ground.toFixed(2)}
  #define STRENGTH_WALL ${PHOTO_SURFACES.strength.wall.toFixed(2)}
  #define WALL_CONTRAST ${PHOTO_SURFACES.strength.brick.toFixed(2)}
  #define BRICK_SIZE vec2(${PHOTO_SURFACES.bricks.map((v) => (1 / v).toFixed(4)).join(', ')})
`;

/** Homes, stores and offices on the ground floor have rooms without shelves. */
const UNITS_THAT_SELL = [...OPEN_SHOPS].map((name) => `unit == ${SHOP_UNITS[name].toFixed(1)}`).join(' || ');

const WALLS = {
  key: 'walls',
  vertexHead: `
    attribute vec2 wallUv;
    attribute vec4 facade;
    varying vec2 vWall;
    varying vec4 vFacade;
  `,
  vertexBody: 'vWall = wallUv; vFacade = facade;',
  fragmentHead: `${PHOTO_NUMBERS}
    varying vec2 vWall;
    varying vec4 vFacade;
    uniform sampler2D uBrick, uShops, uShopMask;
    float boxMask(vec2 p, vec2 lo, vec2 hi, vec2 w) {
      vec2 a = smoothstep(lo - w, lo + w, p) - smoothstep(hi - w, hi + w, p);
      return a.x * a.y;
    }
    float band(float v, float lo, float hi, float w) {
      return smoothstep(lo - w, lo + w, v) - smoothstep(hi - w, hi + w, v);
    }
    float below(float edge, float v, float w) { return 1.0 - smoothstep(edge - w, edge + w, v); }
    #if PHOTO > 0
      /** Photographed brickwork, two kinds. tint: of the building, which picks one; share: how much of it is brick. */
      vec3 bricks(vec2 m, vec3 tint, float dist, float share) {
        bool old = fract(tint.r * 23.0 + tint.g * 41.0) > 0.5;
        vec2 at = m * (old ? vec2(TILE_OLD) : BRICK_SIZE);
        int layer = old ? LAYER_OLDBRICKS : LAYER_BRICKS;
        #if PHOTO > 1
          float close = reliefShare(dist) * share;
          if (close > 0.0) photoBump = reliefAt(at, layer) * close * STRENGTH_WALL;
        #endif
        return mix(vec3(1.0), photo(at, layer), WALL_CONTRAST); // calmer than the photo: brick is a quiet surface from across the street
      }
    #endif
    /**
     * Look into a box room behind the glass. at: metres inside the opening; ray: into the wall;
     * pixel: metres of glass one pixel covers.
     */
    vec3 room(vec2 at, vec2 size, float depth, vec3 ray, float id, float lit, float shelves, vec2 pixel, float dist) {
      vec2 far = vec2(ray.x > 0.0 ? size.x : 0.0, ray.y > 0.0 ? size.y : 0.0);
      vec2 safe = vec2(ray.x > 0.0 ? max(ray.x, 1e-4) : min(ray.x, -1e-4), ray.y > 0.0 ? max(ray.y, 1e-4) : min(ray.y, -1e-4));
      vec2 side = (far - at) / safe;
      float back = depth / ray.z;
      float t = min(back, min(side.x, side.y));
      vec3 hit = vec3(at, 0.0) + ray * t;
      pixel *= 0.7 * (1.0 + t / dist);
      vec3 paint = mix(vec3(0.42, 0.37, 0.3), vec3(0.33, 0.38, 0.39), hash1(vec2(id, 3.0)));
      vec3 c;
      if (t == side.y) {
        c = ray.y > 0.0 ? paint * 1.25 : vec3(0.2, 0.16, 0.12);
        if (ray.y > 0.0) c += vec3(0.9, 0.85, 0.7) * lit * below(0.12, abs(fract(hit.z * 0.55) - 0.5), 0.55 * pixel.y * ray.z / safe.y) * below(0.32, abs(hit.x / size.x - 0.5), pixel.x / size.x);
      } else {
        float along = t == back ? hit.x : hit.z + 7.0;
        c = paint * (t == back ? 1.0 : 0.72);
        // Four kinds of stock: boxes, bottles, clothes on a rail, and a few large things.
        float kind = floor(hash1(vec2(id, 5.0)) * 4.0);
        vec2 cells = kind < 0.5 ? vec2(4.6, 2.3) : kind < 1.5 ? vec2(9.5, 2.0) : kind < 2.5 ? vec2(6.5, 0.62) : vec2(1.5, 1.25);
        float row = floor(hit.y * cells.y);
        float stretch = cells.x * (0.75 + 0.5 * hash1(vec2(row + 2.0, id)));
        float u = along * stretch;
        vec2 w = pixel * vec2(stretch * (t == back ? 1.0 : ray.z / abs(safe.x)), cells.y);
        float blur = smoothstep(0.35, 0.8, max(w.x, w.y)); // finer than a pixel: the average of a full shelf
        vec2 f = vec2(abs(fract(u) - 0.5), fract(hit.y * cells.y));
        float goods = hash1(vec2(floor(u), row) + id * 17.0);
        float tall = 0.4 + 0.5 * fract(goods * 11.0);
        bool bottles = kind < 1.5 && kind > 0.5, clothes = kind > 1.5 && kind < 2.5;
        float shape = below(bottles ? mix(0.14, 0.36, below(tall * 0.68, f.y, w.y)) : 0.44, f.x, w.x);
        shape *= clothes ? below(0.95, f.y, w.y) - below(1.0 - tall, f.y, w.y) : below(tall, f.y, w.y) - below(0.09, f.y, w.y);
        shape = clamp(shape, 0.0, 1.0) * step(0.22, goods);
        float stock = shelves * below(2.1, hit.y, pixel.y) * mix(shape, bottles ? 0.25 : 0.39, blur);
        vec3 house = 0.12 + 0.34 * vec3(hash1(vec2(id, 11.0)), hash1(vec2(id, 12.0)), hash1(vec2(id, 13.0)));
        vec3 own = vec3(0.12 + 0.36 * goods, 0.12 + 0.3 * fract(goods * 7.0), 0.1 + 0.26 * fract(goods * 13.0));
        own = mix(own, vec3(0.34, 0.27, 0.23), blur);
        c = mix(c, vec3(0.1, 0.08, 0.06), shelves * below(2.15, hit.y, pixel.y) * mix(below(0.08, f.y, w.y), 0.08, blur) * 0.7);
        c = mix(c, mix(own, house * mix(0.6 + 0.8 * fract(goods * 5.0), 1.0, blur), 0.35 + 0.5 * hash1(vec2(id, 14.0))), stock * 0.9);
        // A picture, a wardrobe or nothing.
        float item = hash1(vec2(id, 9.0));
        if (shelves < 0.5) c = mix(c, vec3(0.13, 0.11, 0.1), step(0.45, item) * band(along / size.x, 0.2 + 0.4 * fract(item * 9.0), 0.5 + 0.4 * fract(item * 9.0), max(0.004, pixel.x / size.x)) * below(1.1 + item, hit.y, pixel.y));
      }
      if (shelves > 0.5) {
        // A counter behind the glass, with things on it.
        float near = 0.75 / ray.z;
        vec2 on = at + ray.xy * near;
        float item = hash1(vec2(floor(on.x * 3.2), id));
        float height = 0.92 + (item > 0.3 ? 0.1 + 0.22 * fract(item * 9.0) : 0.0) * below(0.4, abs(fract(on.x * 3.2) - 0.5), 3.2 * pixel.x);
        float counter = step(near, t) * below(height, on.y, pixel.y);
        vec3 wares = 0.1 + 0.34 * vec3(item, fract(item * 7.0), fract(item * 13.0) * 0.8);
        c = mix(c, on.y > 0.92 ? wares : on.y > 0.86 ? vec3(0.3, 0.27, 0.22) : vec3(0.13, 0.115, 0.1), counter);
        hit.z = mix(hit.z, 0.75, counter);
      }
      float glow = mix(0.17 * uDaylight * (1.0 - 0.65 * hit.z / depth) * (1.0 - 0.8 * uNight), 0.85, lit);
      return c * glow * mix(vec3(1.0), mix(vec3(1.0, 0.88, 0.7), vec3(0.92, 0.52, 0.2), uNight), lit);
    }
  `,
  color: `
    float style = vFacade.x;
    vec3 tint = diffuseColor.rgb;
    vec3 toCamera = cameraPosition - vWorld;
    float dist = length(toCamera);
    vec3 view = -toCamera / dist;
    vec3 n = normalize(vWorldNormal);
    vec3 t = normalize(cross(vec3(0.0, 1.0, 0.0), n) + vec3(1e-5, 0.0, 0.0));
    vec3 ray = vec3(dot(view, t), view.y, max(0.12, -dot(view, n)));
    vec2 slope = ray.xy / ray.z;
    float facing = clamp(-dot(view, n), 0.0, 1.0);
    float fresnel = 0.07 + 0.93 * pow(1.0 - facing, 4.0);
    vec2 along = vec2(dot(vWorld, t), vWorld.y);
    vec3 soot = texture2D(uNoise, along * vec2(0.045, 0.028)).rgb;
    // Metres in a pixel decide how soft patterns are drawn: nothing changes up close.
    vec2 pixel = fwidth(along);
    float soft = smoothstep(0.012, 0.045, max(pixel.x, pixel.y));
    float runs = texture2D(uNoise, along * vec2(0.55, 0.022), 1.5 * soft).g;
    vec3 wall = tint;
    vec3 glow = vec3(0.0);

    if (style > 3.5) {
      // Corrugated steel: container sides, sheds and shutters.
      vec2 w = fwidth(vWall);
      float rib = sin(vWall.x * 22.0) * smoothstep(0.35, 0.05, w.x * 3.5);
      wall *= 0.86 + 0.2 * rib;
      vec2 edge = min(vWall, vFacade.zw - vWall);
      wall *= mix(0.62, 1.0, smoothstep(0.05, 0.12, min(edge.x, edge.y)));
      float rust = smoothstep(0.58, 0.78, texture2D(uNoise, vWall * vec2(0.21, 0.13) + vFacade.y * 7.0).g + 0.12 * runs);
      vec3 rusty = vec3(0.17, 0.085, 0.045);
      #if PHOTO > 0
        rusty *= mix(vec3(1.0), photo(vWall * TILE_RUST, LAYER_RUST), uPhotos);
      #endif
      wall = mix(wall, rusty, rust * 0.75);
      wall *= 0.75 + 0.4 * soot.r;
    } else if (style > 2.5) {
      float unit = floor(vFacade.y + 0.001);
      float seed = fract(vFacade.y);
      vec2 f = clamp(vWall, 0.004, 0.996);
      vec2 at = (vec2(mod(unit, 4.0), 3.0 - floor(unit / 4.0)) + f) * 0.25;
      vec3 base = texture2D(uShops, at, 0.9 * soft).rgb;
      vec3 mask = texture2D(uShopMask, at, 0.9 * soft).rgb;
      #if PHOTO > 0
        // The bricks around doors and windows get the photo of the storeys above.
        if (mask.b > 0.02) base = mix(base, vec3(0.6, 0.57, 0.545) * bricks(vec2(f.x * vFacade.z, f.y * 3.5), tint, dist, mask.b), uPhotos * mask.b);
      #endif
      base *= mix(vec3(0.9 + 0.2 * seed), mix(tint, vec3(dot(tint, vec3(0.333))) * vec3(1.06, 1.0, 0.95), 0.32) * 1.2, mask.b); // as calm as the brick above
      wall = base * (0.78 + 0.35 * soot.r) * (1.0 - mask.r);
      bool sells = ${UNITS_THAT_SELL};
      // Every shop decides for itself, and at home every window. By night fewer lights are on there than in a shop.
      bool home = unit == ${SHOP_UNITS.barred.toFixed(1)} || unit == ${SHOP_UNITS.stoop.toFixed(1)};
      bool doorway = unit == ${SHOP_UNITS.stoop.toFixed(1)} && abs(f.x - 0.5) < 0.2;
      float own = hash1(vec2(floor(seed * 500.0 + 0.5), unit + (home ? 20.0 * step(0.5, f.x) : 0.0)));
      float open = step(mix(0.22, sells ? 0.22 : 0.62, uNight), own);
      #if DETAIL > 0
        vec2 size = vec2(vFacade.z, 3.5);
        vec3 inside = vec3(0.05) * (1.0 - 0.8 * uNight);
        if (mask.r > 0.02 && dist < 80.0) inside = room(f * size, size, 5.5, ray, seed * 91.0, open, step(0.2, seed) * float(sells), pixel, dist);
        inside = mix(inside, mix(vec3(0.16, 0.15, 0.13), vec3(0.24, 0.14, 0.055), uNight) * (0.5 * (1.0 - uNight) + open), smoothstep(50.0, 80.0, dist));
      #else
        vec3 inside = mix(vec3(0.09, 0.085, 0.075), vec3(0.15, 0.085, 0.03), uNight) * (0.6 * (1.0 - uNight) + open * (1.0 + uNight));
      #endif
      if (doorway) inside = mix(inside, vec3(0.2, 0.1, 0.03) * (0.6 + 0.8 * f.y), uNight); // the light in the hall
      #if DETAIL > 0
        if (home && !doorway && uNight > 0.0) {
          float up = (f.y - 0.336) / 0.371;
          float power = fract(own * 77.0);
          float slats = 0.8 + 0.15 * sin(up * 110.0) * smoothstep(0.018, 0.008, fwidth(up));
          vec3 cloth = vec3(0.42, 0.18, 0.034) * (0.1 + open * (0.45 + 0.5 * power) * (1.25 - 1.1 * (up - 0.55) * (up - 0.55)));
          float down = step(0.25, fract(own * 23.0)) * smoothstep(-0.02, 0.02, up - 0.6 * fract(own * 41.0));
          inside = mix(inside * mix(1.0, 0.6 + 0.6 * power, open), cloth * slats, 0.92 * down * uNight);
        }
      #endif
      float gloss = clamp(fresnel * 0.9 + 0.05, 0.0, 1.0);
      glow = mix(inside, envColor(reflect(view, n)) * uDaylight, gloss) * mask.r;
      MIRROR(gloss * mask.r)
      glow += base * mask.g * (0.35 + 0.65 * open);
      if (uNight > 0.0 && unit == ${SHOP_UNITS.stoop.toFixed(1)}) {
        // The lamp over the door shines down on the door and the stone around it.
        vec2 off = (f - vec2(0.5, 0.74)) * vec2(vFacade.z, 3.5);
        float shine = pow(1.0 + dot(off, off) * 1.1, -1.5) * smoothstep(0.35, -0.05, off.y);
        glow += wall * vec3(${CITY_LIGHTS.door.light.map((v) => v.toFixed(2)).join(', ')}) * shine * uNight;
      }
    } else {
      vec2 size = vFacade.zw;
      vec2 cell = floor(vWall);
      vec2 f = vWall - cell;
      vec2 m = vWall * size;
      // Far edges are drawn wider than a pixel, or they flicker while the camera moves (tests/shimmer.js).
      vec2 across = fwidth(vWall);
      vec2 w = max(across * (0.7 + 0.6 * soft), vec2(0.0008));
      float far = smoothstep(0.16, 0.45, max(across.x, across.y) * (0.7 + 0.35 * soft));
      float id = hash1(cell + vFacade.y * 97.0);
      // The same openings as WINDOWS in building-mesh.js, which puts real sills under them.
      vec2 lo = style < 0.5 ? vec2(0.27, 0.22) : style < 1.5 ? vec2(0.12, 0.29) : vec2(0.09, 0.25);
      vec2 hi = style < 0.5 ? vec2(0.73, 0.82) : style < 1.5 ? vec2(0.88, 0.84) : vec2(0.91, 0.86);
      float inset = style < 0.5 ? 0.2 : 0.34;

      if (style < 0.5) {
        wall = mix(wall, vec3(dot(wall, vec3(0.333))) * vec3(1.06, 1.0, 0.95), 0.32);
        vec3 brick = texture2D(uBrick, m * 0.5, soft).rgb;
        vec3 look = mix(brick * 1.12, vec3(0.86), smoothstep(60.0, 160.0, dist));
        #if PHOTO > 0
          look = mix(look, 0.9 * bricks(m, tint, dist, 1.0), uPhotos);
        #endif
        wall *= look;
        wall *= 0.93 + 0.14 * texture2D(uNoise, m * 0.13).b;
        vec3 stone = vec3(0.49, 0.47, 0.42) * (0.88 + 0.24 * soot.g);
        float ledge = boxMask(f, vec2(0.23, 0.165), vec2(0.77, 0.22), w) + boxMask(f, vec2(0.235, 0.82), vec2(0.765, 0.9), w);
        // Finer than a pixel, a pattern gives way to its average share, here and below.
        wall = mix(wall, stone, mix(clamp(ledge, 0.0, 1.0), 0.072, far));
        wall *= 1.0 - 0.5 * mix(boxMask(f, vec2(0.23, 0.13), vec2(0.77, 0.165), w * 2.0), 0.019, far);
      } else {
        float grit = texture2D(uGrain, m * 0.45, soft).r * 0.5 + texture2D(uGrain, m * 0.21, soft).g * 0.5;
        vec3 look = vec3(0.8 + 0.3 * grit);
        #if PHOTO > 0
          vec2 at = m * TILE_CONCRETE;
          look = mix(look, 0.95 * photoWide(at, LAYER_CONCRETE, dist), uPhotos);
          #if PHOTO > 1
            float share = reliefShare(dist);
            if (share > 0.0) photoBump = reliefAt(at, LAYER_CONCRETE) * share * STRENGTH_WALL;
          #endif
        #endif
        wall *= look * vec3(1.07, 1.01, 0.92); // warm enough to stay stone under a grey sky
        float joint = band(abs(f.x - 0.5), 0.494, 0.51, w.x) + band(f.y, 0.0, 0.018, w.y) + band(f.y, 0.2, 0.212, w.y) * 0.6;
        wall *= 1.0 - 0.45 * mix(clamp(joint, 0.0, 1.0), 0.037, far);
      }
      // Rain streaks under openings, soot in broad patches.
      float under = band(f.x, lo.x - 0.03, hi.x + 0.03, max(0.03, w.x)) * smoothstep(0.0, lo.y, f.y) * below(lo.y, f.y, w.y);
      wall *= 1.0 - (0.08 + 0.34 * under) * smoothstep(0.42, 0.8, runs + 0.03 * soft) * (1.0 - far * 0.6);
      wall *= 0.85 + 0.22 * soot.r;

      float hole = mix(boxMask(f, lo, hi, w), (hi.x - lo.x) * (hi.y - lo.y), far);
      if (hole > 0.003) {
        // Step back to the glass so the opening has real-looking depth.
        vec2 deep = f + slope * inset / size * (1.0 - far);
        float onGlass = mix(boxMask(deep, lo, hi, w), 1.0, far);
        // Light falls on the sill, hardly any under the lintel.
        vec3 reveal = wall * mix(mix(0.74, 0.44, smoothstep(lo.y - w.y, lo.y + w.y, deep.y)), 0.24, smoothstep(hi.y - w.y, hi.y + w.y, deep.y));
        vec2 g = clamp((deep - lo) / (hi - lo), 0.0, 1.0);
        vec2 gw = w / (hi - lo);
        vec2 trim = 0.05 / ((hi - lo) * size);
        float frame = 1.0 - boxMask(g, trim * 1.3, 1.0 - trim * 1.3, gw);
        if (style < 0.5) frame += band(g.y, 0.5 - trim.y, 0.5 + trim.y, gw.y);
        else frame += band(abs(g.x - 0.5), -1.0, trim.x * 0.8, gw.x);
        frame = clamp(frame, 0.0, 1.0) * (1.0 - far);
        vec3 frameColor = style < 0.5 ? mix(vec3(0.36, 0.35, 0.32), vec3(0.1, 0.13, 0.12), step(0.55, fract(vFacade.y * 13.0))) : vec3(0.13, 0.14, 0.145);

        float lit = step(1.0 - uWindows, id);
        vec3 dark = vec3(0.03, 0.034, 0.036) * (1.0 - 0.8 * uNight);
        vec3 lamp = mix(vec3(0.22, 0.18, 0.12), vec3(0.32, 0.135, 0.026), uNight);
        // Some rooms have one small lamp, some every light on; now and then a whiter one.
        float power = fract(id * 77.0);
        power = mix(1.0, 0.42 + 1.74 * power * power, uNight);
        vec3 bright = mix(lamp, vec3(0.3, 0.19, 0.085), uNight * step(0.72, fract(id * 131.0))) * power;
        vec3 inside = mix(dark, bright, lit);
        vec3 typical = mix(dark, lamp, uWindows); // every window at once
        #if DETAIL > 0
          #if DETAIL > 1
            #define ROOMS vec2(35.0, 55.0)
          #else
            #define ROOMS vec2(20.0, 30.0)
          #endif
          if (dist < ROOMS.y) {
            vec3 deepRoom = room(clamp((g * (hi - lo) + lo) * size, vec2(0.0), size), size, 4.2, ray, id * 53.0, lit, 0.0, pixel, dist);
            inside = mix(deepRoom, inside, smoothstep(ROOMS.x, ROOMS.y, dist));
          }
        #endif
        #if DETAIL > 0
          float kind = fract(id * 23.0);
          // In the evening more blinds are down, and further.
          float drop = mix(0.25, 0.5, uNight) + mix(0.75, 0.5, uNight) * fract(id * 41.0);
          float slats = 0.8 + (0.2 - 0.05 * uNight) * sin(g.y * 150.0) * smoothstep(0.013, 0.0055, gw.y);
          vec3 cloth = mix(vec3(0.34, 0.32, 0.27), vec3(0.24, 0.17, 0.14), step(0.8, kind)) * (0.55 + 0.7 * lit) * mix(vec3(1.0), vec3(1.0, 0.44, 0.1), lit * uNight); // a lamp behind a blind
          float shade = kind < 0.38 + 0.3 * uNight ? (1.0 - below(1.0 - drop, g.y, gw.y)) * slats
            : step(0.7, kind) * (1.0 - below(0.3 - 0.07 * g.y * g.y, abs(g.x - 0.5), gw.x)) * (0.75 + 0.25 * sin(g.x * 70.0) * smoothstep(0.028, 0.012, gw.x));
          vec2 spot = g - vec2(0.3 + 0.4 * fract(id * 19.0), 0.6);
          float behind = mix(1.0, 0.1 + lit * (0.4 + 0.45 * power) * (1.3 - 1.5 * dot(spot, spot)), uNight); // at night only a lamp in the room lights a blind, most where it stands
          inside = mix(inside, cloth * uDaylight * behind, clamp(shade, 0.0, 1.0) * 0.9);
          typical = mix(typical, vec3(0.202, 0.182, 0.154) * uDaylight * mix(1.0, 0.12 + 0.75 * uWindows, uNight), 0.26);
        #endif
        inside = mix(inside, typical, far);
        // Each pane leans a little differently, so reflections break up like old glass.
        vec3 lean = normalize(n + (t * (id - 0.5) * 0.05 + vec3(0.0, (fract(id * 7.0) - 0.5) * 0.07, 0.0)) * (1.0 - far));
        float gloss = clamp(fresnel + 0.1, 0.0, 1.0);
        vec3 pane = mix(inside, envColor(reflect(view, lean)) * uDaylight, gloss);
        pane *= 0.72 + 0.28 * smoothstep(1.02, 0.8, g.y);
        #if DETAIL > 0
          // A pane that leans just so throws the low sun back.
          if (uGlint > 0.0) pane += uSunColor * uGlint * 2.6 * pow(max(dot(reflect(view, lean), uSunDir), 0.0), 700.0);
        #endif
        float glass = hole * onGlass * (1.0 - frame);
        wall = mix(wall, mix(reveal, frameColor, onGlass), hole);
        wall *= 1.0 - glass;
        photoBump *= 1.0 - hole;
        glow = pane * glass;
        MIRROR(gloss * (0.72 + 0.28 * smoothstep(1.02, 0.8, g.y)) * glass)
      }
    }
    photoBump = t * photoBump.x + vec3(0.0, photoBump.y, 0.0);
    // Years of rain and traffic: brown runs, more of them the nearer the street, and a dark foot with a ragged edge. Shop fronts are painted now and then.
    float low = smoothstep(11.0, 1.0, vWorld.y);
    float stain = smoothstep(0.4, 0.68, soot.g * 0.55 + runs * 0.45 + 0.1 * low) * (0.3 + 0.7 * low);
    if (style > 2.5) stain *= 0.45;
    wall *= mix(vec3(1.0), vec3(0.6, 0.55, 0.48), stain);
    float foot = smoothstep(0.05, 0.9 + 2.2 * soot.b, vWorld.y);
    diffuseColor.rgb = wall * mix(0.52, 1.0, foot);
    totalEmissiveRadiance += glow;
  `,
  normal: 'if (dot(photoBump, photoBump) > 0.0) normal = normalize(normal + (viewMatrix * vec4(photoBump, 0.0)).xyz);',
  photos: true,
};

const SOIL = {
  key: 'soil',
  vertexHead: 'attribute float surface;\nvarying float vSurface;\n',
  vertexBody: 'vSurface = surface;',
  fragmentHead: `${PHOTO_NUMBERS}
    varying float vSurface;
    uniform float uShoreX, uSeaLevel, uCityEnd;
    ${ISLAND_GLSL}
    uniform vec4 uRoads[4], uYards[4]; // middle and half size
    /** Metres outside a rectangle, negative inside. */
    float beyond(vec2 p, vec4 r) {
      vec2 d = abs(p - r.xy) - r.zw;
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
    }
    /** Cracks along the level lines of a slow noise: 1 in the middle of one, never thinner than the pixel can show. */
    float crackle(vec2 p, float wide) {
      vec2 n = texture2D(uNoise, p).rb - 0.5;
      vec2 w = max(fwidth(n), vec2(1e-5));
      vec2 line = clamp((wide + w - abs(n)) / w, 0.0, 1.0) * min(vec2(1.0), wide / w);
      return max(line.x, line.y);
    }
    /** A line at every whole v: the share of the pixel it covers, and its average once pixels hold several. */
    float seam(float v, float width) {
      float w = max(fwidth(v), 1e-5);
      float d = abs(fract(v - 0.5) - 0.5);
      float cover = clamp((min(d + 0.5 * w, width) - max(d - 0.5 * w, -width)) / w, 0.0, 1.0);
      return mix(cover, 2.0 * width, smoothstep(0.4, 1.0, w));
    }
    /** One board of the deck: tone, and how grey it is. */
    vec2 plank(float board, float along) {
      float piece = hash1(vec2(board, floor(along / 3.4 + hash1(vec2(board, 3.0)) * 5.0)));
      return vec2(piece, hash1(vec2(piece, 8.0))) - 0.5;
    }
    /** The same where a pixel may touch two boards. wide: boards in a pixel. */
    vec2 planks(float across, float along, float wide) {
      float board = floor(across), beside = across - board - 0.5;
      float share = clamp(0.5 - (0.5 - abs(beside)) / max(wide, 1e-5), 0.0, 0.5);
      return mix(plank(board, along), plank(board + sign(beside), along), share);
    }
    #if DETAIL > 0
      #define LAMPS_ON_ROAD 0.35 // the rest are the streaks of wet-streaks.js
    #else
      #define LAMPS_ON_ROAD 1.0
    #endif
    float puddleMask(vec2 p) {
      float n = texture2D(uNoise, p * 0.017).g * 0.62 + texture2D(uNoise, p * 0.083).r * 0.38;
      // Dry pavements keep only the few deepest ones.
      float dry = 0.085 * (1.0 - min(1.0, uWet * 4.0));
      return smoothstep(0.605, 0.655, n + 0.05 * uWet - dry);
    }
  `,
  color: `
    vec2 p = vWorld.xz;
    float dist = length(cameraPosition - vWorld);
    vec3 view = (vWorld - cameraPosition) / dist;
    vec4 broad = texture2D(uNoise, p * 0.011);
    vec4 mid = texture2D(uNoise, p * 0.075);
    vec4 fine = texture2D(uGrain, p * 0.41);
    float close = smoothstep(70.0, 12.0, dist);
    vec3 c = diffuseColor.rgb;
    float wet = 0.0;
    // Terrain is a mesh of its own: its shader leaves out the streets, and theirs leaves out the terrain.
    #ifdef TERRAIN
      const int kind = 2;
    #else
      int kind = int(vSurface + 0.5);
    #endif
    if (kind == 0) {
      float grit = mid.g;
      c *= 0.97 + 0.13 * broad.r + 0.05 * (mid.g - 0.5);
      vec3 look = vec3(1.0 + 0.34 * (fine.r - 0.5) * (0.35 + 0.65 * close));
      #if PHOTO > 0
        // Whole tarmac, and in some stretches a worn one with cracks.
        float worn = smoothstep(0.56, 0.7, broad.b * 0.6 + mid.b * 0.4);
        vec2 at = p * TILE_ASPHALT, atWorn = p.yx * TILE_WORN;
        look = mix(look, photoEither(at, LAYER_ASPHALT, atWorn, LAYER_WORNASPHALT, worn, dist), uPhotos);
        #if PHOTO > 1
          float share = reliefShare(dist);
          if (share > 0.0) {
            vec3 r = worn < 1.0 ? reliefAt(at, LAYER_ASPHALT) : vec3(0.0);
            if (worn > 0.0) r = mix(r, reliefAt(atWorn, LAYER_WORNASPHALT).yxz, worn);
            photoBump = vec3(r.x, 0.0, -r.y) * share * STRENGTH_GROUND;
            grit = mix(grit, r.z, share * 0.65);
            photoRough = roughAt(r.z, worn > 0.5 ? LAYER_WORNASPHALT : LAYER_ASPHALT, share);
          }
        #endif
      #endif
      c *= look;
      float hair = texture2D(uGrain, p * 0.085).b;
      // The grain above melts into one grey further off. A coarser one takes over, so that the road still runs under the wheels.
      if (dist > 6.0) c *= 1.0 + 0.75 * (texture2D(uGrain, p * 0.033, -0.6).r - 0.5) * smoothstep(6.0, 22.0, dist);
      c *= vec3(0.97, 0.925, 0.89); // tarmac is a warmer grey than the sky it lies under
      c *= mix(1.0, hair, 0.5 * smoothstep(0.52, 0.72, mid.b));
      if (p.x > uCityEnd && dist < 90.0) {
        // Out here nobody mends the road.
        float old = smoothstep(0.35, 0.6, broad.g * 0.5 + mid.b * 0.5) * smoothstep(90.0, 45.0, dist);
        #if DETAIL > 0
          c *= 1.0 - 0.6 * old * crackle(p * 0.045 + 0.004 * (fine.rg - 0.5), 0.0022);
        #else
          c *= 1.0 - 0.38 * old * (1.0 - smoothstep(0.0, 0.024, abs(mid.r - 0.5))) * close;
        #endif
      }
      // High spots dry first. The same depressions retain a smooth pool
      // while the broken film around them follows the roughness picture.
      float basin = texture2D(uNoise, p * 0.017).g * 0.62 + mid.r * 0.38;
      float dampPatch = smoothstep(0.44, 0.62, basin + 0.09 * (0.5 - grit));
      c *= 1.0 - (0.07 + 0.36 * uWet) * dampPatch;
      if (uWet > 0.0) {
        float pool = smoothstep(0.57, 0.64, basin + uWet * 0.055) * smoothstep(0.0, 0.4, uWet);
        wet = max(pool, uWet * (0.11 + 0.38 * dampPatch + 0.18 * (1.0 - grit)));
        photoRough *= 1.0 - 0.7 * wet;
      }
    } else if (kind == 1) {
      vec2 slab = p / 1.55;
      vec2 sw = fwidth(slab);
      float many = smoothstep(0.4, 1.0, max(sw.x, sw.y)); // slabs in one pixel
      float tone = hash1(floor(slab));
      c *= 0.89 + 0.1 * mix(tone, 0.5, many) + 0.07 * (broad.g - 0.5);
      vec3 look = vec3(1.0 + 0.2 * (fine.g - 0.5) * (0.4 + 0.6 * close) + 0.09 * (fine.r - 0.5));
      #if PHOTO > 0
        // Every slab is another piece of the same photo, so the size of a pixel is taken from the ground.
        vec2 at = p * TILE_PAVEMENT, dx = dFdx(at), dy = dFdy(at);
        at += vec2(tone, fract(tone * 37.0)) * (1.0 - many);
        look = mix(look, textureGrad(uPhoto, vec3(at, float(LAYER_PAVEMENT)), dx, dy).rgb * 3.3333, uPhotos);
        #if PHOTO > 1
          float share = reliefShare(dist);
          if (share > 0.0) {
            vec3 r = textureGrad(uRelief, vec3(at, float(LAYER_PAVEMENT)), dx, dy).rgb;
            photoBump = vec3(r.x * 2.0 - 1.0, 0.0, 1.0 - r.y * 2.0) * share * STRENGTH_GROUND;
            photoRough = roughAt(r.z, LAYER_PAVEMENT, share);
          }
        #endif
      #endif
      c *= look;
      c *= 1.0 - 0.42 * max(seam(slab.x, 0.008), seam(slab.y, 0.008));
      // Hairline cracks in a few slabs only, and old chewing gum.
      c *= mix(1.0, texture2D(uGrain, p * 0.16 + tone).b, 0.3 * mix(step(0.9, tone), 0.1, many));
      vec2 gum = fract(p * 1.7) - 0.5;
      c *= 1.0 - 0.16 * step(0.86, hash1(floor(p * 1.7))) * smoothstep(0.055, 0.035, length(gum + 0.3 * (hash1(floor(p * 1.7) + 4.0) - 0.5))) * close;
      c *= 0.94 + 0.09 * mid.r;
      wet = puddleMask(p + 40.0) * 0.55;
    } else if (kind == 6) {
      vec3 look = vec3(0.82 + 0.25 * mid.r + 0.2 * (fine.r - 0.5));
      #if PHOTO > 0
        look = mix(look, photo(vec2(p.x + p.y, vWorldNormal.y > 0.5 ? p.x - p.y : vWorld.y) * TILE_PAVEMENT, LAYER_PAVEMENT) * (0.82 + 0.25 * mid.r), uPhotos);
      #endif
      c *= look;
      c *= 1.0 - 0.45 * max(seam((p.x + p.y) / 1.8, 0.006), 0.0);
    } else if (kind == 4 || kind == 5) {
      // Narrow boards, each its own tone, with staggered butt joints and worn grain.
      vec2 q = kind == 4 ? p.yx : p.xy;
      float board = floor(q.x / 0.145);
      float tone = hash1(vec2(board, 3.0));
      float lengthwise = q.y / 3.4 + tone * 5.0;
      float piece = hash1(vec2(board, floor(lengthwise)));
      float grain = texture2D(uGrain, vec2(q.y * 0.16 + piece * 3.0, q.x * 1.9)).a;
      float detail = smoothstep(38.0, 9.0, dist);
      // Finer than a pixel, single boards give way to fainter groups of five, and those to the average.
      float across = q.x / 0.145, wide = fwidth(across);
      vec2 look = 0.5 + planks(across, q.y, wide) * (1.0 - smoothstep(0.5, 1.2, wide));
      if (wide > 0.5) look += 0.45 * planks(across / 5.0 + 900.0, q.y, wide / 5.0) * smoothstep(0.5, 1.2, wide) * (1.0 - smoothstep(2.5, 6.0, wide));
      c *= mix(1.0, 0.72 + 0.5 * look.x, 0.35 + 0.65 * smoothstep(75.0, 20.0, dist));
      c = mix(c, vec3(dot(c, vec3(0.33))) * vec3(1.05, 1.02, 0.97), 0.55 * look.y);
      c *= 1.0 + 0.5 * (grain - 0.5) * detail;
      float gap = seam(q.x / 0.145, 0.045);
      float joint = seam(lengthwise, 0.0016);
      c *= 1.0 - max(0.68 * gap, 0.45 * joint);
      vec2 nail = vec2(fract(q.x / 0.145) - 0.5, (abs(fract(lengthwise - 0.5) - 0.5) - 0.012) * 3.4);
      c *= 1.0 - 0.34 * smoothstep(0.016, 0.008, length(vec2(abs(nail.x) - 0.24, nail.y / 0.145) * vec2(0.145, 0.145))) * detail;
      c *= 0.8 + 0.3 * broad.r + 0.14 * (mid.g - 0.5);
      wet = 0.25 * smoothstep(0.62, 0.7, broad.g * 0.6 + mid.r * 0.4);
    } else {
      vec3 gravel = vec3(0.25, 0.243, 0.23) * (0.72 + 0.75 * fine.r);
      vec3 dirt = vec3(0.205, 0.165, 0.125) * (0.82 + 0.4 * fine.g);
      vec3 scrub = vec3(0.165, 0.16, 0.088) * (0.7 + 0.6 * texture2D(uGrain, p * 0.7).a);
      float patches = broad.r * 0.55 + mid.g * 0.45;
      vec3 turf = vec3(0.105, 0.13, 0.055) * (0.65 + 0.7 * texture2D(uGrain, p * 0.8).a);
      #if PHOTO > 0
        vec2 atDirt = p * TILE_DIRT, atGravel = p * TILE_GRAVEL, atGrass = p * TILE_GRASS;
        if (kind != 2 || p.x < 432.0) dirt = mix(dirt, vec3(0.205, 0.165, 0.125) * photoWide(atDirt, LAYER_DIRT, dist), uPhotos);
        if (kind == 2 && p.x < 432.0) gravel = mix(gravel, vec3(0.27, 0.262, 0.248) * photoWide(atGravel, LAYER_GRAVEL, dist), uPhotos);
        vec3 blades = photoWide(atGrass, LAYER_GRASS, dist);
        turf = mix(turf, vec3(0.105, 0.13, 0.055) * blades, uPhotos);
        scrub = mix(scrub, vec3(0.165, 0.16, 0.088) * blades, uPhotos);
      #endif
      if (kind == 2 && p.x >= 432.0) {
        // Meadow. Skip the city's gravel, grit, yards and broken paving.
        c = mix(turf, scrub, smoothstep(0.25, 0.78, patches)) * (0.82 + 0.38 * broad.g);
      } else if (kind == 3) {
        float bare = smoothstep(0.62, 0.78, patches);
        c = mix(turf, dirt, bare);
        #if PHOTO > 1
          float share = reliefShare(dist);
          if (share > 0.0) {
            vec3 r = mix(reliefAt(atGrass, LAYER_GRASS), reliefAt(atDirt, LAYER_DIRT), bare);
            photoBump = vec3(r.x, 0.0, -r.y) * share * STRENGTH_GROUND;
          }
        #endif
      } else {
        #ifdef TERRAIN
        float seaward = uShoreX - vWorld.x;
        float slopeUp = 1.0 - vWorldNormal.y;
        float near = smoothstep(26.0, 7.0, dist);
        #if PHOTO > 0
          near *= 1.0 - uPhotos; // the photo has stones of its own
        #endif
        if (near > 0.0) {
          // Up close: single stones of two sizes over sharper grit.
          vec4 grit = texture2D(uGrain, p * 2.3);
          gravel *= mix(1.0, 0.62 + 0.76 * grit.r, near);
          dirt *= mix(1.0, 0.74 + 0.5 * grit.g, near);
          for (int i = 0; i < 2; i++) {
            vec2 q = p * (i == 0 ? 6.5 : 15.0) + mid.rg * 1.5;
            vec2 cell = floor(q);
            float id = hash1(cell);
            vec2 at = fract(q) - 0.5 - 0.42 * (vec2(id, hash1(cell + 7.0)) - 0.5);
            float r = 0.13 + 0.2 * fract(id * 9.0);
            float stone = smoothstep(r, r * 0.72, length(at * vec2(1.0, 1.3))) * step(0.42, id) * near;
            vec3 tone = vec3(0.3, 0.29, 0.27) * (0.55 + 0.75 * fract(id * 23.0)) * (1.0 - 0.9 * at.y - 0.6 * at.x);
            float shade = smoothstep(r * 1.5, r, length(at + vec2(-0.05, -0.07))) * step(0.42, id) * near;
            gravel = mix(gravel * (1.0 - 0.45 * shade), tone, stone);
            dirt = mix(dirt * (1.0 - 0.3 * shade * step(0.75, id)), tone * vec3(1.0, 0.92, 0.82), stone * step(0.75, id));
          }
        }
        float soil = smoothstep(0.32, 0.5, patches + 0.12 * (mid.b - 0.5));
        float weeds = smoothstep(0.52, 0.66, broad.b * 0.6 + mid.r * 0.4 + clamp(vWorld.y * 0.03, 0.0, 0.18));
        float road = 1e3, yard = 1e3, hardYard = 0.0;
        if (vWorld.x > uCityEnd - 1.0) for (int i = 0; i < 4; i++) {
          road = min(road, beyond(p, uRoads[i]));
          yard = min(yard, beyond(p, uYards[i]));
        }
        // Yards: driven hard, with old concrete under the gravel and weeds only where nothing drives.
        yard = smoothstep(1.5, -2.5, yard + 5.0 * (mid.g - 0.5));
        soil *= 1.0 - 0.8 * yard;
        weeds *= 1.0 - 0.85 * yard;
        gravel *= mix(vec3(1.0), vec3(0.8, 0.82, 0.86), yard);
        c = mix(mix(gravel, dirt, soil), scrub, weeds);
        if (p.x < -560.0) {
          // Concrete slabs of the harbour island: broken at their edges, grass in the joints, oil where things stand.
          float hard = 1e3;
          ${ISLAND_YARDS.map((r) => `hard = min(hard, beyond(p, vec4(${r.map((v) => v.toFixed(1)).join(', ')})));`).join('\n          ')}
          hardYard = smoothstep(0.5, -0.5, hard + 2.2 * (mid.g - 0.5));
          vec2 slab = p / 5.5;
          float tone = hash1(floor(slab));
          vec3 pave = vec3(0.232, 0.229, 0.216) * (0.8 + 0.1 * tone + 0.24 * broad.g + 0.16 * (fine.g - 0.5));
          #if PHOTO > 0
            pave = mix(pave, pave * textureGrad(uPhoto, vec3(p * TILE_PAVEMENT * 0.6, float(LAYER_PAVEMENT)), dFdx(p) * TILE_PAVEMENT * 0.6, dFdy(p) * TILE_PAVEMENT * 0.6).rgb * 3.3333, 0.6 * uPhotos);
          #endif
          float joint = max(seam(slab.x, 0.006), seam(slab.y, 0.006));
          pave = mix(pave, mix(vec3(0.07, 0.068, 0.06), turf, smoothstep(0.5, 0.64, mid.g)), 0.6 * joint);
          pave *= 1.0 - 0.4 * crackle(p * 0.03 + 3.0, 0.0012) * step(0.6, tone) * smoothstep(60.0, 25.0, dist);
          pave *= 1.0 - 0.34 * smoothstep(0.58, 0.72, mid.b * 0.6 + broad.r * 0.4);
          c = mix(c, pave, hardYard);
        }
        #if PHOTO > 1
          float share = reliefShare(dist) * (1.0 - 0.85 * hardYard);
          if (share > 0.0) {
            vec3 r = mix(mix(reliefAt(atGravel, LAYER_GRAVEL), reliefAt(atDirt, LAYER_DIRT), soil), reliefAt(atGrass, LAYER_GRASS), weeds);
            photoBump = vec3(r.x, 0.0, -r.y) * share * STRENGTH_GROUND;
          }
        #endif
        c = mix(c, dirt * 0.85, smoothstep(0.08, 0.3, slopeUp) * 0.7);
        // Ruts and scorched ground.
        c *= 0.8 + 0.34 * broad.g;
        c *= mix(1.0, texture2D(uGrain, p * 0.06).b, 0.25);
        if (road < ${(VERGE.pavement + 1.5).toFixed(1)}) {
          // Kerb and pavement along the road, level with the ground; grass grows over its far edge and in the joints.
          float torn = road - ${VERGE.pavement.toFixed(2)} + 0.9 * (mid.b - 0.5) + 0.35 * (fine.g - 0.5);
          float wide = max(fwidth(road), 1e-4);
          float paved = smoothstep(max(0.06, wide), -max(0.06, wide), torn);
          float stone = 1.0 - smoothstep(-0.5 * wide, 0.5 * wide, road - ${VERGE.kerb.toFixed(2)});
          vec2 slab = p / 1.55;
          float tone = hash1(floor(slab));
          vec3 pave = vec3(0.265, 0.258, 0.24) * (0.8 + 0.12 * tone + 0.2 * broad.g + 0.22 * (fine.g - 0.5));
          #if PHOTO > 0
            pave = mix(pave, vec3(0.265, 0.258, 0.24) * (0.8 + 0.12 * tone + 0.2 * broad.g) * textureGrad(uPhoto, vec3(p * TILE_PAVEMENT, float(LAYER_PAVEMENT)), dFdx(p) * TILE_PAVEMENT, dFdy(p) * TILE_PAVEMENT).rgb * 3.3333, uPhotos);
          #endif
          float joint = max(seam(slab.x, 0.012), seam(slab.y, 0.012));
          pave = mix(pave, mix(vec3(0.07, 0.068, 0.06), turf, smoothstep(0.45, 0.6, mid.g)), 0.42 * joint * (1.0 - stone));
          pave *= 1.0 - 0.45 * crackle(p * 0.045 + 7.0, 0.0012) * step(0.72, tone) * smoothstep(60.0, 25.0, dist);
          float along = seam((beyond(p, uRoads[3]) < road + 0.01 ? p.y : p.x) / 1.8, 0.008); // the last road runs north
          pave = mix(pave, vec3(0.315, 0.308, 0.288) * (0.84 + 0.3 * (fine.r - 0.5)) * (1.0 - 0.4 * along), stone);
          pave *= 1.0 - 0.45 * smoothstep(0.1, 0.0, abs(road - ${VERGE.kerb.toFixed(2)} - 0.03)) * smoothstep(0.2, 0.05, wide);
          c = mix(mix(c, mix(scrub, turf, 0.35), smoothstep(1.5, 0.1, torn) * smoothstep(0.35, 0.55, mid.r)), pave, paved);
          photoBump *= 1.0 - 0.8 * paved;
        }
        // Dry scrub along the far boundary.
        float hill = smoothstep(915.0, 1000.0, max(abs(p.y), p.x - 500.0)) * step(uShoreX, p.x);
        c = mix(c, vec3(0.17, 0.165, 0.125) * (0.75 + 0.5 * broad.r), 0.75 * hill);
        totalEmissiveRadiance += uHorizon * 0.42 * hill * smoothstep(60.0, 220.0, dist);
        c *= 1.0 - 0.42 * hill * smoothstep(60.0, 220.0, dist);
        // Shore: dry sand, damp sand, then dark wet sand with a line of wrack.
        float h = vWorld.y - uSeaLevel + 0.12 * (mid.r - 0.5);
        float beachy = smoothstep(-14.0, 10.0, seaward + 14.0 * (mid.g - 0.5));
        if (p.x < -560.0) beachy *= smoothstep(-34.0, -12.0, offIsland(p) + 14.0 * (mid.g - 0.5)); // gravel in the middle of the island
        vec3 sand = vec3(0.33, 0.295, 0.235) * (0.86 + 0.22 * fine.g + 0.14 * (mid.b - 0.5));
        sand *= 0.93 + 0.07 * sin(vWorld.x * 2.6 + mid.g * 9.0 + mid.r * 5.0) * smoothstep(40.0, 8.0, dist);
        sand = mix(sand, gravel, 0.55 * smoothstep(0.6, 0.72, mid.b));
        float swash = 0.05 * sin(uTime * 0.7 + broad.g * 7.0);
        float damp = smoothstep(0.34, 0.12, h + swash);
        sand *= mix(vec3(1.0), vec3(0.5, 0.52, 0.55), damp);
        float wrack = smoothstep(0.05, 0.0, abs(h - 0.36 - 0.1 * (broad.r - 0.5))) * smoothstep(0.52, 0.66, texture2D(uNoise, p * 0.62).g);
        sand = mix(sand, vec3(0.05, 0.045, 0.03), wrack * 0.8);
        c = mix(c, sand, beachy);
        photoBump *= 1.0 - beachy;
        wet = beachy * damp * 0.5 * smoothstep(0.24, 0.1, h + swash);
        #if DETAIL > 0
          wet = max(wet, (1.0 - beachy) * 0.8 * puddleMask(p * 0.8 + 90.0) * step(vWorld.y, 0.8) * smoothstep(0.02, 0.004, slopeUp));
        #endif
        #endif
      }
    }
    if (uWet > 0.0) {
      // Rain: everything darker, hard ground with a film of water between the puddles.
      bool loose = kind == 2 || kind == 3;
      c *= 1.0 - uWet * (loose ? 0.3 : kind == 0 ? 0.3 + 0.22 * uNight : 0.24);
      if (kind != 0) wet = max(wet, uWet * vWorldNormal.y * (loose ? 0.05 : 0.3) * (0.7 + 0.6 * mid.g));
    }
    // Pavement retains its existing soft lamp sheen on dry nights.
    float film = 1.0 - smoothstep(0.0, 0.3, max(wet, uWet)); // a film has no ripples and spreads what it mirrors
    if (uNight > 0.0 && kind == 1) wet = max(wet, uNight * 0.13 * (0.8 + 0.4 * mid.g));
    if (wet > 0.004) {
      c *= 1.0 - 0.55 * wet;
      vec2 rough = (vec2(fine.g, fine.a) - 0.5) * (0.02 + 0.05 * uWet * (1.0 - wet)) + photoBump.xz * (0.1 - 0.075 * film) * (1.0 - wet);
      photoBump *= 1.0 - 0.8 * wet; // water lies level
      if (uRain > 0.0 && dist < 22.0 && (kind != 0 || wet > 0.6)) {
        // Drops: a ring that widens and fades in some cells of a grid, at a new place every time.
        for (int i = 0; i < 2; i++) {
          vec2 q = p * (i == 0 ? 2.6 : 3.7) + float(i) * 5.3;
          vec2 cell = floor(q);
          float beat = uTime * 1.7 + hash1(cell) * 7.0;
          float age = fract(beat);
          vec2 to = fract(q) - 0.5 - 0.5 * (vec2(hash1(cell + floor(beat)), hash1(cell + floor(beat) + 9.0)) - 0.5);
          float ring = length(to) - age * 0.24;
          rough += to * smoothstep(0.05, 0.0, abs(ring)) * (1.0 - age) * uRain * 2.2 * smoothstep(22.0, 9.0, dist);
        }
      }
      vec3 ripple = normalize(vec3(rough.x, 1.0, rough.y));
      float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(-view.y, 0.0, 1.0), 4.0);
      #if DETAIL > 0
        vec3 mirror = envColor(reflect(view, ripple));
      #else
        vec3 mirror = uHorizon * 0.6;
      #endif
      float amount = wet * min(fresnel, 0.7);
      c *= 1.0 - amount;
      totalEmissiveRadiance += mirror * amount * uDaylight;
      if (uNight > 0.0) totalEmissiveRadiance += lampMirror(vWorld, reflect(view, ripple), film) * wet * (0.12 + 0.8 * fresnel) * (kind == 0 ? LAMPS_ON_ROAD : 1.0);
      MIRROR(amount)
    }
    diffuseColor.rgb = c;
  `,
  normal: 'if (dot(photoBump, photoBump) > 0.0) normal = normalize(normal + (viewMatrix * vec4(photoBump, 0.0)).xyz);',
  photos: true,
};

/** Road paint flakes away; repairs (low, dark) stay solid. */
const MARKINGS = {
  key: 'markings',
  vertexHead: 'uniform float uWet; varying vec2 vTrack;\n',
  vertexBody: 'vTrack = uv; if (uv.x > 0.5 && uWet == 0.0) transformed = vec3(0.0);',
  fragmentHead: 'varying vec2 vTrack;\n',
  color: `
    vec2 p = vWorld.xz;
    float wear = texture2D(uNoise, p * 0.23).g * 0.6 + texture2D(uGrain, p * 0.41).r * 0.4;
    float paint = step(0.02, vWorld.y);
    vec2 pixel = fwidth(p);
    // Averaged first, the wear would vanish and far paint turn whiter: 0.757 is what near paint covers.
    float cover = mix(0.88 * (1.0 - smoothstep(0.5, 0.72, wear)), 0.757, smoothstep(0.2, 1.0, max(pixel.x, pixel.y)));
    diffuseColor.a = mix(0.42, cover, paint);
    if (vTrack.x > 0.5) {
      float offset = abs(abs(vTrack.y) - 0.76);
      float tread = 1.0 - smoothstep(0.04, 0.34, offset + 0.18 * (wear - 0.5));
      diffuseColor.a = uWet * tread * (0.15 + 0.24 * wear) * (1.0 - smoothstep(24.0, 62.0, distance(cameraPosition, vWorld)));
    }
    diffuseColor.rgb *= 0.86 + 0.26 * texture2D(uGrain, p * 0.41).r;
  `,
};

/** Woven fence wire: every line covers its share of the pixel, so it neither flickers near nor vanishes far away. */
const WIRE = {
  key: 'wire',
  vertexHead: `${VANISH.vertexHead}varying vec2 vWire;\n`,
  vertexBody: `vWire = position.xy; ${VANISH.vertexBody}`,
  fragmentHead: `varying vec2 vWire;
    float strand(float v) {
      float w = max(fwidth(v), 1e-5);
      float d = abs(fract(v) - 0.5);
      float cover = clamp((min(d + 0.5 * w, 0.065) - max(d - 0.5 * w, -0.065)) / w, 0.0, 1.0);
      return mix(cover, 0.13, smoothstep(0.2, 0.55, w));
    }
    /** Grass at the foot of the fence: how much of the pixel one row of blades covers. */
    float blades(vec2 at, float row) {
      float x = at.x * 15.0 + row * 3.7;
      float cell = floor(x), w = max(fwidth(x), 1e-4);
      float high = (0.1 + 0.32 * hash1(vec2(cell, row))) * smoothstep(0.36, 0.62, texture2D(uNoise, vec2(at.x * 0.11 + row, 0.37)).r);
      float body = 0.46 * (1.0 - at.y / max(high, 0.01));
      float lean = (hash1(vec2(cell, row + 5.0)) - 0.5) * at.y * 2.0;
      float one = clamp((body - abs(fract(x) - 0.5 - lean)) / w + 0.5, 0.0, 1.0) * step(at.y, high);
      return mix(one, clamp(body, 0.0, 0.46) * 1.6, smoothstep(0.12, 0.4, w));
    }
  `,
  color: `
    float across = strand((vWire.x + vWire.y) * 11.0), along = strand((vWire.x - vWire.y) * 11.0);
    diffuseColor.a = 1.0 - (1.0 - across) * (1.0 - along);
    if (vWire.y < 0.55) {
      vec2 foot = vec2(vWorld.x + vWorld.z, vWire.y - 0.1);
      float grass = max(blades(foot, 0.0), blades(foot, 1.0));
      vec3 green = mix(vec3(0.13, 0.135, 0.06), vec3(0.2, 0.195, 0.095), foot.y * 2.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, green, grass);
      diffuseColor.a = max(diffuseColor.a, grass);
    }
  `,
};

/** Metres between which a fine tree turns into the coarse one that takes its place. Set by props.setReach. */
export const TREE_CHANGE = new THREE.Vector2(30, 50);
const FOLIAGE = {
  key: 'foliage',
  photos: true,
  fragmentHead: PHOTO_NUMBERS,
  vertexHead: `${VANISH.vertexHead}attribute vec3 morph;\nuniform vec2 uTreeChange;\n`,
  vertexBody: `
    #ifdef USE_INSTANCING
      transformed += morph * smoothstep(uTreeChange.x, uTreeChange.y, distance(instanceMatrix[3].xz, cameraPosition.xz));
    #endif
    vec3 leaf = transformed;
    ${VANISH.vertexBody}
    if (uv.x < 0.045 && uv.y < 0.058) vColor.rgb = vec3(0.075, 0.062, 0.05); // bark ignores the leaf tint
    #ifdef USE_INSTANCING
      vec2 root = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
      float gust = sin(uTime * 0.9 + root.x * 0.08 + root.y * 0.05) * 0.5 + sin(uTime * 2.3 + root.x * 0.3) * 0.22;
      float bend = max(0.0, leaf.y - 0.1);
      transformed.x += (gust + 0.6) * bend * bend * 0.0065;
      transformed.z += gust * bend * bend * 0.003;
      transformed.xz += 0.028 * vec2(sin(uTime * 3.1 + leaf.y * 4.0 + leaf.z * 5.0), cos(uTime * 2.7 + leaf.x * 5.0)) * smoothstep(1.6, 3.4, leaf.y);
    #endif
  `,
  color: `
    diffuseColor.rgb *= 0.82 + 0.3 * texture2D(uNoise, vWorld.xz * 0.21 + vWorld.y * 0.13).g;
    bool bark = vMapUv.x < 0.045 && vMapUv.y < 0.058;
    #if PHOTO > 0
      if (bark) diffuseColor.rgb *= mix(vec3(1.0), 1.05 * photo(vec2(vWorld.x + vWorld.z, vWorld.y) * TILE_BARK, LAYER_BARK), uPhotos);
    #endif
    #if DETAIL > 0
      // Light through the leaves: they glow when the sun stands behind them.
      if (!bark) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.1, 0.5) * uSunColor * uDaylight * (1.0 - uNight) * 0.55 * pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 4.0);
    #endif
    #ifdef ALPHA_TO_COVERAGE
      // Three.js starts the soft edge at the outline and grows inward, which thins leaves. Centre it.
      diffuseColor.a += 0.5 * fwidth(diffuseColor.a);
    #endif
  `,
  normal: 'normal = faceDirection * normal;', // leaves are lit as one soft crown, not as cards
};

/** Traffic light lamps: vertex colour picks red, amber or green. `uSignals` and the two groups are those of roads/junction-rules.js; the second group stands a little smaller. */
const SIGNALS = {
  key: 'signals',
  uniforms: poleFade.uniforms,
  vertexHead: `${poleFade.vertexHead}varying float vAxis;\n`,
  vertexBody: `${poleFade.vertexBody}
    #ifdef USE_INSTANCING
      vAxis = step(0.999, length(instanceMatrix[0].xyz));
    #endif
  `,
  fragmentHead: `${poleFade.fragmentHead}varying float vAxis;\nuniform float uSignals;\n`,
  color: `${DITHER}
    float t = fract(uSignals + vAxis * 0.5);
    vec3 state = t < 0.4 ? vec3(0.0, 0.0, 1.0) : t < 0.47 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 lamp = step(0.5, diffuseColor.rgb);
    float on = dot(lamp, state);
    vec3 hue = lamp.r * vec3(1.0, 0.12, 0.06) + lamp.g * vec3(1.0, 0.55, 0.08) + lamp.b * vec3(0.16, 0.95, 0.5);
    diffuseColor.rgb = hue * 0.1;
    totalEmissiveRadiance += hue * on * 1.1;
  `,
};
