/** In-browser tests. Open ./?test=1 */
const files = ['./core.test.js', './exact.test.js', './roads.test.js', './layout.test.js', './world.test.js', './cars.test.js', './play.test.js', './walking.test.js', './props.test.js', './vitals.test.js', './tone-curve.test.js', './street-picture.test.js', './last-pass.test.js', './foliage.test.js', './audio.test.js', './loops.test.js', './car-sounds.test.js', './ambience.test.js', './menu.test.js', './challenge.test.js', './gamepad.test.js', './touch.test.js', './daylight.test.js', './weather.test.js', './photo.test.js', './marks.test.js', './visit.test.js', './save.test.js', './air.test.js', './assets.test.js', './people.test.js', './driving.test.js', './traffic.test.js', './walkers.test.js', './towing.test.js'];

export async function runTests() {
  const results = [];
  const test = async (name, body) => {
    try {
      await body();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: String(error?.stack ?? error) });
    }
  };
  for (const file of files) {
    const module = await import(new URL(file, import.meta.url));
    await module.default(test);
  }
  return results;
}

export function assert(condition, message = 'assertion failed') {
  if (!condition) throw new Error(message);
}
