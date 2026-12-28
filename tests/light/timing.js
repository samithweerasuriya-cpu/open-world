/**
 * Round L's times. `python tools/time_light.py` opens the page with ?time=<kind> in a visible
 * Chrome window, one load after another, and collects what `measure` returns:
 *   effects   every effect by itself, on and off in turn against the basic picture
 *   combos    COMBOS against the basic picture
 *   capacity  the largest extra load at which 60 fps still holds, a check that needs no timer.
 *             `ms` is the part of a 60 fps frame the picture takes away from that load: compare
 *             states by it, never by loops
 *   check     does the extra load work, and does it stay out of the picture's own time?
 *   memory    one state (?combo=<name>), held still while the script reads Chrome's graphics memory
 * With bits=8 the basic picture is today's, straight to the screen. Effects with passes of their own
 * still draw off-screen in 16 bits, so their cost then includes leaving the 8-bit path.
 * A fixed extra load after the timed picture keeps the graphics chip at full speed. So these times
 * compare with each other, not with the limits in CLAUDE.md.
 */
import * as THREE from 'three';
import { createBallast } from '../../src/debug/ballast.js';
import { eachEffect, FIRST } from './sheet.js';

export const COMBOS = {
  basic: {},
  cheap: { shadows: 'soft', ao: 'painted', reflect: 'street', color: 'curve' },
  'cheap, FXAA': { shadows: 'soft', ao: 'painted', reflect: 'street', color: 'curve', aa: 'fxaa' },
  middle: { shadows: 'soft', ao: 'screen', reflect: 'street', color: 'film', aa: 'fxaa' },
  'all good': { sky: 'picture', shadows: 'cascades', ao: 'screen', reflect: 'screen', color: 'film', aa: '4' },
  'all good, SMAA': { sky: 'picture', shadows: 'cascades', ao: 'screen', reflect: 'screen', color: 'film', aa: 'smaa' },
};
// About 14 ms on the reference laptop.
const LOOPS = 3500;
const STEADY = { frames: 50, late: 1.35, share: 0.1 }; // 60 fps holds if under a tenth of frames is late

const sorted = (list) => [...list].sort((a, b) => a - b);
const median = (list) => sorted(list)[list.length >> 1];
/** Average of the middle half: steadier than a median. */
const middle = (list) => {
  const part = sorted(list).slice(list.length >> 2, Math.ceil(list.length * 0.75));
  return part.reduce((a, b) => a + b, 0) / part.length;
};
const round = (v) => (typeof v === 'number' ? +v.toFixed(3) : v);

/** Takes over the page's drawing: timed picture, then the extra load. */
async function createClock(test) {
  const { renderer, gpuTimes } = test;
  const load = createBallast(renderer, LOOPS);
  const clock = { load, loaded: true, draw: test.effects.draw, cpu: [], gaps: [] };
  let last = 0;
  let onFrame = null;
  renderer.setAnimationLoop((now) => {
    if (last) clock.gaps.push(now - last);
    last = now;
    test.weather?.update(0.4, test.camera.position);
    const started = performance.now();
    if (clock.draw) test.frame(clock.draw);
    clock.cpu.push(performance.now() - started);
    if (clock.loaded) load.draw();
    onFrame?.();
  });
  clock.frames = (count) => new Promise((resolve) => {
    onFrame = () => {
      if (--count > 0) return;
      onFrame = null;
      resolve();
    };
  });
  /** GPU and CPU time of the picture as it is now. */
  clock.sample = async (count = 12, skip = 9) => {
    await clock.frames(skip);
    gpuTimes.length = clock.cpu.length = 0;
    for (let waited = 0; gpuTimes.length < count; waited++) {
      if (waited > 40) throw new Error('No GPU times');
      await clock.frames(6);
    }
    return { gpu: middle(gpuTimes), cpu: middle(clock.cpu) };
  };
  return clock;
}

/** Cost of each change against the basic picture around it, and the longest frame at first use. */
async function against(clock, states, show, { rounds = 2, base = {} } = {}) {
  show(base);
  await clock.frames(60);
  const result = { basic: [] };
  const first = {};
  for (let r = 0; r < rounds; r++) {
    let before = await clock.sample();
    for (const [name, state] of states) {
      clock.gaps.length = 0;
      const started = performance.now();
      show(state);
      const setMs = performance.now() - started;
      await clock.frames(20);
      if (!r) first[name] = { longestFrame: round(Math.max(...clock.gaps)), set: round(setMs) };
      const during = await clock.sample();
      show(base);
      await clock.frames(6);
      const after = await clock.sample();
      (result[name] ??= []).push([during.gpu - (before.gpu + after.gpu) / 2, during.cpu - (before.cpu + after.cpu) / 2]);
      result.basic.push([before.gpu, before.cpu]);
      before = after;
    }
  }
  const costs = {};
  for (const [name, list] of Object.entries(result)) {
    const gpu = list.map((v) => v[0]);
    costs[name] = { gpu: round(median(gpu)), apart: round(Math.max(...gpu) - Math.min(...gpu)), cpu: round(median(list.map((v) => v[1]))), ...first[name] };
  }
  return costs;
}

