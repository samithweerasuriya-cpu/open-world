/**
 * Many states of one version on a single picture. Open the page with ?still=1&size=1280x720, then:
 *   await (await import('./sheet.js')).sheet([{ weather: 'rain', reflect: 'screen' }, ...])
 * Each state is a set of changes to today's picture. Click the sheet to remove it.
 */
import { EFFECTS } from './effects.js';

/** Today's picture. */
export const FIRST = { shadows: 'plain', ao: 'none', reflect: 'sky', color: 'plain', aa: '4' };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every choice of every effect, one at a time. */
export const eachEffect = (weather) => Object.entries(EFFECTS).flatMap(([name, choices]) =>
  Object.keys(choices).filter((id) => id !== FIRST[name]).map((id) => ({ weather, [name]: id })));

/**
 * @param {object[]} states
 * @param {{ columns?: number, width?: number, crop?: number[] }} options crop: left, top, width, height as shares of the picture
 * @returns {Promise<string[]>} per state: mean brightness and how far it is from the first, 0 to 255
 */
export async function sheet(states, { columns = 3, width = 480, crop = [0, 0, 1, 1] } = {}) {
  const { renderer, effects, weather } = window.lightTest;
  const source = renderer.domElement;
  const height = Math.round((width * source.height * crop[3]) / (source.width * crop[2]));
  const canvas = Object.assign(document.createElement('canvas'), { width: columns * width, height: Math.ceil(states.length / columns) * height });
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.font = '15px sans-serif';
  const report = [];
  let first = null;
  for (const [i, { weather: id, sky, ...changes }] of states.entries()) {
    weather.skyLight = sky === 'picture';
    if (id) weather.set(id);
    effects.set({ ...FIRST, ...changes });
    // Shaders, the previous picture and smoothing over frames all need a few pictures. The first
    // state waits longest: until its shaders are ready the page shows an older picture.
    for (let k = 0; k < (i ? 12 : 60); k++) {
      effects.draw();
      await pause(40);
    }
    effects.draw();
    const [x, y] = [(i % columns) * width, Math.floor(i / columns) * height];
    g.drawImage(source, crop[0] * source.width, crop[1] * source.height, crop[2] * source.width, crop[3] * source.height, x, y, width, height);
    const data = g.getImageData(x, y, width, height).data;
    first ??= data;
    let sum = 0, apart = 0;
    for (let p = 0; p < data.length; p++) {
      if (p % 4 === 3) continue;
      sum += data[p];
      apart += Math.abs(data[p] - first[p]);
    }
    const count = data.length * 0.75;
    const label = Object.values({ id, sky, ...changes }).filter(Boolean).join(' ');
    report.push(`${label}: ${(sum / count).toFixed(1)}, apart ${(apart / count).toFixed(2)}`);
    g.fillStyle = '#000a';
    g.fillRect(x, y, g.measureText(label).width + 12, 22);
    g.fillStyle = '#fff';
    g.fillText(label, x + 6, y + 16);
  }
  canvas.style.cssText = 'position:fixed;left:0;top:0;max-width:100vw;max-height:100vh;z-index:9';
  canvas.onclick = () => canvas.remove();
  document.body.append(canvas);
  window.lightSheet = canvas;
  return report;
}
