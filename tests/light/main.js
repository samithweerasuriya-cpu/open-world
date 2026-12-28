/**
 * Round L, light test: ./tests/light/
 *   weather=clear|overcast|night|rain|rain-night
 *   sky=picture   light everything with the sky picture instead of two colours
 *   shadows, ao, reflect, color, aa   effects, with the choices listed in effects.js
 *   bits=8        8 bits per colour instead of 16, for the picture and the effects without passes of their own
 *   size=1920x1080 fixed picture size;  still=1  stop the rain;  panel=0  hide the buttons
 *   pictures=...  send pictures to a script: see pictures.js
 *   time=...      measure instead of show: see timing.js
 * The buttons change the address too, so every state has a link. `lightTest` is on `window`.
 */
import * as THREE from 'three';
import { createCorner } from './corner.js';
import { createEffects, EFFECTS } from './effects.js';
import { createTestRenderer } from './renderers.js';
import { createWeather, WEATHER } from './weather.js';

const params = new URLSearchParams(location.search);
const status = document.getElementById('status');
const controls = document.getElementById('controls');
document.getElementById('panel').hidden = params.get('panel') === '0';

/** A row of links. Without `apply` a choice reloads the page; with it, it takes effect at once. */
function addChoices(name, choices, fallback, apply) {
  const row = document.createElement('div');
  const links = Object.entries(choices).map(([id, label]) => {
    const link = document.createElement('a');
    link.textContent = label;
    link.onclick = (event) => {
      event.preventDefault();
      params.set(name, id);
      if (!apply) return location.assign(`?${params}`);
      history.replaceState(null, '', `?${params}`);
      apply(id);
      refresh();
    };
    link.href = '#';
    row.append(link);
    return [id, link];
  });
  const refresh = () => links.forEach(([id, link]) => (link.className = id === (params.get(name) ?? fallback) ? 'on' : ''));
  refresh();
  controls.append(row);
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const nextPaint = () => new Promise((resolve) => setTimeout(resolve, 30));

const fixed = params.get('size')?.split('x').map(Number);
function fit(renderer, camera) {
  const resize = () => {
    const [width, height] = fixed ?? [innerWidth, innerHeight];
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
}

/** Draw for as long as the page is open, and show the graphics time twice a second. */
function run(test, update, draw) {
  let shown = 0;
  test.renderer.setAnimationLoop((now) => {
    update(now);
    test.frame(draw);
    window.lightTest.frames++;
    if (now - shown < 500) return;
    shown = now;
    const recent = test.gpuTimes.splice(0);
    window.lightTest.gpuMs = recent.length ? median(recent) : null;
    status.textContent = `Running on ${test.backend}\nGPU ${recent.length ? `${window.lightTest.gpuMs.toFixed(2)} ms` : test.canTime ? 'time pending' : 'time not available'}`;
  });
}

async function start() {
  status.textContent = 'Building the corner';
  await nextPaint();
  const canvas = document.getElementById('view');
  const test = createTestRenderer(canvas, { halfFloat: params.get('bits') !== '8' });
  const { renderer } = test;
  const scene = new THREE.Scene();
  const corner = createCorner(scene);
  const weather = createWeather(scene, corner, 1536);
  weather.skyLight = params.get('sky') === 'picture';
  weather.set(params.get('weather') in WEATHER ? params.get('weather') : 'clear');
  addChoices('weather', Object.fromEntries(Object.entries(WEATHER).map(([id, w]) => [id, w.label])), 'clear', weather.set);
  addChoices('sky', { colours: 'Sky as two colours', picture: 'Sky picture as light' }, 'colours', (id) => {
    weather.skyLight = id === 'picture';
    weather.set(weather.id);
  });

  const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 400);
  camera.position.set(7.4, 1.75, 11.2);
  camera.lookAt(-2.2, 2.3, -1.5);
  fit(renderer, camera);
  const effects = createEffects(test, scene, camera, corner, weather);
  for (const [name, choices] of Object.entries(EFFECTS)) {
    if (params.get(name) in choices) effects.options[name] = params.get(name);
    addChoices(name, choices, effects.options[name], (id) => effects.set({ [name]: id }));
  }
  effects.set();
  addEventListener('resize', effects.resize);
  window.lightTest = { ...test, scene, camera, corner, weather, effects, frames: 0 };
  const still = params.get('still') === '1';
  run(test, (now) => weather.update(still ? 0.4 : now / 1000, camera.position), effects.draw);
}

async function startTiming() {
  await start();
  if (params.has('pictures')) return (await import('./pictures.js')).sendPictures(params.get('pictures'));
  if (!params.has('time')) return;
  const { measureAndReport } = await import('./timing.js');
  await measureAndReport(params);
}

startTiming().catch((error) => {
  status.textContent = `Could not start: ${error.message}`;
  throw error;
});
