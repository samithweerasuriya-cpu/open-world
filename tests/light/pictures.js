/**
 * Round L's pictures. `python tools/light_pictures.py` opens the page with ?pictures=corner once per
 * version, and with ?pictures=game-<level> for the game as it looks today; every picture is sent to it.
 */
import { COMBOS } from './timing.js';
import { eachEffect, FIRST } from './sheet.js';
import { WEATHER } from './weather.js';

const SHOWN = ['basic', 'cheap, FXAA', 'middle', 'all good, SMAA'];
/** Weather in which every effect is also shown by itself. */
const ALONE = ['clear', 'rain-night'];
const GAME = ['downtown', 'dock', 'boardwalk'];
/** Two recordings must be this alike, 0 to 255: now and then a first one is too bright. */
const ALIKE = 0.4;
const TRIES = 8;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const small = Object.assign(document.createElement('canvas'), { width: 480, height: 270 }).getContext('2d', { willReadFrequently: true });

/** Record until two in a row agree, then send. @returns {Promise<object>} what the script prints */
async function record(name, source, draw) {
  let before = null;
  let apart = Infinity;
  let tries = 0;
  while (apart > ALIKE && tries++ < TRIES) {
    for (let k = 0; k < 15; k++) {
      draw();
      await pause(30);
    }
    draw();
    small.drawImage(source, 0, 0, 480, 270);
    const now = small.getImageData(0, 0, 480, 270).data;
    if (before) apart = now.reduce((sum, v, i) => sum + Math.abs(v - before[i]), 0) / (now.length * 0.75);
    before = now;
  }
  draw();
  // Copied at once: a WebGL canvas may be empty again after the frame.
  const copy = Object.assign(document.createElement('canvas'), { width: source.width, height: source.height });
  copy.getContext('2d').drawImage(source, 0, 0);
  const blob = await new Promise((resolve) => copy.toBlob(resolve, 'image/jpeg', 0.9));
  const mean = before.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / (before.length * 0.75);
  const reply = await fetch(`./picture?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  if (!reply.ok) throw new Error(`Not saved: ${name}`);
  return { name, size: `${copy.width}x${copy.height}`, mean: +mean.toFixed(1), apart: +apart.toFixed(2), tries, steady: apart <= ALIKE };
}

async function corner() {
  const { renderer, effects, weather } = window.lightTest;
  const list = [];
  const states = Object.keys(WEATHER).flatMap((id) => [
    ...SHOWN.map((name) => [id, name, COMBOS[name]]),
    ...(ALONE.includes(id)
      ? [['sky picture', { sky: 'picture' }], ...eachEffect().map((s) => [Object.entries(s).filter(([, v]) => v)[0].join(' '), s])]
        .map(([name, s]) => [id, name, s]) : []),
  ]);
  await pause(3000);
  for (const [id, name, { sky, weather: _, ...changes }] of states) {
    weather.skyLight = sky === 'picture';
    weather.set(id);
    effects.set({ ...FIRST, ...changes });
    list.push(await record(`webgl/${id}/${name}`, renderer.domElement, effects.draw));
  }
  return list;
}

/** The game itself, in a frame of its own at the size of the other pictures. @param {string} level */
async function game(level) {
  const frame = Object.assign(document.createElement('iframe'), { src: `../../?debug=1&quality=${level}` });
  frame.style.cssText = 'position:fixed;left:0;top:0;border:0;width:1920px;height:1080px';
  document.body.append(frame);
  const started = performance.now();
  while (!frame.contentWindow.openWorld?.player) {
    if (performance.now() - started > 30000) {
      const { performance: loads, document: page } = frame.contentWindow;
      const failed = loads.getEntriesByType('resource').filter((e) => e.responseStatus !== 200).map((e) => `${e.name} ${e.responseStatus}`);
      throw new Error(`The game did not start: ${page.body.innerText.slice(0, 200)} ${failed.join(', ')}`);
    }
    await pause(300);
  }
  await pause(8000);
  const world = frame.contentWindow.openWorld;
  // Loaded by the frame itself, so that `document` and `window` in it are the game's.
  const script = frame.contentDocument.createElement('script');
  script.type = 'module';
  script.textContent = `import { pose } from ${JSON.stringify(new URL('../shots.js', import.meta.url).href)}; window.pose = pose;`;
  frame.contentDocument.head.append(script);
  while (!frame.contentWindow.pose) await pause(100);
  const { pose } = frame.contentWindow;
  const list = [];
  for (const spot of GAME) {
    pose(spot);
    await pause(5000);
    world.loop.paused = true; // or clouds and water move on between two recordings
    list.push(await record(`game/${level}/${spot}`, world.renderer.domElement, () => world.renderer.render(world.scene, world.camera)));
  }
  return list;
}

/** @param {string} kind `corner`, or `game-` and a quality level */
export async function sendPictures(kind) {
  let report;
  try {
    const pictures = await (kind.startsWith('game-') ? game(kind.slice(5)) : corner());
    const gl = document.createElement('canvas').getContext('webgl2');
    report = { version: kind, backend: window.lightTest?.backend, chip: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER), pictures };
  } catch (error) {
    report = { version: kind, error: String(error?.stack ?? error) };
  }
  await fetch('./finished', { method: 'POST', body: JSON.stringify(report) });
}