/** The largest extra load at which nearly every frame is on time. */
async function capacity(clock) {
  const holds = async (loops) => {
    clock.load.loops = loops;
    await clock.frames(12);
    clock.gaps.length = 0;
    await clock.frames(STEADY.frames);
    return clock.gaps.filter((gap) => gap > (1000 / 60) * STEADY.late).length < STEADY.frames * STEADY.share;
  };
  let low = 0;
  let high = 2000;
  while (high < LOOPS * 8 && await holds(high)) [low, high] = [high, high * 2];
  if (!low && !await holds(0)) return 0;
  while (high - low > Math.max(60, low * 0.015)) {
    const between = Math.round((low + high) / 2);
    if (await holds(between)) low = between;
    else high = between;
  }
  clock.load.loops = LOOPS;
  return low;
}

/** @returns {Promise<object>} the figures of one page load */
export async function measure(kind, params, test = window.lightTest) {
  const { effects, weather, renderer } = test;
  await document.fonts?.ready;
  const built = performance.now();
  const clock = await createClock(test);
  const possible = Object.entries(COMBOS);
  const show = ({ sky, weather: _, ...changes }) => {
    const picture = sky === 'picture';
    if (weather.skyLight !== picture) {
      weather.skyLight = picture;
      weather.set(weather.id);
    }
    effects.set({ ...FIRST, ...changes });
  };
  clock.loaded = false;
  await clock.frames(40);
  clock.gaps.length = 0;
  await clock.frames(60);
  const frameMs = round(median(clock.gaps));
  clock.loaded = kind !== 'memory';
  // An empty picture, not none: Chrome waits for the chip only if the page itself is drawn.
  const empty = new THREE.Scene();
  const drawEmpty = () => renderer.render(empty, test.camera);
  const canvas = renderer.domElement;
  const report = { builtIn: Math.round(built / 1000), kind, version: 'webgl', backend: test.backend, weather: weather.id, bits: params.get('bits') ?? '16', size: `${canvas.width}x${canvas.height}`, frameMs, visible: document.visibilityState };

  if (kind === 'effects') {
    const states = eachEffect().map((s) => [Object.entries(s).filter(([, v]) => v).map((e) => e.join(' ')).join(), s]);
    report.costs = await against(clock, [['sky picture', { sky: 'picture' }], ...states], show);
  } else if (kind === 'combos') {
    report.costs = await against(clock, possible.slice(1), show, { rounds: 3 });
  } else if (kind === 'capacity') {
    report.loops = {};
    const { draw } = clock;
    clock.draw = drawEmpty;
    report.loops.nothing = await capacity(clock);
    clock.draw = draw;
    for (const [name, state] of possible.filter(([n]) => ['basic', 'middle', 'all good, SMAA', ...(report.bits === '8' ? ['cheap', 'cheap, FXAA'] : [])].includes(n))) {
      show(state);
      await clock.frames(60);
      report.loops[name] = await capacity(clock);
    }
    report.ms = Object.fromEntries(Object.entries(report.loops).map(([name, n]) => [name, round((1000 / 60) * (1 - n / report.loops.nothing))]));
  } else if (kind === 'check') {
    const { draw } = clock;
    report.check = [];
    for (const loops of [500, 1500, 3500, 5000]) {
      clock.load.loops = loops;
      clock.draw = draw;
      clock.loaded = true;
      clock.gaps.length = 0;
      const picture = await clock.sample();
      const gap = median(clock.gaps);
      clock.draw = () => {
        drawEmpty();
        clock.load.draw();
      };
      clock.loaded = false;
      const extra = await clock.sample();
      report.check.push({ loops, picture: round(picture.gpu), extra: round(extra.gpu), gap: round(gap) });
    }
  } else if (kind === 'memory') {
    show(COMBOS[params.get('combo')]);
    report.combo = params.get('combo');
    await clock.frames(150);
    report.info = { ...renderer.info.memory };
    report.heapMB = round(performance.memory?.usedJSHeapSize / 1e6);
  }
  return report;
}

/** Hand the figures to the script that opened this page, and go where it says next. */
export async function measureAndReport(params) {
  let report;
  try {
    report = await measure(params.get('time'), params);
  } catch (error) {
    report = { kind: params.get('time'), version: 'webgl', error: String(error?.stack ?? error) };
  }
  report.seconds = Math.round(performance.now() / 1000);
  report.load = params.get('load');
  document.getElementById('status').textContent = JSON.stringify(report, null, 1);
  const reply = await fetch('./report', { method: 'POST', body: JSON.stringify(report) });
  if (!reply.ok) return;
  const next = await reply.text();
  if (next) location.replace(next);
}
