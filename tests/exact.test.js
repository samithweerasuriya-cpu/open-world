import { planFinds } from '../src/activities/finds.js';
import { planMoreRuns, planTraps } from '../src/activities/more-runs.js';
import { planCourse, planCourses } from '../src/activities/race-course.js';
import * as exact from '../src/core/exact-math.js';
import { createRng } from '../src/core/rng.js';
import { createRoutes } from '../src/traffic/routes.js';
import { createPavements } from '../src/walkers/pavements.js';
import { createPlaces } from '../src/walkers/places.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { courseStarts, planLocations, runStarts } from '../src/world/locations.js';
import { planRuns } from '../src/activities/side-runs.js';
import { assert } from './run.js';

/** Browsers may differ in the last digits of these. */
const LOOSE = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'pow', 'cbrt', 'hypot'];
const float = new Float64Array(1);
const bits = new BigInt64Array(float.buffer);
const nudged = (value, by) => {
  if (!Number.isFinite(value) || value === 0) return value;
  float[0] = value;
  bits[0] += BigInt(by);
  return float[0];
};

/** Run something as in a browser whose Math is one last digit off, now and then. */
function withLooseMath(seed, run) {
  const rng = createRng(seed, 'loose');
  const real = {};
  for (const name of LOOSE) {
    real[name] = Math[name];
    Math[name] = (...values) => nudged(real[name](...values), rng.int(-1, 1));
  }
  try {
    return run();
  } finally {
    Object.assign(Math, real);
  }
}

function cityOf(seed) {
  const plan = createCityPlan(seed);
  const course = planCourse(plan);
  const places = planLocations(plan, course);
  const courses = planCourses(plan, course, runStarts(places));
  const newer = [courses, planMoreRuns(plan, [...places, ...courseStarts(courses)]), planTraps(plan), planFinds(plan)];
  const { graph, blocks, segments, junctions } = plan.network;
  const chunks = [...plan.chunks.values()];
  const ground = [];
  for (let x = -500; x < 520; x += 37) for (let z = -500; z < 520; z += 41) ground.push(plan.terrain.height(x, z));
  const routes = createRoutes(plan.network);
  const pavements = createPavements(plan);
  const things = createPlaces(plan, pavements);
  const drives = [];
  const strolls = [];
  for (let i = 1; i <= 30; i++) {
    const [from, to] = [(i * 37) % routes.lanes.length, (i * 101) % routes.lanes.length];
    drives.push(routes.find(from, to, () => true, (way) => 1 + 0.35 * Math.abs(exact.sin(way * 12.9898 + i))));
    const [a, b] = [things[(i * 53) % things.length], things[(i * 211) % things.length]];
    strolls.push(pavements.route(a, b)?.map((leg) => (leg.walk ? [leg.walk.id, pavements.cut(leg.walk, leg.from, leg.length, leg.back)] : leg.crossing.id)));
  }
  return {
    drives, strolls, kerbs: routes.kerbPlaces(plan.parking).map(({ lane, ...spot }) => [lane.id, spot]),
    pavements: [pavements.walks.map((walk) => [walk.points, walk.length]), pavements.crossings.map((c) => c.line)], things: things.map(({ type, x, z, dirX, dirZ, s }) => [type, x, z, dirX, dirZ, s]),
    buildings: chunks.map((c) => [c.buildings, c.structures, c.markings, c.decals]), props: chunks.map((c) => c.props),
    parking: [plan.parking, plan.spawn], places, activities: planRuns(plan, places), newer, course, lanes: graph, streets: [blocks, segments, junctions], ground,
  };
}

/** The code that decides a city, found by following the imports. A race only reads it, of the props only the sizes count, and the others draw it. */
async function sources(start) {
  const [found, open] = [new Map(), start.map((path) => new URL(path, import.meta.url).href)];
  const OUTSIDE = /\/(activities\/race|config|names|world\/geo-builder|world\/shader-kit|world\/prop-behaviour)\.js$|\/lib\/|\/core\/exact-math\.js$/;
  while (open.length) {
    const url = open.pop().split('?')[0];
    if (found.has(url) || OUTSIDE.test(url)) continue;
    const text = await (await fetch(url)).text();
    found.set(url, text);
    for (const [, path] of text.matchAll(/from .(\.[^']+)'/g)) open.push(new URL(path, url).href);
  }
  return found;
}

export default async function (test) {
  await test('exact maths agrees with the browser to the last digits', () => {
    const rng = createRng(3, 'exact');
    const near = (a, b, what) => assert(Math.abs(a - b) <= 4e-16 * Math.max(Math.abs(a), 1e-3) * 4, `${what}: ${a} and ${b}`);
    for (let i = 0; i < 4000; i++) {
      const [a, b, c] = [rng.range(-60, 60), rng.range(-300, 300), rng.range(-1, 1)];
      for (const name of ['sin', 'cos']) assert(Math.abs(exact[name](a) - Math[name](a)) < 3e-16, `${name} ${a}`);
      near(exact.atan2(a, b), Math.atan2(a, b), 'atan2');
      near(exact.hypot(a, b), Math.hypot(a, b), 'hypot');
      near(exact.acos(c), Math.acos(c), 'acos');
      near(exact.pow(Math.abs(c), 1.3), Math.abs(c) ** 1.3, 'pow');
    }
    for (const [y, x] of [[0, 1], [0, -1], [-0, 1], [-0, -1], [0, 0], [-0, 0], [0, -0], [-0, -0], [1, 0], [-1, 0], [3, 3], [-2, 2], [5, -5]]) assert(Object.is(exact.atan2(y, x), Math.atan2(y, x)), `atan2 ${y}, ${x}`);
    // Digits every browser must give, whatever its own Math does.
    assert(exact.sin(1) === 0.8414709848078965 && exact.cos(1) === 0.5403023058681398 && exact.atan2(1, 2) === 0.4636476090008061, 'other digits');
  });

  await test('code that decides the city uses no maths a browser may round its own way', async () => {
    const files = await sources(['../src/world/city-plan.js', '../src/world/locations.js', '../src/activities/race-course.js', '../src/activities/side-runs.js', '../src/activities/more-runs.js', '../src/activities/finds.js', '../src/roads/nearest-road.js', '../src/roads/junction-rules.js', '../src/traffic/routes.js', '../src/walkers/pavements.js', '../src/walkers/places.js']);
    for (const name of ['city-plan', 'plan-blocks', 'plan-places', 'polygon', 'terrain', 'road-network', 'street-plan', 'lane-graph', 'polyline', 'race-course', 'route-graph', 'side-runs', 'more-runs', 'finds', 'locations', 'routes', 'pavements', 'places']) assert([...files.keys()].some((url) => url.endsWith(`/${name}.js`)), `${name} was not looked at`);
    const wrong = new RegExp(`Math\\.(${LOOSE.join('|')}|random)\\b|\\*\\*`);
    for (const [url, text] of files) {
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/ .*$/gm, '');
      const line = code.split('\n').find((l) => wrong.test(l));
      assert(!line, `${url.split('/src/')[1]}: ${line?.trim()}`);
    }
  });

  await test('forty cities are the same in a browser that rounds differently', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const [one, other] = [cityOf(seed), withLooseMath(seed, () => cityOf(seed))];
      for (const part of Object.keys(one)) assert(JSON.stringify(one[part]) === JSON.stringify(other[part]), `seed ${seed}: ${part} differ`);
      await new Promise((resolve) => setTimeout(resolve));
    }
  });
}
