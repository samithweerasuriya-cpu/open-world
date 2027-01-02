import * as THREE from 'three';
import { ATMOSPHERE, FIXED_DT, INDOORS, SEA_LEVEL, SHADOWS } from '../config.js';
import { createRng } from '../core/rng.js';
import { AIR_GLSL, shared, SHARED_GLSL } from './shader-kit.js';
import { createSkyline } from './skyline.js';
import { createStreetPicture } from './street-picture.js';
import { quayOf } from './plan-waterfront.js';
import { QUAY } from './terrain.js';
import { applyToneCurve } from './tone-curve.js';
import { ISLAND_GLSL, SEA_WAVES, WAVES_GLSL, wavePower } from './sea-waves.js';
import { createWaterCity, WATER_CITY } from './water-city.js';

const FLASH = 3.2;
const NIGHT_HAZE = 0.6; // of the view of a clear day that the night takes
const SHOWN_IN_FOG = { near: 4, far: 125 }; // metres in the thickest fog
const DEG = Math.PI / 180;

/**
 * Sky dome, sun, ambient light, fog, sea and gulls. Everything follows one settings object,
 * so `set({ sunElevation: 12, cloudCover: 0.4 })` changes the light, the clouds, the haze
 * and every reflection together. `follow(sky)` does the same for a sky that changes all the time, see daylight.js.
 */
