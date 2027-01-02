import { challengeLink, readChallenge } from '../src/activities/challenge.js';
import { planCourse, planCourses } from '../src/activities/race-course.js';
import { createRecords, isRecordKey, recordKey } from '../src/activities/race.js';
import { planRuns } from '../src/activities/side-runs.js';
import { RACE, RUNS } from '../src/config.js';
import { COURSE_NAMES } from '../src/names.js';
import { createSave } from '../src/save/save.js';
import { readSaveFile, writeSaveFile } from '../src/save/save-file.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { courseStarts, placesForRuns, planLocations, runStarts } from '../src/world/locations.js';
import { assert } from './run.js';

const equal = (got, wanted, what) => assert(got === wanted, `${what}: ${got}, not ${wanted}`);

const SEEDS = [1, 2, 3, 5, 7, 11, 21, 42, 77, 99];

export default async function courseTests(test) {
  await test('every city has three courses on its streets, and the first is the old one', () => {
    for (const seed of SEEDS) {
      const plan = createCityPlan(seed);
      const old = JSON.stringify(planCourse(plan));
      const places = planLocations(plan, planCourse(plan));
      const courses = planCourses(plan, undefined, runStarts(places));
      equal(Object.keys(courses).join(), Object.keys(COURSE_NAMES).filter((id) => id !== 'ring' && id !== 'isle').join(), 'courses');
      assert(JSON.stringify(courses.loop) === old, `seed ${seed}: the old course changed`);
      assert(JSON.stringify(courses) === JSON.stringify(planCourses(plan, undefined, runStarts(places))), `seed ${seed}: not repeatable`);
      assert(courses.short.length < courses.loop.length * 0.65 && courses.short.length > 600, `seed ${seed}: short is ${courses.short.length}`);
      assert(courses.harbour.length > 1900 && courses.harbour.length < 3700, `seed ${seed}: harbour is ${courses.harbour.length}`);
      assert(courses.harbour.checkpoints.some((c) => c.x < plan.network.cityRect.x0 + 40), `seed ${seed}: harbour never sees the harbour`);
      const { delivery, smash } = planRuns(plan, placesForRuns(places));
      const starts = [...Object.values(courses).map((c) => c.start), delivery.start, smash.start];
      starts.forEach((a, i) => starts.forEach((b, k) => {
        assert(i >= k || Math.hypot(a.x - b.x, a.z - b.z) > RACE.startReach + RUNS.startReach, `seed ${seed}: starts ${i} and ${k} are one`);
      }));
      for (const [id, course] of Object.entries(courses)) {
        assert(course.checkpoints.length >= 4, `seed ${seed}: ${id} has few checkpoints`);
        for (const p of course.points) assert(plan.terrain.isPaved(p.x, p.z), `seed ${seed}: ${id} leaves the road at ${p.x}, ${p.z}`);
      }
    }
  });

  await test('the new starts are on the map, each with its own name', () => {
    const plan = createCityPlan(7);
    const courses = planCourses(plan);
    const after = [...planLocations(plan, courses.loop), ...courseStarts(courses)];
    equal(new Set(after.map((l) => l.name)).size, after.length, 'names');
    equal(new Set(after.map((l) => l.id)).size, after.length, 'ids');
  });

  await test('times, save files and links keep the courses apart', () => {
    const save = createSave(null);
    const records = createRecords(save, 7);
    records.submit('coupe', 83);
    records.submit(recordKey('short', 'coupe'), 41.5);
    equal(records.best('coupe'), 83, 'the first course');
    equal(records.best(recordKey('short', 'coupe')), 41.5, 'the short one');
    const read = readSaveFile(writeSaveFile({ version: 2, races: save.get('races', {}) }));
    assert(JSON.stringify(read.data?.races) === JSON.stringify(save.get('races', {})), JSON.stringify(read));
    for (const bad of ['long-coupe', 'short-', '-coupe', 'short-short-coupe', '__proto__', 'Coupe']) assert(!isRecordKey(bad), bad);
    const link = challengeLink({ seed: 7, course: 'harbour', car: 'saloon', time: 141.25 }, 'https://example.org/');
    const back = readChallenge(new URL(link).search);
    assert(back.course === 'harbour' && back.car === 'saloon' && back.time === 141.25 && back.current, link);
    equal(readChallenge(new URL(challengeLink({ seed: 7, car: 'saloon', time: 141.25 }, 'https://example.org/')).search).course, 'loop', 'an old link');
    equal(readChallenge(new URL(link.replace('harbour', 'moon')).search), null, 'an unknown course');
  });
}
