/** Time and weather for the light test: sun or lamps, a sky picture, haze and rain. */
import * as THREE from 'three';
import { createRng } from '../../src/core/rng.js';
import { streetLight } from '../../src/world/street-picture.js';
import { noise, NOISE_SIZE } from './textures.js';

/**
 * Colours are sRGB. `sun` is [colour, strength], aimed from `from`; `sky` is [overhead, horizon,
 * ground]; `grade` is exposure, saturation and shadows of the tone curve; `glow` brightens the sky
 * round the sun; `clouds` is how much of the sky they cover.
 */
export const WEATHER = {
  clear: { grade: [0.7, 1.1, 0.16], label: 'Clear day', sun: [0xfff0d8, 4], from: [16, 24, 30], sky: [0x4f7fae, 0xb9cbd6, 0x6f6b64], light: 2, clouds: 0.25, glow: 0.9, haze: [60, 420] },
  overcast: { grade: [0.8, 1.1, 0.16], label: 'Overcast', sun: [0xe9ecee, 0.7], from: [16, 30, 26], sky: [0x9aa3a9, 0xc3c8ca, 0x75726c], light: 2.3, clouds: 1, glow: 0.1, haze: [40, 260] },
  night: { grade: [0.7, 1.1, 0.16], label: 'Night', night: true, sun: null, sky: [0x070a12, 0x1c1e26, 0x0b0b0c], light: 2.5, clouds: 0.5, glow: 0, haze: [30, 240] },
  rain: { grade: [0.85, 1.1, 0.16], label: 'Rain', wet: true, sun: [0xdfe5ea, 0.35], from: [16, 30, 26], sky: [0x727b82, 0x9aa1a5, 0x55534f], light: 2, clouds: 1, glow: 0, haze: [15, 170] },
  'rain-night': { grade: [0.7, 1.1, 0.16], label: 'Rain at night', night: true, wet: true, sun: null, sky: [0x07090e, 0x1a1b20, 0x0a0a0b], light: 2.5, clouds: 1, glow: 0, haze: [15, 170] },
};

const LAMP = { color: 0xffc98a, strength: 260, angle: 1.05, reach: 30 };
const RAIN = { drops: 2600, width: 26, near: 2.5, height: 12, length: 0.42, speed: 11, thick: 0.006, across: [0.8, -0.6] }; // across: the camera's right
const SKY = { width: 512, height: 256 };
const LIGHT_BLUE = 0.4; // a street's walls and haze take most of the blue out of the light in the shade
const SUN_FULL = 1.5; // strength from which a street's walls give back all of the sun colour

/**
 * One picture of all directions, brighter than white allowed.
 * @param {(color: THREE.Color, dir: THREE.Vector3) => void} light writes what is seen along `dir`
 */
function pictureOfAll(light) {
  const data = new Uint16Array(SKY.width * SKY.height * 4);
  const color = new THREE.Color();
  const dir = new THREE.Vector3();
  for (let j = 0, i = 0; j < SKY.height; j++) {
    const up = ((j + 0.5) / SKY.height - 0.5) * Math.PI;
    for (let k = 0; k < SKY.width; k++, i += 4) {
      const turn = ((k + 0.5) / SKY.width - 0.5) * Math.PI * 2;
      light(color, dir.set(Math.cos(turn) * Math.cos(up), Math.sin(up), Math.sin(turn) * Math.cos(up)));
      [color.r, color.g, color.b, 1].forEach((c, q) => (data[i + q] = THREE.DataUtils.toHalfFloat(c)));
    }
  }
  const texture = new THREE.DataTexture(data, SKY.width, SKY.height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** The game's neutral street, in this weather's light. @param {keyof typeof WEATHER} id */
export function neutralStreet(id) {
  const { sun, from, sky, clouds, night } = WEATHER[id];
  const [zenith, horizon] = sky.map((hex) => new THREE.Color(hex));
  const cloud = (share) => ({ value: horizon.clone().multiplyScalar(share * (night ? 0.7 : 1)) });
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(...(from ?? [0, 1, 0])).normalize() },
    uSunColor: { value: sun ? new THREE.Color(sun[0]).multiplyScalar(Math.min(1, sun[1] / SUN_FULL)) : new THREE.Color(0) },
    uZenith: { value: zenith },
    uHorizon: { value: horizon },
    uCloudLight: cloud(1.37),
    uCloudDark: cloud(0.72),
    uCover: { value: clouds },
  };
  const seen = [0, 0, 0, 0];
  return pictureOfAll((color, dir) => color.fromArray(streetLight(seen, dir.x, dir.y, dir.z, uniforms)));
}

