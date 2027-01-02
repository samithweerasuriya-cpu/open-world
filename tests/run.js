/** In-browser tests. Open ./?test=1, or some of them with &only=world,roads */
const files = ['./core.test.js', './exact.test.js', './roads.test.js', './near-grid.test.js', './regions.test.js', './island.test.js', './layout.test.js', './world.test.js', './cars.test.js', './types.test.js', './specials.test.js', './bike.test.js', './play.test.js', './walking.test.js', './props.test.js', './vitals.test.js', './tone-curve.test.js', './street-picture.test.js', './last-pass.test.js', './foliage.test.js', './audio.test.js', './music.test.js', './loops.test.js', './car-sounds.test.js', './ambience.test.js', './menu.test.js', './comfort.test.js', './challenge.test.js', './gamepad.test.js', './touch.test.js', './daylight.test.js', './weather.test.js', './photo.test.js', './marks.test.js', './visit.test.js', './save.test.js', './owning.test.js', './garage.test.js', './air.test.js', './assets.test.js', './people.test.js', './driving.test.js', './gears.test.js', './driving-mode.test.js', './traffic.test.js', './walkers.test.js', './towing.test.js', './left-car.test.js', './courses.test.js', './activities.test.js', './police.test.js', './boats.test.js'];

class Skipped extends Error {}

/**
 * Do something at a moment of a sound that is played into memory. Firefox cannot stop such a playback on the way
 * (the game never does), so a test that needs it is skipped there.
 * @param {OfflineAudioContext} context @param {number} time seconds @param {() => void} act
 */
export function during(context, time, act) {
  if (!context.suspend) throw new Skipped('this browser cannot stop a playback into memory on the way');
  context.suspend(time).then(() => {
    act();
    context.resume();
  });
}

/** @param {string | null} [only] names of test files, with commas */
export async function runTests(only = null) {
  const wanted = only?.split(',');
  const results = [];
  // For tools/browser_tests.py: how far it is, should it never get to the end.
  const progress = { results, now: '' };
  globalThis.testProgress = progress;
  const failed = (name, error, ms) => {
    if (error instanceof Skipped) results.push({ name, ok: true, skipped: error.message, ms });
    else results.push({ name, ok: false, ms, error: `${error}\n${error?.stack ?? ''}` }); // Firefox leaves the message out of the stack
  };
  const test = async (name, body) => {
    progress.now = name;
    const start = performance.now();
    try {
      await body();
      results.push({ name, ok: true, ms: Math.round(performance.now() - start) });
    } catch (error) {
      failed(name, error, Math.round(performance.now() - start));
    }
  };
  for (const file of wanted ? files.filter((name) => wanted.includes(name.slice(2, -8))) : files) {
    progress.now = file;
    // A file that cannot be loaded, or fails between its tests, is one failed test and must not end the run without a word.
    let step = 'loading';
    try {
      const module = await import(new URL(file, import.meta.url));
      step = 'the rest of';
      await module.default(test);
    } catch (error) {
      failed(`${step} ${file}`, error, 0);
    }
  }
  return results;
}

export function assert(condition, message = 'assertion failed') {
  if (!condition) throw new Error(message);
}