export function createAtmosphere(scene, plan) {
  const settings = { ...ATMOSPHERE };
  scene.fog = new THREE.Fog(0xffffff, 150, 380);
  scene.background = new THREE.Color();
  const ambient = new THREE.HemisphereLight();
  const light = new THREE.DirectionalLight();
  light.shadow.normalBias = SHADOWS.normalBias;
  for (const lamp of [ambient, light]) lamp.layers.enable(INDOORS);
  scene.add(ambient, light, light.target);
  const dome = createDome(scene);
  const sea = createSea(scene, plan);
  createSkyline(scene, plan.seed);
  const gulls = createGulls(scene, plan);
  const street = createStreetPicture();
  shared.uStreet.value = street.texture;
  let texel = 1;
  let skin = false;
  let ahead = 0;
  let sunDistance = 150;
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();

  let flash = 0;
  let following = false; // the sky changes all the time, and the picture for reflections after it
  let view = 380; // metres until haze hides everything on a clear day
  const haze = () => {
    const { haze: share = 0 } = settings;
    const { fog } = scene;
    const clear = view * (1 - NIGHT_HAZE * shared.uNight.value);
    fog.near = view * -0.08 * (1 - share) + SHOWN_IN_FOG.near * share;
    fog.far = clear * 0.92 * (1 - share) + Math.min(view * 0.98, SHOWN_IN_FOG.far) * share;
  };
  const apply = () => {
    const { sunAzimuth, sunElevation } = settings;
    const flat = Math.cos(sunElevation * DEG);
    shared.uSunDir.value.set(Math.sin(sunAzimuth * DEG) * flat, Math.sin(sunElevation * DEG), -Math.cos(sunAzimuth * DEG) * flat);
    shared.uSunColor.value.set(settings.sunColor);
    shared.uZenith.value.set(settings.zenith);
    shared.uHorizon.value.set(settings.horizon);
    shared.uCloudLight.value.set(settings.cloudLight);
    shared.uCloudDark.value.set(settings.cloudDark);
    shared.uCover.value = settings.cloudCover;
    shared.uDaylight.value = settings.daylight;
    shared.uNight.value = settings.night ?? 0;
    shared.uWindows.value = settings.windows ?? 0.13;
    shared.uMist.value = settings.haze ?? 0;
    const visibility = (1 - shared.uNight.value) * (1 - shared.uMist.value) * (1 - 0.8 * settings.cloudCover);
    shared.uGlint.value = settings.golden ?? 0;
    shared.uAir.value.set(shared.uSunDir.value.x, shared.uSunDir.value.z).multiplyScalar(visibility);
    haze();
    shared.uGrade.value.set(settings.exposure, settings.saturation, settings.shadows);
    applyToneCurve(scene.fog.color.set(settings.horizon));
    scene.background.copy(scene.fog.color);
    ambient.color.set(settings.ambientSky);
    ambient.groundColor.set(settings.ambientGround);
    ambient.intensity = settings.ambientIntensity + flash * FLASH;
    light.color.set(settings.sunColor);
    light.intensity = settings.sunIntensity;
    // Under thick clouds a shadow is fainter than the eye can tell: then it is not drawn at all.
    const [none, full] = SHADOWS.faint;
    const { shadow } = light;
    shadow.intensity = Math.min(1, Math.max(0, (settings.sunIntensity / settings.ambientIntensity - none) / (full - none)));
    shared.uSkinLight.value = skin ? settings.golden ?? 0 : 0;
    shadow.radius = Math.min(SHADOWS.soft * (1 + 0.4 * (settings.golden ?? 0)) / texel, SHADOWS.spread);
    shadow.autoUpdate = shadow.intensity > 0;
  };

  const api = {
    settings,
    sea,
    /** Height of the ground that shadows fall on. */
    ground: 0,
    /** Lightning: a moment of light from everywhere, 0 to 1. */
    setFlash(share) {
      if (share === 0 && flash === 0) return;
      flash = share;
      ambient.intensity = settings.ambientIntensity + share * FLASH;
      shared.uFlash.value = share;
    },
    /** A sky from daylight.js. Reflections catch up over the next frames. */
    follow(sky) {
      Object.assign(settings, sky);
      apply();
      following = true;
    },
    set(changes) {
      Object.assign(settings, changes);
      apply();
      street.update(shared);
      following = false;
    },
    setQuality({ viewDistance, shadow: area, shaderDetail }) {
      skin = shaderDetail > 0;
      const simple = skin ? 0 : 1;
      if (dome.material.defines.SIMPLE_SKY !== simple) {
        dome.material.defines.SIMPLE_SKY = simple;
        dome.material.needsUpdate = true;
      }
      sea.setDetail(skin);
      shared.uSkinLight.value = skin ? settings.golden ?? 0 : 0;
      view = viewDistance;
      haze();
      light.castShadow = area !== null;
      if (!area) return;
      const { size, reach } = area;
      const { shadow } = light;
      const near = 1;
      // A wider square lies deeper as the sun sees it: these fit the tallest towers at its edges.
      const far = (330 * reach) / 56;
      sunDistance = (150 * reach) / 56;
      ahead = area.ahead;
      texel = (reach * 2) / size;
      Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near, far });
      shadow.camera.updateProjectionMatrix();
      shadow.bias = -SHADOWS.bias / (far - near); // counted in the map's depth
      shadow.radius = Math.min(SHADOWS.soft * (1 + 0.4 * (settings.golden ?? 0)) / texel, SHADOWS.spread);
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    },
    /** @param {THREE.Vector3} focus the player or their car @param {THREE.Camera} camera */
    update(dt, focus, camera) {
      shared.uTime.value += dt;
      if (following) street.follow(shared);
      dome.position.copy(camera.position);
      sea.follow(camera.position);
      gulls.visible = camera.position.x < 40;
      // Mostly in front of the camera: shadows behind it are never seen.
      const sun = shared.uSunDir.value;
      const { target } = light;
      forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      target.position.set(focus.x + forward.x * ahead, api.ground, focus.z + forward.z * ahead);
      // Move by whole texels as the sun sees them, so shadow edges do not crawl.
      right.set(sun.z, 0, -sun.x).normalize();
      up.crossVectors(sun, right);
      const across = target.position.dot(right);
      const along = target.position.dot(up);
      target.position.addScaledVector(right, Math.round(across / texel) * texel - across);
      target.position.addScaledVector(up, Math.round(along / texel) * texel - along);
      light.position.copy(target.position).addScaledVector(sun, sunDistance);
    },
  };
  api.set({});
  return api;
}

