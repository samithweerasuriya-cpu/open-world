/**
 * Ultra's own passes: contact shade, screen reflections and bloom. The game draws into a picture instead of onto
 * the page, with the tone curve and haze already in it, exactly as on the other levels. The passes
 * take the curve off, work on plain light and put it back, so without effects nothing changes.
 * Edges are smoothed by several samples a pixel in that picture, as the page does on medium and high.
 */
import * as THREE from 'three';
import { FullScreenQuad } from '../../lib/three-addons/postprocessing/Pass.js';
import { MOTION_BLUR, ULTRA } from '../config.js';
import { shared, SHARED_GLSL } from '../world/shader-kit.js';
import { CURVE_GLSL, PLAIN_LIGHT_GLSL } from '../world/tone-curve.js';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const VIEW_POSITION = `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform mat4 projection, projectionInverse;
  uniform vec2 texel;
  vec3 viewAt(vec2 uv) {
    vec4 p = projectionInverse * vec4(vec3(uv, textureLod(tDepth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  // From the flatter neighbour on each axis, so edges do not smear.
  vec3 normalAt(vec2 uv, vec3 p) {
    vec3 r = viewAt(uv + vec2(texel.x, 0.0)) - p, l = p - viewAt(uv - vec2(texel.x, 0.0));
    vec3 u = viewAt(uv + vec2(0.0, texel.y)) - p, d = p - viewAt(uv - vec2(0.0, texel.y));
    return normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  }`;

const SHADE = `${VIEW_POSITION}
  void main() {
    vec3 p = viewAt(vUv);
    // Gone before the haze starts, or haze itself would darken.
    float shown = 1.0 - smoothstep(FAR * 0.5, FAR, -p.z);
    if (shown <= 0.0) { gl_FragColor = vec4(1.0); return; }
    vec3 n = normalAt(vUv, p);
    float spin = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 reach = RADIUS * 0.5 * vec2(projection[0][0], projection[1][1]) / -p.z;
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float a = spin + float(i) * 2.399963, r = sqrt((float(i) + 0.5) / float(SAMPLES));
      vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * r * reach) - p;
      float far = dot(v, v);
      sum += max(0.0, dot(v, n) / sqrt(far + 1e-4) - 0.08) * max(0.0, 1.0 - far / (RADIUS * RADIUS));
    }
    gl_FragColor = vec4(mix(1.0, max(0.0, 1.0 - 2.0 * sum / float(SAMPLES)), shown));
  }`;

const BLUR = `${VIEW_POSITION}
  uniform sampler2D tShade;
  uniform vec2 across;
  void main() {
    float z = viewAt(vUv).z, sum = 0.0, total = 0.0;
    for (int i = -2; i <= 2; i++) {
      vec2 uv = vUv + across * float(i);
      float w = exp(-0.5 * float(i * i)) * exp(-4.0 * abs(viewAt(uv).z - z));
      sum += texture2D(tShade, uv).r * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total);
  }`;

const PLAIN_SCENE = `
  uniform sampler2D tScene;
  ${CURVE_GLSL}
  ${PLAIN_LIGHT_GLSL}
  vec3 sceneLight(vec2 uv) { return plainLight(sRGBTransferEOTF(vec4(textureLod(tScene, uv, 0.0).rgb, 1.0)).rgb); }`;

/**
 * Surfaces already show the street picture, and alpha holds 1 minus the share of it they show. Where a
 * ray meets something on screen, this gives the difference to what they show; a miss gives none.
 * Alpha here is the distance it was worked out for, or -1 where nothing mirrors.
 */
