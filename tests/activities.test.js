import { readRunChallenge, runLink } from '../src/activities/challenge.js';
import { BOAT_RULES, createFinds, createFound, isFind, NOT_KEPT_FIND, PHOTO_RULES, planFinds } from '../src/activities/finds.js';
import { moreLocations, planMoreRuns, planTraps } from '../src/activities/more-runs.js';
import { planCourse, planCourses } from '../src/activities/race-course.js';
import { challengeText, createRunRecords, createSideRuns, planRuns, resultText, RUN_KINDS } from '../src/activities/side-runs.js';
import { FINDS, MAP, RUNS } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { LOCATION_TYPES, PLACE_NAMES } from '../src/names.js';
import { nearestRoad } from '../src/roads/nearest-road.js';
import { createSpeedTraps } from '../src/activities/speed-traps.js';
import { NOT_KEPT } from '../src/activities/race.js';
import { spreadMarkers } from '../src/ui/map-markers.js';
import { createRng, hashSeed } from '../src/core/rng.js';
import { createSave } from '../src/save/save.js';
import { readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { cornersOf } from '../src/world/footprint.js';
import { courseStarts, placesForRuns, planLocations, runStarts } from '../src/world/locations.js';
import { insidePolygon } from '../src/world/polygon.js';
import { assert } from './run.js';

const equal = (got, wanted, what) => assert(got === wanted, `${what}: ${got}, not ${wanted}`);
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SEEDS = [1, 2, 3, 5, 7, 11, 21, 42, 77, 99];
const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};

/** One activity without a city: a car that is wherever the test says. */
function setup(kind, type) {
  const car = { type, speed: 0, placements: 0, home: { x: 90, z: 0 } };
  const other = { type: 'saloon', speed: 0, placements: 0, home: { x: 200, z: 0 } };
  const spot = { [5]: { x: 0, y: 0, z: 0 }, [6]: { x: 200, y: 0, z: 0 } };
  const pressed = new Set();
  const wheels = { slip: 0, pace: 0 };
  const events = createEventBus();
  const stops = [1, 2, 3, 4, 5, 6].map((i) => ({ name: `P${i}`, x: i * 100, z: 0 }));
  const ctx = {
    events,
    input: { wasPressed: (name) => pressed.delete(name), label: () => 'F' },
    player: { state: { vehicleId: 5 } },
    entities: { get: (id, part) => (part === 'vehicle' ? { 5: car, 6: other }[id] : { current: { position: spot[id] }, render: { position: spot[id] } }), all: () => [[5, car], [6, other]] },
    vehicles: { carOf: () => wheels, returnHome: (id) => { other.placements += id === 6 ? 1 : 0; } },
    towing: { state: { vehicleId: null }, release() {} },
    race: { phase: 'idle', active: false, atStart: false, stop() {} },
    focus: { position: spot[5] }, hud: { toast() {}, flash() {} }, save: createSave(memory()),
    plan: { seed: 1, terrain: { waterDepth: () => 0 } },
  };
  const plans = { drift: { start: { x: 0, z: 0 }, stops: [] }, tow: { start: { x: 0, z: 0 }, stops: [], cars: [{ x: 200, z: 0 }] }, taxi: { start: { x: 0, z: 0 }, stops } };
  const runs = createSideRuns(ctx, { [kind]: plans[kind] });
  const go = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) runs.fixedUpdate(1 / 60); };
  const start = () => { pressed.add('start_race'); go(1 / 60); go(1 / 60); };
  return { ctx, runs, go, start, car, other, spot, wheels, events, pressed };
}