/** @param {number} [blue] how much of its colour to keep: 1 as seen, less for a sky that only lights */
function skyPicture({ sky, clouds, glow, from, night }, cloudNoise, blue = 1) {
  const [zenith, horizon, ground] = sky.map((hex) => {
    const color = new THREE.Color(hex);
    const grey = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
    return color.lerp(new THREE.Color(grey, grey, grey), 1 - blue);
  });
  const sun = from ? new THREE.Vector3(...from).normalize() : null;
  const cloud = new THREE.Color();
  return pictureOfAll((color, dir) => {
    const { y } = dir;
    if (y < 0) {
      color.lerpColors(horizon, ground, Math.min(1, -y * 12));
      return;
    }
    color.lerpColors(horizon, zenith, 1 - (1 - y) ** 3);
    // Clouds on a flat layer, so they crowd together toward the horizon.
    const u = Math.floor((dir.x / (y + 0.18)) * 70) & (NOISE_SIZE - 1);
    const v = Math.floor((dir.z / (y + 0.18)) * 70) & (NOISE_SIZE - 1);
    const n = cloudNoise[v * NOISE_SIZE + u];
    const from0 = 0.72 - 0.42 * clouds;
    const cover = Math.max(0, Math.min(1, (n - from0) / 0.2)) * Math.min(1, y * 6);
    cloud.copy(horizon).multiplyScalar(night ? 0.7 : 0.72 + 0.65 * n);
    color.lerp(cloud, cover * 0.8);
    if (sun) {
      const near = Math.max(0, dir.dot(sun));
      color.addScalar(glow * (near ** 8 * 0.18 + near ** 180 * 3));
    }
  });
}

/** Streaks in a box around the camera. Two copies stacked, so the fall never shows a gap. */
function createRain() {
  const rng = createRng('light-test', 'rain');
  // Triangles, not lines: a line is one pixel wide whatever the picture size.
  const points = new Float32Array(RAIN.drops * 2 * 9);
  const [rx, rz] = RAIN.across.map((v) => v * RAIN.thick);
  for (let i = 0; i < RAIN.drops; i++) {
    // None close to the eye: one drop there covers the picture.
    const turn = rng.range(0, 6.28), away = rng.range(RAIN.near, RAIN.width / 2);
    const x = Math.cos(turn) * away, z = Math.sin(turn) * away, y = rng.next() * RAIN.height;
    for (let copy = 0; copy < 2; copy++) {
      const low = y + copy * RAIN.height;
      points.set([x - rx, low, z - rz, x + rx, low, z + rz, x + 0.03, low + RAIN.length, z], (i * 2 + copy) * 9);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  const rain = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xb4c0c8, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
  rain.frustumCulled = false;
  return rain;
}

/**
 * @param {THREE.Scene} scene
 * @param {ReturnType<import('./corner.js').createCorner>} corner
 * @param {number} shadowMap pixels along one side
 */
export function createWeather(scene, corner, shadowMap) {
  const cloudNoise = noise('clouds', 6, 5);
  const pictures = {};
  const lights = {};
  const sun = new THREE.DirectionalLight();
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 110 });
  sun.target.position.set(-1, 0, -2);
  const sky = new THREE.HemisphereLight();
  const lamps = corner.lampHeads.map((head) => {
    const light = new THREE.SpotLight(LAMP.color, LAMP.strength, LAMP.reach, LAMP.angle, 0.6);
    light.position.copy(head);
    light.target.position.set(head.x, 0, head.z);
    return light;
  });
  // As in the game, one light throws shadows: the sun by day, the corner's lamp at night.
  for (const light of [sun, lamps[0]]) {
    light.castShadow = true;
    light.shadow.mapSize.set(shadowMap, shadowMap);
    light.shadow.normalBias = 0.04;
  }
  Object.assign(lamps[0].shadow.camera, { near: 0.5, far: LAMP.reach });
  // Shop windows light the pavement in front of them.
  const windows = [-14, -10, -6, -2].map((x) => {
    const light = new THREE.PointLight(0xffcf96, 9, 9);
    light.position.set(x, 2, 0.8);
    return light;
  });
  for (const light of [sun, ...lamps]) scene.add(light, light.target);
  scene.add(sky, ...windows);
  scene.fog = new THREE.Fog(0xffffff, 10, 100);
  const rain = createRain();
  scene.add(rain);

  const weather = {
    id: '',
    grade: [1, 1, 0.1],
    sun,
    rain,
    casters: [sun, lamps[0]],
    hasSun: false,
    /** @type {(() => void) | null} called after a change, for effects that follow the light */
    onChange: null,
    /** True: the sky picture lights everything. False: one colour from above, one from below. */
    skyLight: false,
    /** @param {keyof typeof WEATHER} id */
    set(id) {
      const w = WEATHER[id];
      weather.id = id;
      weather.grade = w.grade;
      sun.visible = weather.hasSun = Boolean(w.sun);
      if (w.sun) {
        sun.color.set(w.sun[0]);
        sun.intensity = w.sun[1];
        sun.position.set(...w.from).normalize().multiplyScalar(55).add(sun.target.position);
      }
      for (const light of [...lamps, ...windows]) light.visible = Boolean(w.night);
      pictures[id] ??= skyPicture(w, cloudNoise);
      scene.background = pictures[id];
      scene.environment = weather.skyLight ? (lights[id] ??= skyPicture(w, cloudNoise, LIGHT_BLUE)) : null;
      scene.environmentIntensity = w.light * 0.75;
      sky.visible = !weather.skyLight;
      sky.color.set(w.sky[0]).lerp(new THREE.Color(w.sky[1]), 0.5);
      sky.groundColor.set(w.sky[2]);
      sky.intensity = w.light;
      scene.fog.color.set(w.sky[1]);
      [scene.fog.near, scene.fog.far] = w.haze;
      corner.setWet(Boolean(w.wet));
      corner.setNight(Boolean(w.night));
      rain.visible = Boolean(w.wet);
      weather.onChange?.();
    },
    /** @param {number} time seconds @param {THREE.Vector3} eye */
    update(time, eye) {
      rain.position.set(eye.x, -((time * RAIN.speed) % RAIN.height), eye.z);
    },
  };
  return weather;
}