const MIRROR = `${VIEW_POSITION}
  ${SHARED_GLSL}
  ${PLAIN_SCENE}
  uniform mat4 cameraWorld;
  uniform vec2 haze;
  vec3 toScreen(vec3 p) {
    vec4 c = projection * vec4(p, 1.0);
    return c.xyz / c.w * 0.5 + 0.5;
  }
  void main() {
    // The middle of a full pixel. This one's own middle lies between four, and which is read would vary.
    vec2 here = (floor(vUv / texel - 0.5) + 0.5) * texel;
    if (texture2D(tScene, here).a > 0.996 || texture2D(tDepth, here).r >= 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, -1.0); return; }
    vec3 p = viewAt(here);
    gl_FragColor = vec4(0.0, 0.0, 0.0, -p.z);
    // Haze lies over the surface, so it hides the change as well.
    float clear = 1.0 - smoothstep(haze.x, haze.y, -p.z);
    if (clear <= 0.0) return;
    vec3 n = normalAt(here, p), eye = normalize(p), ray = reflect(eye, n);
    // Start past what one pixel of depth covers, or a far road seen at a flat angle hits itself.
    float start = 0.05 + 4.0 * -p.z * texel.y / projection[1][1] / max(0.01, dot(-eye, n));
    float before = start, found = -1.0;
    bool front = true; // the ray is nearer than the picture
    for (int i = 1; i <= STEPS; i++) {
      float s = float(i) / float(STEPS), t = start + REACH * s * s;
      vec3 q = p + ray * t, at = toScreen(q);
      if (q.z > -0.12 || any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))) break;
      bool behind = viewAt(at.xy).z > q.z;
      if (behind && front) {
        float near = before, far = t;
        for (int k = 0; k < 6; k++) {
          float mid = (near + far) * 0.5;
          vec3 m = p + ray * mid;
          if (viewAt(toScreen(m).xy).z > m.z) far = mid; else near = mid;
        }
        // Either the surface itself, or the edge of something the ray only passes behind.
        vec3 m = p + ray * far;
        if (viewAt(toScreen(m).xy).z - m.z < 0.1 + 0.01 * -m.z + (t - before) * 0.1) { found = far; break; }
      }
      front = !behind;
      before = t;
    }
    if (found < 0.0) return;
    vec2 uv = toScreen(p + ray * found).xy;
    if (texture2D(tDepth, uv).r >= 1.0) return;
    vec2 edge = smoothstep(0.0, EDGE, uv) * smoothstep(0.0, EDGE, 1.0 - uv);
    // A ray that comes back toward the camera may meet a side of things the picture does not have.
    float facing = max(smoothstep(0.1, -0.05, dot(ray, normalAt(uv, viewAt(uv)))), smoothstep(0.0, 0.2, -ray.z));
    float cover = edge.x * edge.y * facing * (1.0 - smoothstep(0.6, 1.0, found / REACH)) * clear;
    vec3 shown = envColor((cameraWorld * vec4(ray, 0.0)).xyz) * uDaylight;
    // See-through things blend after the curve, so a dark one (a car's shadow) takes more light than
    // alpha says. Never remove more than the pixel has, or shadows on wet road turn black.
    vec3 has = sceneLight(here) / max(shown * (1.0 - texture2D(tScene, here).a) * clear, 1e-5);
    cover *= min(1.0, min(has.r, min(has.g, has.b)));
    // Lamps and their cones are added after the curve. Taken back to plain light their red alone grows many times over.
    vec3 seen = min(sceneLight(uv), vec3(mix(1000.0, NIGHT_MOST, uNight)));
    gl_FragColor.rgb = (seen - shown) * cover;
  }`;

/** How much open sky lies between each pixel and the sun on screen: 0 behind a roof, 1 in a gap. */
const SHAFTS = `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform vec2 sun;
  uniform float aspect;
  void main() {
    vec2 way = (sun - vUv) * REACH / float(SAMPLES);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sum = 0.0, total = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      vec2 uv = vUv + way * (float(i) + jitter);
      float w = 1.0 - float(i) / float(SAMPLES);
      vec2 rim = step(abs(uv - 0.5), vec2(0.5));
      // What lies beyond the picture is not known; it counts as half open.
      sum += w * mix(0.5, step(1.0, textureLod(tDepth, clamp(uv, 0.0, 1.0), 0.0).r), rim.x * rim.y);
      total += w;
    }
    vec2 off = (vUv - sun) * vec2(aspect, 1.0);
    gl_FragColor = vec4(sum / total * exp(-1.6 * dot(off, off)));
  }`;

