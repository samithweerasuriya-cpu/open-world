/** In-browser tests. Open ./?test=1, or some of them with &only=world,roads */
const files = ['./core.test.js', './exact.test.js', './roads.test.js', './layout.test.js', './world.test.js', './cars.test.js', './play.test.js', './walking.test.js', './props.test.js', './vitals.test.js', './tone-curve.test.js', './street-picture.test.js', './last-pass.test.js', './foliage.test.js', './audio.test.js', './music.test.js', './loops.test.js', './car-sounds.test.js', './ambience.test.js', './menu.test.js', './comfort.test.js', './challenge.test.js', './gamepad.test.js', './touch.test.js', './daylight.test.js', './weather.test.js', './photo.test.js', './marks.test.js', './visit.test.js', './save.test.js', './air.test.js', './assets.test.js', './people.test.js', './driving.test.js', './traffic.test.js', './walkers.test.js', './towing.test.js', './left-car.test.js', './courses.test.js', './activities.test.js'];

/** @param {string | null} [only] names of test files, with commas */
export async function runTests(only = null) {
  const wanted = only?.split(',');
  const results = [];
  const test = async (name, body) => {
    try {
      await body();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: String(error?.stack ?? error) });
    }
  };
  for (const file of wanted ? files.filter((name) => wanted.includes(name.slice(2, -8))) : files) {
    const module = await import(new URL(file, import.meta.url));
    await module.default(test);
  }
  return results;
}

export function assert(condition, message = 'assertion failed') {
  if (!condition) throw new Error(message);
}