function createDome(scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.999999; // behind everything
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform float uFlash;
      ${AIR_GLSL}
      ${SHARED_GLSL}
      float layer(vec2 p) {
        vec2 wind = vec2(uTime * 0.0032, uTime * 0.0011);
        float n = texture2D(uNoise, p * 0.055 + wind).r * 0.58;
        n += texture2D(uNoise, p * 0.16 + wind * 1.9).g * 0.28;
        return n + texture2D(uNoise, p * 0.47 - wind).b * 0.14;
      }
      /** Rooftops on a far shore; original, only ever a hazy outline. */
      float roofs(float turn, float cells, float salt) {
        float id = floor(turn * cells);
        float h = hash1(vec2(id, salt));
        float tall = step(0.86, hash1(vec2(id, salt + 7.0)));
        float broad = texture2D(uNoise, vec2(turn * 3.0, salt * 0.13)).r;
        float step2 = step(0.45, fract(turn * cells)) * 0.25 * h;
        return (0.006 + 0.016 * h * broad + tall * 0.024 * broad) * (1.0 - step2);
      }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
        vec2 p = d.xz / (up + 0.13);
        float sun = max(dot(d, uSunDir), 0.0);
        #if SIMPLE_SKY == 0
        float high = texture2D(uNoise, p * vec2(0.035, 0.09) + uTime * 0.0007).a;
        col = mix(col, uCloudLight, 0.35 * smoothstep(0.45, 0.85, high));
        #endif
        float n = layer(p);
        #if SIMPLE_SKY == 1
          // One broad sample for the shadowed side of a cloud.
          float toSun = texture2D(uNoise, (p + uSunDir.xz * 0.35) * 0.055 + vec2(0.0032, 0.0011) * uTime).r;
        #else
          float toSun = layer(p + uSunDir.xz * 0.35);
        #endif
        float edge = 1.0 - uCover;
        float cloud = smoothstep(edge - 0.06, edge + 0.2, n);
        float lit = clamp(0.5 + (n - toSun) * 3.2, 0.0, 1.0);
        float thick = smoothstep(edge + 0.05, edge + 0.5, n);
        // Mostly by which side faces the sun: thin clouds would otherwise stay one flat grey.
        vec3 body = mix(uCloudLight, uCloudDark, clamp(thick * 0.95 - lit + 0.5, 0.0, 1.0));
        body += uSunColor * pow(sun, 7.0) * 0.2 * (1.0 - thick * 0.6);
        col = mix(col, body, cloud * 0.94);
        #define OPEN (1.0 - cloud * (0.55 + 0.45 * thick))
        if (uNight > 0.0) {
          // Stars: one in some of the cells of a grid around the camera.
          vec3 grid = d * 130.0;
          vec3 cell = floor(grid);
          float id = hash1(cell.xz + cell.y * 37.0);
          float star = step(0.985, id) * smoothstep(0.42, 0.05, length(grid - cell - 0.5)) * (0.35 + 0.65 * fract(id * 911.0));
          float moon = smoothstep(0.99968, 0.99978, sun) * (0.75 + 0.4 * texture2D(uNoise, d.xz * 9.0 + d.y * 5.0).g);
          col += (vec3(0.5, 0.55, 0.65) * star * smoothstep(0.08, 0.4, d.y) + vec3(0.95, 0.92, 0.82) * moon) * OPEN * max(0.0, uNight * 1.6 - 0.6);
        }
        col += uSunColor * (pow(sun, 5.0) * 0.1 + pow(sun, 90.0) * 0.55 * (1.0 - thick * 0.75)) * uDaylight;
        col = mix(uHorizon, col, smoothstep(0.015, 0.3, d.y));
        col = mix(col, uHorizon, uMist * (1.0 - 0.35 * d.y));
        // Far shore to the west and south-west, thinning toward the hills in the east.
        // Even the tallest back roof reaches only (0.006 + 0.016 + 0.024) * 1.25.
        if (d.y > 0.0 && d.y < 0.058) {
          float turn = atan(d.x, -d.z) / 6.2831853 + 0.5;
          float shore = smoothstep(0.32, 0.1, abs(turn - 0.25));
          float back = roofs(turn, 420.0, 3.0) * 1.25 * shore;
          float front = roofs(turn, 260.0, 11.0) * 0.8 * shore;
          float seen = 1.0 - min(1.0, uMist * 1.6);
          vec3 slate = uHorizon * vec3(0.62, 0.67, 0.72);
          col = mix(col, mix(uHorizon, slate, 0.3), step(0.0, d.y) * smoothstep(back, back - 0.0012, d.y) * shore * seen);
          col = mix(col, mix(uHorizon, slate, 0.55), step(0.0, d.y) * smoothstep(front, front - 0.0012, d.y) * shore * seen);
          if (uNight > 0.0 && d.y > 0.0) {
            vec2 room = vec2(turn * 2600.0, d.y * 900.0);
            float home = step(0.86, hash1(floor(room))) * step(max(abs(fract(room.x) - 0.5), abs(fract(room.y) - 0.5)), 0.32);
            col += vec3(0.5, 0.36, 0.18) * home * step(d.y, front - 0.002) * shore * uNight * seen;
          }
        }
        col += vec3(0.32, 0.36, 0.46) * uFlash * (0.4 + 0.6 * cloud);
        col = mix(uHorizon, col, smoothstep(0.0, 0.006, up));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += airTint(d) * (1.0 - smoothstep(0.0, 0.48, up));
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), material);
  dome.frustumCulled = false;
  dome.renderOrder = 50; // last of the opaque objects, so hidden sky costs nothing
  scene.add(dome);
  return dome;
}