/** What shines by itself: bright and, unlike lit paint and walls, either coloured or far brighter than they get. */
const SHINE = `
  varying vec2 vUv;
  uniform vec2 texel;
  ${PLAIN_SCENE}
  void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec3 light = sceneLight(vUv + (vec2(i % 2, i / 2) * 2.0 - 1.0) * texel);
      float most = max(light.r, max(light.g, light.b)), least = min(light.r, min(light.g, light.b));
      light *= min(1.0, MOST / max(most, 1e-4));
      if (light.r > light.b) light.g *= 1.0 - 0.55 * (1.0 - light.b / light.r); // the curve cut the red of a warm lamp
      float pure = (most - least) / max(most, 1e-4);
      sum += light * smoothstep(FROM, FULL, most * (0.35 + 0.65 * pure));
    }
    gl_FragColor = vec4(sum * 0.25, 1.0);
  }`;

/** A bell of 17 pixels, two to a read. */
const SPREAD = `
  varying vec2 vUv;
  uniform sampler2D tShine;
  uniform vec2 across;
  void main() {
    vec3 sum = textureLod(tShine, vUv, 0.0).rgb * 0.105;
    sum += (textureLod(tShine, vUv + across * 1.49, 0.0).rgb + textureLod(tShine, vUv - across * 1.49, 0.0).rgb) * 0.196;
    sum += (textureLod(tShine, vUv + across * 3.47, 0.0).rgb + textureLod(tShine, vUv - across * 3.47, 0.0).rgb) * 0.138;
    sum += (textureLod(tShine, vUv + across * 5.45, 0.0).rgb + textureLod(tShine, vUv - across * 5.45, 0.0).rgb) * 0.076;
    sum += (textureLod(tShine, vUv + across * 7.44, 0.0).rgb + textureLod(tShine, vUv - across * 7.44, 0.0).rgb) * 0.037;
    gl_FragColor = vec4(sum, 1.0);
  }`;

const JOIN = `
  varying vec2 vUv;
  uniform sampler2D tShade, tMirror, tDepth, tShafts, tShine;
  uniform float shade, mirror, shine;
  uniform vec3 shafts;
  uniform vec2 mirrorSize;
  uniform mat4 projection;
  ${PLAIN_SCENE}
  #ifdef BLUR
    uniform mat4 screenToOwn, screenToLast; // from this picture into the frame of who is played, and onto the last picture
    uniform vec3 ownSize;
    uniform float shutter;
    bool isOwn(vec4 screen) {
      vec4 p = screenToOwn * screen;
      return all(lessThan(abs(p.xyz / p.w), ownSize));
    }
    vec4 onScreen(vec2 uv) { return vec4(vec3(uv, textureLod(tDepth, uv, 0.0).r) * 2.0 - 1.0, 1.0); }
    /** The mean light along the way this point moved over the picture since the last one. */
    vec3 smeared(vec3 light) {
      vec4 here = onScreen(vUv);
      if (isOwn(here)) return light;
      vec4 before = screenToLast * here;
      if (before.w <= 0.0) return light;
      vec2 way = (vUv - (before.xy / before.w * 0.5 + 0.5)) * shutter;
      float far = length(way);
      if (far < 0.0008) return light;
      way *= min(1.0, MOST / far);
      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      vec3 plain = max(sceneLight(vUv), vec3(1e-4));
      vec3 sum = plain;
      float total = 1.0;
      for (int i = 0; i < BLUR; i++) {
        vec2 uv = vUv + way * ((float(i) + 0.5 + jitter) / float(BLUR) - 0.5);
        if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) || isOwn(onScreen(uv))) continue;
        sum += sceneLight(uv);
        total += 1.0;
      }
      return light * (sum / total) / plain;
    }
  #endif
  /** From the small picture, but only from pixels as far away as this one, so edges stay clean. */
  vec3 mirrorAt(vec2 uv) {
    float z = projection[3][2] / (texture2D(tDepth, uv).r * 2.0 - 1.0 + projection[2][2]);
    vec2 at = uv * mirrorSize, middle = floor(at) + 0.5;
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 9; i++) {
      vec2 spot = middle + vec2(i % 3 - 1, i / 3 - 1), off = spot - at;
      vec4 seen = textureLod(tMirror, spot / mirrorSize, 0.0);
      sum += vec4(seen.rgb, 1.0) * step(0.0, seen.a) * exp(-1.2 * dot(off, off)) / (0.02 + abs(seen.a - z) / z);
    }
    return sum.a > 0.0 ? sum.rgb / sum.a : vec3(0.0);
  }
  void main() {
    vec3 light = sceneLight(vUv);
    float share = (1.0 - texture2D(tScene, vUv).a) * mirror;
    if (share > 0.002) light = max(light + mirrorAt(vUv) * share, 0.0);
    light *= mix(1.0, texture2D(tShade, vUv).r, shade);
    #ifdef BLUR
      if (shutter > 0.0) light = smeared(light);
    #endif
    if (shafts.r > 0.0) light += shafts * texture2D(tShafts, vUv).r;
    // Around the lamp, not on it: there it would only change its colour.
    if (shine > 0.0) light += shine * texture2D(tShine, vUv).rgb / (1.0 + 4.0 * max(light.r, max(light.g, light.b)));
    gl_FragColor = sRGBTransferOETF(vec4(CustomToneMapping(light), 1.0));
  }`;