export default async function activityTests(test) {
  await test('slides, tow jobs, taxi rides and speed traps have their places in ten cities', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      const locations = planLocations(plan, planCourse(plan));
      const older = placesForRuns(locations);
      locations.push(...courseStarts(planCourses(plan, undefined, runStarts(locations))));
      const runs = planMoreRuns(plan, locations);
      const traps = planTraps(plan);
      assert(JSON.stringify(runs) === JSON.stringify(planMoreRuns(plan, locations)), `${seed}: not repeatable`);
      const starts = locations.filter((l) => ['race', 'delivery', 'smash'].includes(l.type)).concat(Object.values(runs).map((r) => r.start));
      starts.forEach((a, i) => starts.forEach((b, k) => assert(i >= k || far(a, b) > 16, `${seed}: starts ${i} and ${k} are one`)));
      equal(Object.keys(planRuns(plan, older)).join(), 'delivery,smash', 'the old ones');
      equal(runs.tow.cars.length, RUNS.tow.choices, `${seed}: cars to fetch`);
      equal(runs.taxi.stops.length, RUNS.taxi.rides * 2, `${seed}: stops`);
      equal(new Set(runs.taxi.stops.map((s) => s.name)).size, RUNS.taxi.rides * 2, `${seed}: names`);
      for (const { x, z, stand, name } of runs.taxi.stops) {
        assert(plan.terrain.isPaved(x, z), `${seed}: ${name} is off the road`);
        const { beyond } = nearestRoad(plan.network, stand.x, stand.z);
        assert(beyond > 0.5 && far({ x, z }, stand) < 12, `${seed}: ${name}: waits ${beyond} from the kerb, ${far({ x, z }, stand)} from the car`);
      }
      const spots = Object.values(traps);
      equal(Object.keys(traps).join(), 'trapa,trapb,trapc,trapd', `${seed}: traps`);
      spots.forEach((a, i) => {
        assert(nearestRoad(plan.network, a.x, a.z).distance < 0.1, `${seed}: trap ${i} is off its street`);
        spots.forEach((b, k) => assert(i >= k || far(a, b) > 45, `${seed}: traps ${i} and ${k}`));
      });
      for (const l of moreLocations(runs, traps)) assert(l.name && LOCATION_TYPES[l.type], `${l.id} has no name`);
    }
  });

  await test('tin boats lie where somebody on foot can get to them', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      const finds = planFinds(plan);
      assert(JSON.stringify(finds) === JSON.stringify(planFinds(plan)), `${seed}: not repeatable`);
      equal(finds.length, Object.values(FINDS.parts).reduce((a, b) => a + b), `${seed}: boats`);
      const walls = [...plan.chunks.values()].flatMap((c) => c.buildings.map((b) => cornersOf(b, b.tiers[0])));
      for (const { id, x, y, z } of finds) {
        assert(isFind(id) && nearestRoad(plan.network, x, z).beyond > 1, `${seed}: ${id} is on the road`);
        assert(plan.terrain.waterDepth(x, y, z) === 0, `${seed}: ${id} is under water`);
        assert(!walls.some((quad) => insidePolygon(quad, x, z)), `${seed}: ${id} is inside a building`);
      }
    }
  });

  await test('the tin boats lie where they lay', () => {
    // New numbers mean that boats have moved. Those are new ones, to be found again; the others keep their ids and stay found.
    const places = { 1: 2482742558, 2: 1439205991, 3: 3711853413, 5: 928186353, 7: 1937415353, 11: 2785341359, 21: 2472977070, 42: 431693825, 77: 1875635303, 99: 970950141 };
    const now = Object.fromEntries(SEEDS.map((seed) => [seed, hashSeed(...planFinds(createCityPlan(seed)).flatMap((f, i) => [`boat-${i}`, Math.round(f.x * 100), Math.round(f.y * 100), Math.round(f.z * 100)]))]));
    equal(JSON.stringify(now), JSON.stringify(places), 'boats moved');
  });

  await test('forty bins more never give a boat the name of another, and boats that stay are still found', async () => {
    let [stayed, moved] = [0, 0];
    for (let seed = 1; seed <= 60; seed++) {
      const plan = createCityPlan(seed);
      const before = planFinds(plan);
      equal(new Set(before.map((f) => f.id)).size, before.length, `${seed}: ids`);
      const found = createFound(createSave(memory()), seed);
      for (const { id } of before) assert(isFind(id) && found.add(id), `${seed}: ${id}`);
      const rng = createRng(seed, 'more bins');
      const chunks = [...plan.chunks.values()];
      const { x0, x1, z0, z1 } = plan.network.cityRect;
      for (let left = 40; left;) {
        const [x, z] = [rng.range(x0 - 40, x1 + 150), rng.range(z0, z1)];
        if (nearestRoad(plan.network, x, z).beyond < 0.5) continue;
        chunks[rng.int(0, chunks.length - 1)].props.unshift({ type: 'bin', x, y: plan.terrain.height(x, z), z, yaw: 0 });
        left -= 1;
      }
      for (const boat of planFinds(plan)) {
        const old = before.find((b) => b.id === boat.id);
        const same = before.find((b) => b.x === boat.x && b.y === boat.y && b.z === boat.z);
        assert(old === same, `${seed}: ${boat.id} ${old ? 'means another place now' : 'has not moved, but has a new name'}`);
        equal(found.has(boat.id), Boolean(same), `${seed}: ${boat.id} found`);
        if (same) stayed += 1;
        else moved += 1;
      }
      await new Promise((resolve) => setTimeout(resolve));
    }
    assert(moved > 10 && stayed > moved, `${stayed} stayed, ${moved} moved`);
  });

  await test('what was found outlives new buildings, photo tasks and boats each in their own way', () => {
    const storage = memory();
    const found = createFound(createSave(storage), 7);
    found.add('boat-0000000a');
    found.add('photo-clock');
    const kept = JSON.parse(storage.getItem('open-world:save')).found;
    equal(JSON.stringify(kept), JSON.stringify({ [BOAT_RULES]: { 7: { 'boat-0000000a': 1 } }, [PHOTO_RULES]: { 7: { 'photo-clock': 1 } } }), 'kept');
    assert(BOAT_RULES !== PHOTO_RULES);
  });

  await test('full storage is told for speed traps at every record and for finds once', () => {
    const said = [];
    const full = { getItem: () => null, setItem() { throw new Error('full'); }, removeItem() {} };
    const { ctx, runs } = setup('drift', 'coupe');
    const save = createSave(full);
    const at = { x: 0, y: 0, z: 0 };
    const shared = { ...ctx, save, runs: { ...runs, active: false, records: createRunRecords(save, 1) }, scene: { add() {} }, camera: { position: at }, hud: { toast: (text) => said.push(text) }, world: { materials: { plain: null }, lights: { addCarGlow() {} } } };
    const player = { state: { vehicleId: null }, transform: { current: { position: at } } };
    const finds = createFinds({ ...shared, player }, [0, 50, 100].map((x, i) => ({ id: `boat-${i}`, x, y: 0, z: 0, yaw: 0 })));
    for (const x of [0, 50, 100]) {
      at.x = x;
      finds.fixedUpdate();
    }
    assert(said.length === 3 && said[0].endsWith(NOT_KEPT_FIND) && !said[1].includes(NOT_KEPT_FIND) && !said[2].includes(NOT_KEPT_FIND), said.join(' | '));
    said.length = 0;
    const plan = createCityPlan(1);
    const spots = planTraps(plan);
    const focus = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, z: 0 } };
    const traps = createSpeedTraps({ ...shared, plan, focus, player: { state: { vehicleId: 5 } } }, spots);
    for (const speed of [20, 30]) {
      const { x, z, dirX, dirZ } = spots.trapa;
      Object.assign(focus.velocity, { x: dirX * speed, z: dirZ * speed });
      for (const way of [-1, 1]) {
        Object.assign(focus.position, { x: x + dirX * way, z: z + dirZ * way });
        traps.fixedUpdate(1 / 60);
      }
      focus.position.x += 400;
      traps.fixedUpdate(1 / 60);
    }
    assert(said.length === 2 && said.every((text) => text.endsWith(NOT_KEPT)), said.join(' | '));
  });

  await test('markers on the maps never lie on top of each other', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      const locations = planLocations(plan, planCourse(plan));
      const courses = planCourses(plan, undefined, runStarts(locations));
      locations.push(...courseStarts(courses));
      locations.push(...moreLocations(planMoreRuns(plan, locations), planTraps(plan)));
      const before = JSON.stringify(locations);
      for (const [gap, what] of [[24 / 1.5, 'city map'], [18 / MAP.footScale, 'on foot'], [18 / MAP.carScale, 'in a car']]) {
        const shown = spreadMarkers(locations, gap);
        shown.forEach((a, i) => {
          assert(far(a, locations[i]) <= gap * 1.51, `${seed}, ${what}: ${locations[i].id} moved ${far(a, locations[i])} m`);
          shown.forEach((b, k) => assert(i >= k || far(a, b) > gap * 0.85, `${seed}, ${what}: ${locations[i].id} and ${locations[k].id} are ${far(a, b)} m apart, of ${gap}`));
        });
      }
      equal(JSON.stringify(locations), before, 'the places themselves');
    }
  });

  await test('a slide scores when it ends well, and hitting something loses it', () => {
    const { runs, go, start, wheels, events } = setup('drift', 'coupe');
    start();
    assert(runs.active, 'not running');
    Object.assign(wheels, { slip: 30, pace: 12 });
    go(1);
    assert(runs.slide > 300 && runs.count === 0, `${runs.slide}`);
    Object.assign(wheels, { slip: 0 });
    go(1);
    const { count } = runs;
    assert(count > 300 && runs.slide === 0, `${count}`);
    wheels.slip = 30;
    go(1);
    events.emit('vehicle_collided', { vehicleId: 5, impulse: 9000 });
    equal(runs.slide, 0, 'after hitting something');
    wheels.slip = 90; // spun round
    go(RUNS.drift.seconds);
    assert(runs.phase === 'finished' && runs.result.value === count && runs.records.best('drift') === count, JSON.stringify(runs.result));
  });

  await test('each kind of activity wants its own car', () => {
    for (const [kind, wrong, right] of [['drift', 'saloon', 'coupe'], ['tow', 'coupe', 'towtruck'], ['taxi', 'towtruck', 'offroader']]) {
      const bad = setup(kind, wrong);
      bad.start();
      assert(!bad.runs.active && bad.runs.prompt() && !bad.runs.prompt().startsWith('F'), `${kind} in the ${wrong}: ${bad.runs.prompt()}`);
      const good = setup(kind, right);
      good.start();
      assert(good.runs.active, `${kind} in the ${right}`);
    }
  });

  await test('a tow job ends when the marked car stands in the yard on the hook', () => {
    const { runs, go, start, ctx, spot, other } = setup('tow', 'towtruck');
    start();
    equal(runs.carId, 6, 'the marked car');
    equal(runs.target.x, 200, 'first to the car');
    ctx.towing.state.vehicleId = 6;
    equal(runs.target.x, 0, 'then to the yard');
    go(1);
    spot[6].x = 4;
    ctx.towing.state.vehicleId = null;
    go(1);
    assert(runs.active, 'pushed there, not towed');
    ctx.towing.state.vehicleId = 6;
    go(0.1);
    assert(runs.phase === 'finished' && runs.result.value > 2, JSON.stringify(runs.result));
    const lost = setup('tow', 'towtruck');
    lost.start();
    lost.other.placements += 1;
    lost.go(0.1);
    assert(!lost.runs.active && other, 'a car that is gone ends it');
  });

  await test('a taxi takes three passengers, one after the other', () => {
    const { runs, go, start, spot, car } = setup('taxi', 'saloon');
    start();
    for (let i = 1; i <= 6; i++) {
      spot[5].x = i * 100;
      car.speed = 5;
      go(0.1);
      equal(runs.index, i - 1, 'driving past');
      car.speed = 0;
      go(1 / 60);
    }
    assert(runs.phase === 'finished' && runs.records.best('taxi') > 0, runs.phase);
  });

  await test('results, links and finds of the new activities are kept, also with two tabs open and through a file', () => {
    for (const [kind, value] of [['drift', 2140], ['tow', 91.25], ['taxi', 203.5], ['trapc', 142]]) {
      const back = readRunChallenge(new URL(runLink({ seed: 7, kind, value }, 'https://example.org/')).search);
      assert(back?.current && back.kind === kind && back.value === value, `${kind}: ${JSON.stringify(back)}`);
      assert(PLACE_NAMES[kind] && RUN_KINDS[kind] && challengeText(back).includes(resultText(kind, value)), challengeText(back));
    }
    const storage = memory();
    const [one, two] = [createSave(storage), createSave(storage)];
    assert(createFound(one, 7).add('boat-0000000a') && createFound(two, 7).add('boat-0000000b') && createFound(one, 7).add('photo-clock'), 'not added');
    assert(!createFound(two, 7).add('boat-0000000a'), 'found twice');
    const later = createSave(storage);
    for (const id of ['boat-0000000a', 'boat-0000000b', 'photo-clock']) assert(createFound(later, 7).has(id), `${id} was lost`);
    const { data } = readSaveFile(writeSaveFile({ version: 2, found: { [BOAT_RULES]: { 7: { 'boat-0000000a': 1, 'boat-x': 1, 'boat-3': 1, 'photo-clock': 2 } } } }));
    equal(JSON.stringify(data.found[BOAT_RULES][7]), '{"boat-0000000a":1}', 'from a file');
    for (const found of [[], { x: {} }, { [BOAT_RULES]: { 7: 3 } }]) assert(readSaveFile(writeSaveFile({ version: 2, found })).error, JSON.stringify(found));
  });
}