/** Depth follows terrain.js: a gentle shelf, then the drop. */
function createSea(scene, plan) {
  const shoreX = plan.network.cityRect.x0 - 14;
  const quay = quayOf(plan.network.cityRect);
  const material = new THREE.ShaderMaterial({
    defines: { MIRRORED: 1 },
    uniforms: { ...shared, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uCity: { value: createWaterCity(plan) }, uShoreX: { value: shoreX }, uSeaLevel: { value: SEA_LEVEL }, uSeaTime: { value: 0 }, uWaves: { value: SEA_WAVES.calm }, uHull: { value: new THREE.Matrix4().makeTranslation(0, 1e4, 0) }, uQuay: { value: new THREE.Vector2(quay.z0, quay.z1) } },
    transparent: true,
    fog: true,
    vertexShader: `
      varying vec3 vWorld;
      varying vec2 vWave;
      uniform float uShoreX;
      ${WAVES_GLSL}
      #include <fog_pars_vertex>
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        if (vWorld.x < 400.0) vWorld.x = min(vWorld.x, uShoreX);
        // Further out the surface lies flat, and only its light tells of waves.
        float close = smoothstep(${SEA_WAVES.seen[1].toFixed(1)}, ${SEA_WAVES.seen[0].toFixed(1)}, length(vWorld.xz - cameraPosition.xz));
        vec3 wave = close > 0.0 ? seaWave(vWorld.xz) * close : vec3(0.0);
        vWorld.y += wave.x;
        vWave = wave.yz;
        vec4 mvPosition = viewMatrix * vec4(vWorld, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vWorld;
      varying vec2 vWave;
      uniform mat4 uHull;
      uniform float uShoreX, uSeaLevel;
      ${ISLAND_GLSL}
      uniform vec2 uQuay;
      uniform sampler2D uCity;
      ${SHARED_GLSL}
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWorld.xz;
        vec3 inHull = (uHull * vec4(vWorld, 1.0)).xyz; // no water inside the motorboat
        if (abs(inHull.y) < 1.2 && inHull.z < 2.62 && abs(inHull.x) < 0.84 * smoothstep(-2.75, -0.9, inHull.z)) discard;
        float dist = length(cameraPosition - vWorld);
        float s = uShoreX - vWorld.x;
        float bed = -0.1 - 1.1 * pow(clamp(s / 60.0, 0.0, 1.0), 1.3) - 8.0 * smoothstep(52.0, 150.0, s);
        bed -= ${QUAY.deep.toFixed(2)} * smoothstep(0.0, ${QUAY.wall.toFixed(1)}, s) * smoothstep(0.0, ${QUAY.fade.toFixed(1)}, min(p.y - uQuay.x, uQuay.y - p.y));
        float isle = offIsland(p);
        if (isle < 40.0) { // a little too far in: the ground hides it there
          bed = max(bed, -0.1 - 9.1 * smoothstep(-14.0, 34.0, isle + 7.0));
          s = min(s, isle + 30.0);
        }
        if (p.x > 420.0) {
          vec2 bank = (p - vec2(980.0,385.0)) / vec2(154.0,126.0);
          bed = -0.1 - 4.0 * clamp((1.0-dot(bank,bank))*4.0,0.0,1.0);
          s = 70.0;
        }
        float slowNoise = texture2D(uNoise, p * 0.021 + vec2(uTime * 0.004, 0.0)).g;
        float lap = 0.09 * sin(uTime * 0.7 + slowNoise * 7.0 + p.y * 0.05);
        float depth = uSeaLevel - bed + lap * smoothstep(1.2, 0.1, uSeaLevel - bed);
        if (depth < 0.0) discard;
        // Swell from the open sea, and three wave sets sliding over each other; calmer with distance.
        vec4 swell = texture2D(uNoise, p * vec2(0.021, 0.0085) + uTime * vec2(0.0085, 0.002));
        vec2 w1 = texture2D(uNoise, p * 0.034 + uTime * vec2(0.011, 0.006)).rg - 0.5;
        vec2 w2 = texture2D(uNoise, p * 0.11 + uTime * vec2(0.017, -0.013)).gb - 0.5;
        vec2 w3 = texture2D(uNoise, p * 0.37 - uTime * vec2(0.031, 0.02)).br - 0.5;
        float calm = 1.0 / (1.0 + dist * 0.012);
        vec2 slope = ((swell.rb - 0.5) * 0.26 + w1 * 0.3 + w2 * 0.34 * calm + w3 * 0.26 * calm) * (0.35 + 0.65 * smoothstep(0.0, 1.5, depth)) - vWave;
        vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
        vec3 view = normalize(vWorld - cameraPosition);
        vec3 r = reflect(view, n);
        r.y = abs(r.y);
        float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(-view, n), 0.0), 5.0);
        vec3 shallow = vec3(0.19, 0.2, 0.165);
        vec3 deep = vec3(0.05, 0.078, 0.078);
        vec3 body = mix(shallow, deep, smoothstep(0.1, 3.5, depth)) * uDaylight;
        vec3 sky = mix(uHorizon, uZenith, sqrt(r.y));
        sky = mix(sky, uCloudDark, 0.4 * texture2D(uNoise, r.xz * 0.2 + uTime * 0.0012).r);
        float mirrors = clamp(fresnel * 0.62, 0.0, 1.0);
        #if MIRRORED == 1
          // The city stands on the shore like a painted wall. Waves draw it long, as they lean mostly toward and away from the eye.
          vec3 m = reflect(view, normalize(vec3(slope.x * 0.3, 1.0, slope.y * 0.3)));
          m.y = max(m.y, 0.0);
          float open = 1.0 - min(1.0, uMist * 1.3);
          if (m.x > 0.02 && p.x < uShoreX) {
            float t = (uShoreX - p.x) / m.x;
            vec2 at = vec2(p.y + m.z * t, m.y * t) * vec2(${(1 / WATER_CITY.long).toFixed(6)}, ${(1 / WATER_CITY.high).toFixed(6)}) + vec2(0.5, 0.0);
            vec4 city = texture2D(uCity, at) * step(at.y, 1.0);
            float there = city.r * open * smoothstep(1100.0, 300.0, t);
            vec3 walls = mix(uHorizon, uZenith, 0.3) * (0.18 + 0.5 * city.g) + uSunColor * 0.1 * city.g * uGlint;
            // Windows go under in the night's haze as they do above the water, but not all the way.
            city.b *= max(1.0 - smoothstep(fogNear, fogFar, dist + t), 0.5);
            sky = mix(sky, walls, there);
            sky += vec3(1.5, 0.78, 0.3) * city.b * uNight * open;
            mirrors = mix(mirrors, min(1.0, mirrors * 1.25 + 0.05), max(there, city.b * uNight));
          } else if (m.x < 0.0 && p.x < uShoreX) {
            sky = mix(sky, uHorizon * vec3(0.5, 0.56, 0.62), 0.45 * open * smoothstep(0.06, 0.025, m.y) * smoothstep(0.0, 0.3, -m.x));
          }
        #endif
        vec3 col = mix(body, sky, mirrors);
        #if MIRRORED == 1
          if (uGlint > 0.0) {
            // A long path of sparks under the low sun.
            vec3 flat1 = vec3(1.0, 0.3, 1.0);
            float path = max(dot(normalize(r * flat1), normalize(uSunDir * flat1)), 0.0);
            col += uSunColor * uGlint * (0.5 * pow(path, 90.0) + 2.2 * smoothstep(0.9, 1.0, pow(path, 60.0) + 0.5 * (w3.x + w2.y)));
          }
        #endif
        col += uSunColor * pow(max(dot(r, uSunDir), 0.0), 180.0) * 0.6 * uDaylight;
        // Foam: a broken line at the edge, a second roller behind it, flecks further out.
        float lace = texture2D(uNoise, p * 0.4 + slope * 0.6).b * 0.6 + texture2D(uNoise, p * 1.3 - uTime * 0.01).g * 0.4;
        float edge = smoothstep(0.11, 0.0, depth);
        float roller = smoothstep(0.05, 0.0, abs(depth - 0.2 - 0.09 * sin(uTime * 0.5 + slowNoise * 9.0)));
        float foam = smoothstep(0.38, 0.62, lace + edge * 0.45 - 0.12) * max(edge, roller * 0.7);
        foam += 0.35 * smoothstep(0.67, 0.78, lace) * smoothstep(0.62, 0.75, texture2D(uNoise, p * 0.02 + uTime * 0.003).b) * calm;
        // Small white crests where the swell stands high.
        float high = swell.r * 0.6 + (w1.x + 0.5) * 0.4;
        foam += 0.7 * smoothstep(0.66, 0.76, high) * smoothstep(0.56, 0.7, lace) * smoothstep(1.5, 3.5, depth) * calm;
        // The quay's wall keeps the light off the water at its foot.
        col *= 1.0 - 0.45 * smoothstep(2.2, 0.0, s) * step(uQuay.x, p.y) * step(p.y, uQuay.y);
        col = mix(col, vec3(0.62, 0.64, 0.63) * uDaylight * (1.0 - 0.8 * uNight), clamp(foam, 0.0, 1.0));
        float alpha = clamp(smoothstep(0.0, 0.9, depth) * 0.75 + fresnel * 0.5 + foam + 0.12, 0.0, 0.98);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // The spread copies uniform objects by reference, so sky changes still reach the sea.
  const sea = new THREE.Mesh(createSeaGrid(), material);
  sea.position.y = SEA_LEVEL;
  sea.frustumCulled = false;
  sea.renderOrder = 2;
  scene.add(sea);
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(320, 260), material);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(980, SEA_LEVEL, 385);
  lake.renderOrder = 2;
  scene.add(lake);
  const { uSeaTime, uWaves, uHull } = material.uniforms;
  return {
    shoreX,
    /** Seconds of the waves, counted in fixed steps, and metres from the middle to the highest crest: physics reads the same. */
    time: 0,
    power: SEA_WAVES.calm,
    uniforms: { uSeaTime, uWaves, uShoreX: material.uniforms.uShoreX },
    /** Once per fixed step. @param {{ rain: number, storm: number }} weather */
    step(weather, dt) {
      this.time += dt;
      this.power += (wavePower(weather) - this.power) * Math.min(1, dt / 20);
    },
    /** What is on screen lies between the last two steps. */
    show(alpha) {
      uSeaTime.value = this.time - (1 - alpha) * FIXED_DT;
      uWaves.value = this.power;
    },
    /** The boat whose inside stays dry. @param {THREE.Matrix4} at */
    setHull(at) {
      uHull.value.copy(at).invert();
    },
    /** The grid goes with the camera in whole cells, so that its corners stay where they are in the water. */
    follow({ x, z }) {
      sea.visible = x < shoreX + 1400;
      sea.position.x = Math.round(Math.min(x, shoreX + 60) / GRID.cell) * GRID.cell;
      sea.position.z = Math.round(z / GRID.cell) * GRID.cell;
    },
    setDetail(on) {
      if (material.defines.MIRRORED === Number(on)) return;
      material.defines.MIRRORED = Number(on);
      material.needsUpdate = true;
    },
  };
}

/** Fine around the camera, where waves are seen, and ever coarser out to where haze ends the view. */
const GRID = { cell: 1.6, fine: 48, coarse: 16, reach: 1500 };
function createSeaGrid() {
  const lines = [];
  const from = GRID.cell * GRID.fine;
  const grow = (i) => from + GRID.cell * i + (GRID.reach - from - GRID.cell * GRID.coarse) * (i / GRID.coarse) ** 3;
  for (let i = GRID.coarse; i > 0; i--) lines.push(-grow(i));
  for (let i = -GRID.fine; i <= GRID.fine; i++) lines.push(i * GRID.cell);
  for (let i = 1; i <= GRID.coarse; i++) lines.push(grow(i));
  const n = lines.length;
  const position = new Float32Array(n * n * 3);
  const index = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    position.set([lines[i], 0, lines[j]], (j * n + i) * 3);
    if (i < n - 1 && j < n - 1) index.push(j * n + i, (j + 1) * n + i, j * n + i + 1, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A few gulls circling over the docks. Flight and wing beats run in the vertex shader. */
function createGulls(scene, plan) {
  const COUNT = 13;
  const base = new THREE.BufferGeometry();
  // x: span (-1..1), y: up, z: tail to beak. Two bent wings and a slim body.
  const wing = (s) => [
    [0, 0, -0.13], [s * 0.45, 0.06, -0.16], [s * 0.45, 0.06, 0.1],
    [0, 0, -0.13], [s * 0.45, 0.06, 0.1], [0, 0, 0.16],
    [s * 0.45, 0.06, -0.16], [s, 0, 0.06], [s * 0.45, 0.06, 0.1],
  ];
  const body = [[-0.05, 0, -0.1], [0, 0.02, -0.42], [0.05, 0, -0.1], [-0.05, 0, -0.1], [0.05, 0, -0.1], [0, 0.01, 0.4]];
  const points = [...wing(-1), ...wing(1), ...body].flat();
  base.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', base.getAttribute('position'));
  const rng = createRng(plan.seed, 'gulls');
  const orbit = [];
  const rate = [];
  for (let i = 0; i < COUNT; i++) {
    const z = i < 5 ? -100 + rng.range(-25, 25) : i < 9 ? 110 + rng.range(-30, 30) : rng.range(-330, 330);
    orbit.push(plan.network.cityRect.x0 - rng.range(25, 95), z, rng.range(9, 27), rng.range(9, 34));
    rate.push(rng.range(0, 6.28), rng.range(0.16, 0.34) * (rng.chance(0.5) ? 1 : -1));
  }
  geometry.setAttribute('orbit', new THREE.InstancedBufferAttribute(new Float32Array(orbit), 4));
  geometry.setAttribute('rate', new THREE.InstancedBufferAttribute(new Float32Array(rate), 2));
  geometry.instanceCount = COUNT;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    side: THREE.DoubleSide,
    fog: true,
    vertexShader: `
      attribute vec4 orbit;
      attribute vec2 rate;
      uniform float uTime;
      varying float vShade;
      #include <fog_pars_vertex>
      void main() {
        float a = rate.x + uTime * rate.y;
        float turn = sign(rate.y);
        vec3 centre = vec3(orbit.x + cos(a) * orbit.w, orbit.z + 2.5 * sin(a * 1.7 + rate.x), orbit.y + sin(a) * orbit.w * 0.7);
        vec3 ahead = normalize(vec3(-sin(a), 0.0, cos(a) * 0.7)) * turn;
        vec3 side = normalize(cross(ahead, vec3(0.0, 1.0, 0.0)));
        // Glide, then a burst of beats.
        float burst = smoothstep(0.1, 0.6, sin(uTime * 0.6 + rate.x * 3.0));
        float beat = sin(uTime * 9.0 + rate.x * 5.0) * burst * 0.55 + 0.12;
        vec3 p = position;
        p.y += abs(p.x) * beat;
        vec3 up = normalize(vec3(0.0, 1.0, 0.0) + side * -0.35 * turn);
        vec3 world = centre + (side * p.x + up * p.y - ahead * p.z) * 0.62;
        vShade = 0.55 + 0.45 * step(abs(position.x), 0.8);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying float vShade;
      uniform vec3 uCloudLight;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(uCloudLight * vShade * 0.95, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}