/** @param {THREE.WebGLRenderer} renderer @param {THREE.Scene} scene @param {THREE.PerspectiveCamera} camera */
export function createLastPass(renderer, scene, camera) {
  const quads = [];
  const targets = [];
  const quad = (fragmentShader, uniforms, defines = {}) => {
    const made = new FullScreenQuad(new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, defines, depthTest: false, depthWrite: false, toneMapped: false, uniforms,
    }));
    quads.push(made);
    return made;
  };
  const target = (options) => {
    const made = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...options });
    targets.push(made);
    return made;
  };

  const { shade: contact, mirror, bloom, shafts } = ULTRA;
  const picture = target({ type: THREE.UnsignedByteType, samples: ULTRA.samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(1, 1), colorSpace: THREE.SRGBColorSpace });
  // Three.js then ends materials as it does for the page: curve, sRGB, haze and see-through things alike.
  picture.isXRRenderTarget = true;
  // Materials write sRGB themselves; a texture of type sRGB would do it a second time. Eight bits, as the
  // page has, because the picture ends in the curve; 16 cost 0.9 ms more and looked the same.
  picture.texture.internalFormat = 'RGBA8';
  const small = { type: THREE.UnsignedByteType, format: THREE.RedFormat };
  const shadeA = target(small);
  const shadeB = target(small);
  const shaftsOnly = target(small);
  const mirrored = target({ magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const shineA = target();
  const shineB = target();

  const view = {
    tDepth: { value: picture.depthTexture }, texel: { value: new THREE.Vector2() },
    projection: { value: camera.projectionMatrix }, projectionInverse: { value: camera.projectionMatrixInverse },
  };
  const makeShade = quad(SHADE, view, { RADIUS: contact.radius.toFixed(2), SAMPLES: contact.samples, FAR: contact.far.toFixed(1) });
  const blurAcross = quad(BLUR, { ...view, tShade: { value: shadeA.texture }, across: { value: new THREE.Vector2() } });
  const blurDown = quad(BLUR, { ...view, tShade: { value: shadeB.texture }, across: { value: new THREE.Vector2() } });
  const tScene = { value: picture.texture };
  const makeMirror = quad(MIRROR, { ...shared, ...view, tScene, cameraWorld: { value: camera.matrixWorld }, haze: { value: new THREE.Vector2() } }, {
    DETAIL: 2, REACH: mirror.reach.toFixed(1), STEPS: mirror.steps, EDGE: mirror.edge.toFixed(3), NIGHT_MOST: mirror.nightMost.toFixed(2),
  });
  const makeShafts = quad(SHAFTS, { tDepth: view.tDepth, sun: { value: new THREE.Vector2() }, aspect: { value: 1 } }, { SAMPLES: shafts.samples, REACH: shafts.reach.toFixed(2) });
  const makeShine = quad(SHINE, { tScene, texel: view.texel, uGrade: shared.uGrade }, {
    FROM: bloom.threshold[0].toFixed(2), FULL: bloom.threshold[1].toFixed(2), MOST: bloom.most.toFixed(2),
  });
  const spreadAcross = quad(SPREAD, { tShine: { value: shineA.texture }, across: { value: new THREE.Vector2() } });
  const spreadDown = quad(SPREAD, { tShine: { value: shineB.texture }, across: { value: new THREE.Vector2() } });
  const join = quad(JOIN, {
    tShine: { value: shineA.texture }, shine: { value: 0 },
    tShafts: { value: shaftsOnly.texture }, shafts: { value: new THREE.Color(0, 0, 0) },
    ...view, tScene, tShade: { value: shadeA.texture }, tMirror: { value: mirrored.texture }, mirrorSize: { value: new THREE.Vector2() },
    screenToOwn: { value: new THREE.Matrix4() }, screenToLast: { value: new THREE.Matrix4() }, ownSize: { value: new THREE.Vector3() }, shutter: { value: 0 },
    shade: { value: 1 }, mirror: { value: 1 }, uGrade: shared.uGrade,
  });

  // Where every point of this picture was on the last one.
  const blur = { shutter: 0, cut: true, view: '', last: new THREE.Matrix4(), now: new THREE.Matrix4(), place: new THREE.Vector3(), turn: new THREE.Quaternion(), time: 0 };
  const ownAt = new THREE.Matrix4();
  const ONE = new THREE.Vector3(1, 1, 1);
  const [camAt, camTurn, camScale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  const followCamera = () => {
    const { uniforms } = join.material;
    camera.matrixWorld.decompose(camAt, camTurn, camScale);
    blur.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const { metres, turn } = MOTION_BLUR.jump;
    const cut = blur.cut || camAt.distanceTo(blur.place) > metres || camTurn.angleTo(blur.turn) > turn;
    const now = performance.now();
    const passed = Math.min(0.1, Math.max(0.004, (now - blur.time) / 1000));
    uniforms.shutter.value = cut ? 0 : blur.shutter * Math.min(1.5, 1 / 60 / passed);
    uniforms.screenToLast.value.copy(blur.now).invert().premultiply(blur.last);
    uniforms.screenToOwn.value.copy(blur.now).invert().premultiply(ownAt);
    blur.last.copy(blur.now);
    blur.place.copy(camAt);
    blur.turn.copy(camTurn);
    blur.time = now;
    blur.cut = false;
  };

  const size = new THREE.Vector2();
  const sunAt = new THREE.Vector4();
  /** Whether the sun is where it can send shafts into the picture, and how strong they are. */
  const placeSun = () => {
    const { value: color } = join.material.uniforms.shafts;
    const { x, y, z } = shared.uSunDir.value;
    sunAt.set(x, y, z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    const [from, to] = shafts.haze;
    const haze = Math.min(1, Math.max(0, (hazy - from) / (to - from)));
    const ahead = sunAt.w > 0 ? Math.min(1, sunAt.w * 3) : 0;
    color.copy(shared.uSunColor.value).multiplyScalar(shafts.strength * (0.35 + 0.65 * haze) * ahead * (1 - shared.uNight.value));
    if (sunAt.w <= 0 || color.r < 0.004) {
      color.setRGB(0, 0, 0);
      return false;
    }
    makeShafts.material.uniforms.sun.value.set((sunAt.x / sunAt.w) * 0.5 + 0.5, (sunAt.y / sunAt.w) * 0.5 + 0.5);
    makeShafts.material.uniforms.aspect.value = camera.aspect;
    const off = makeShafts.material.uniforms.sun.value;
    if (Math.abs(off.x - 0.5) > 1.3 || Math.abs(off.y - 0.5) > 1.3) color.setRGB(0, 0, 0);
    return color.r > 0;
  };
  let hazy = 0;
  const to = (where, q) => {
    renderer.setRenderTarget(where);
    q.render(renderer);
  };

  return {
    /** Switch one off to compare. */
    effects: { shade: true, mirror: true, shafts: true, bloom: true },
    get blurs() {
      return blur.shutter > 0;
    },
    /** @param {string} strength 'off', 'soft' or 'strong' */
    setBlur(strength) {
      blur.shutter = MOTION_BLUR.shutter[strength] ?? 0;
      blur.cut = true;
      const { defines } = join.material;
      if ('BLUR' in defines === blur.shutter > 0) return;
      if (blur.shutter > 0) Object.assign(defines, { BLUR: MOTION_BLUR.samples, MOST: MOTION_BLUR.most.toFixed(3) });
      else {
        delete defines.BLUR;
        delete defines.MOST;
      }
      join.material.needsUpdate = true;
    },
    /** @param {{ position: THREE.Vector3, rotation: THREE.Quaternion }} pose @param {object | null} body of the car, null on foot @param {string} view another one is a cut */
    keepSharp({ position, rotation }, body, view) {
      const { ownSize } = join.material.uniforms;
      ownAt.compose(position, rotation, ONE);
      if (body) ownSize.value.set(body.width / 2 + 0.3, 1.6, body.length / 2 + 0.25);
      else ownSize.value.set(0.75, 2.1, 0.75);
      ownAt.invert();
      if (view !== blur.view) blur.cut = true;
      blur.view = view;
    },
    /** @param {number} haze of the weather now, 0 to 1 */
    setHaze(haze) {
      hazy = haze;
    },
    resize() {
      const { x, y } = renderer.getDrawingBufferSize(size);
      const half = [Math.max(1, Math.round(x * contact.scale)), Math.max(1, Math.round(y * contact.scale))];
      picture.setSize(x, y);
      for (const t of [shineA, shineB]) t.setSize(Math.max(1, Math.round(x * bloom.scale)), Math.max(1, Math.round(y * bloom.scale)));
      spreadAcross.material.uniforms.across.value.set(1 / shineA.width, 0);
      spreadDown.material.uniforms.across.value.set(0, 1 / shineA.height);
      for (const t of [shadeA, shadeB]) t.setSize(...half);
      shaftsOnly.setSize(Math.max(1, Math.round(x * shafts.scale)), Math.max(1, Math.round(y * shafts.scale)));
      mirrored.setSize(Math.max(1, Math.round(x * mirror.scale)), Math.max(1, Math.round(y * mirror.scale)));
      join.material.uniforms.mirrorSize.value.set(mirrored.width, mirrored.height);
      view.texel.value.set(1 / x, 1 / y);
      blurAcross.material.uniforms.across.value.set(1 / half[0], 0);
      blurDown.material.uniforms.across.value.set(0, 1 / half[1]);
    },
    /** Compiles the shaders of the scene and of every pass, without holding up the page. */
    async compile() {
      // Without normals, as FullScreenQuad: with them it would be another shader.
      const plain = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal');
      const jobs = [];
      // A shader depends on where it draws to.
      const make = (where, what) => {
        renderer.setRenderTarget(where);
        jobs.push(renderer.compileAsync(what, camera));
      };
      make(picture, scene);
      const passes = [[shadeA, makeShade], [shadeB, blurAcross], [shadeA, blurDown], [mirrored, makeMirror], [shaftsOnly, makeShafts], [shineA, makeShine], [shineB, spreadAcross], [shineA, spreadDown], [null, join]];
      for (const [where, q] of passes) make(where, new THREE.Mesh(plain, q.material));
      renderer.setRenderTarget(null);
      await Promise.all(jobs);
    },
    render() {
      const { info } = renderer;
      info.autoReset = false; // count every pass of this frame together
      info.reset();
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);
      if (this.effects.shade) {
        to(shadeA, makeShade);
        to(shadeB, blurAcross);
        to(shadeA, blurDown);
      }
      if (this.effects.mirror) {
        makeMirror.material.uniforms.haze.value.set(scene.fog.near, scene.fog.far);
        to(mirrored, makeMirror);
      }
      if (this.effects.shafts) {
        if (placeSun()) to(shaftsOnly, makeShafts);
      } else join.material.uniforms.shafts.value.setRGB(0, 0, 0);
      join.material.uniforms.mirror.value = this.effects.mirror ? 1 : 0;
      join.material.uniforms.shade.value = this.effects.shade ? 1 : 0;
      if (blur.shutter > 0) followCamera();
      // By day nothing is drawn for it, and the same shader only skips one line.
      const shine = this.effects.bloom ? bloom.strength * shared.uNight.value : 0;
      join.material.uniforms.shine.value = shine;
      if (shine > 0) {
        to(shineA, makeShine);
        to(shineB, spreadAcross);
        to(shineA, spreadDown);
      }
      to(null, join);
      renderer.setRenderTarget(null);
      info.autoReset = true;
    },
    dispose() {
      for (const t of targets) t.dispose();
      picture.depthTexture.dispose();
      for (const q of quads) {
        q.material.dispose();
        q.dispose();
      }
    },
  };
}
