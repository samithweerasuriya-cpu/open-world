import { ATMOSPHERE, DAY, WEATHER } from '../src/config.js';
import { createClock, readHour, showTime } from '../src/core/clock.js';
import { createSave } from '../src/save/save.js';
import { lampsOn } from '../src/vehicles/car-lights.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { handAngle } from '../src/world/clock-tower.js';
import { createSky, skyAt, underWeather } from '../src/world/daylight.js';
import { distanceToEdge, insidePolygon } from '../src/world/polygon.js';
import { assert } from './run.js';

export default async function (test) {
  await test('only clear low sun brings out warm light, on both sides of noon', () => {
    const at = (hour, weather) => underWeather(skyAt(createSky(), hour * 60), WEATHER.kinds[weather]);
    for (const hour of [7, 8.5, 17.5, 18.75]) {
      const clear = at(hour, 'clear');
      const cloudy = at(hour, 'cloudy');
      assert(clear.golden > 0 && cloudy.golden === 0 && clear.sunColor.b < cloudy.sunColor.b);
      assert(clear.sunElevation <= cloudy.sunElevation && clear.sunElevation >= 9);
    }
    for (const hour of [0, 5.7, 12, 14, 20.3, 22]) assert(at(hour, 'clear').golden === 0);
    assert(DAY.start === 840);
  });

  await test('the clock runs a day in the time set, shows calm steps and can stand still', () => {
    let length = 24;
    const clock = createClock({ start: 23 * 60 + 59, length: () => length });
    for (let i = 0; i < 120; i++) clock.fixedUpdate(1 / 60);
    assert(Math.abs(clock.minutes - 1) < 1e-6, `past midnight it starts again: ${clock.minutes}`);
    length = 'off';
    clock.fixedUpdate(10);
    assert(Math.abs(clock.minutes - 1) < 1e-6, 'stands still');
    assert(createClock({ start: NaN, length }).minutes === DAY.start && createClock({ start: undefined, length }).minutes === DAY.start, 'damaged save');
    assert(createClock({ start: 9000, length }).minutes < 1440);
    assert(showTime(0) === '00:00' && showTime(1439) === '23:55' && showTime(784) === '13:00');
    assert(showTime(0, false) === '12:00 am' && showTime(725, false) === '12:05 pm' && showTime(1380, false) === '11:00 pm');
    assert(readHour('21.5') === 1290 && readHour(null) === null && readHour('x') === null && readHour('-1') === 1380);
  });

  await test('the sky changes without a jump, and the light is out while sun and moon change places', () => {
    const sky = createSky();
    const before = createSky();
    skyAt(before, 1439.75);
    let swaps = 0;
    for (let m = 0; m < 1440; m += 0.25) {
      skyAt(sky, m);
      for (const key of ['zenith', 'horizon', 'ambientSky']) for (const c of ['r', 'g', 'b']) assert(Math.abs(sky[key][c] - before[key][c]) < 0.01, `${key} jumps at ${m}`);
      for (const key of ['ambientIntensity', 'sunIntensity', 'night', 'exposure', 'windows']) assert(Math.abs(sky[key] - before[key]) < 0.02, `${key} jumps at ${m}`);
      if (Math.abs(sky.sunAzimuth - before.sunAzimuth) > 5) {
        swaps += 1;
        assert(sky.sunIntensity < 0.01 && before.sunIntensity < 0.01, `light while changing places at ${m}: ${sky.sunIntensity}`);
      }
      assert(sky.sunElevation > 8, 'never too low for the shadow map');
      for (const key in sky) before[key] = sky[key].isColor ? before[key].copy(sky[key]) : sky[key];
    }
    assert(swaps === 2, `${swaps} changes`);
    skyAt(sky, DAY.standard);
    assert(Math.abs(sky.sunAzimuth - ATMOSPHERE.sunAzimuth) < 0.2 && Math.abs(sky.sunElevation - ATMOSPHERE.sunElevation) < 0.2, 'benchmarks keep their light');
    assert(sky.night === 0 && sky.sunIntensity === ATMOSPHERE.sunIntensity);
  });

  await test('brake and reversing lamps follow the driver', () => {
    const on = {};
    const lamps = (throttle, speed, locked = false) => ({ ...lampsOn(on, { throttle, locked }, speed) });
    assert(!lamps(1, 10).brake && !lamps(0, 10).brake, 'driving and rolling');
    assert(lamps(-1, 10).brake && !lamps(-1, 10).reverse, 'braking');
    assert(lamps(-1, -3).reverse && !lamps(-1, -3).brake, 'reversing');
    assert(lamps(1, -3).brake, 'forward while rolling back');
    assert(lamps(0, 10, true).brake, 'handbrake');
  });

  await test('the time of day survives a save file, a damaged one is left out', () => {
    const memory = new Map();
    const save = createSave({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) });
    save.set('world', { time: 1300, weather: 'rain' });
    const { data } = save.checkFile(save.toFile());
    assert(data.world.time === 1300 && data.world.weather === 'rain');
    save.set('world', { time: -5, weather: 'snow' });
    assert(Object.keys(save.checkFile(save.toFile()).data.world).length === 0);
  });

  await test('the hands of the clock tower show the time on screen', () => {
    const right = Math.PI / 2;
    assert(handAngle(15 * 60, 720) === right && handAngle(15 * 60, 60) === 0, 'three o\'clock');
    assert(Math.abs(handAngle(21 * 60 + 33, 60) - Math.PI) < 1e-9, 'steps of five minutes, as on screen');
    assert(Math.abs(handAngle(21 * 60 + 30, 720) - 9.5 * (Math.PI / 6)) < 1e-9, 'half past nine');
  });

  await test('every city has one clock tower, inside its square and clear of the stalls', () => {
    for (const seed of [1, 2, 3, 5, 7, 11, 42, 99, 500, 1234]) {
      const plan = createCityPlan(seed);
      const tower = plan.clockTower;
      assert(tower, `none with seed ${seed}`);
      const { points } = plan.network.blocks.find((b) => b.place?.use === 'square').place;
      assert(insidePolygon(points, tower.x, tower.z) && distanceToEdge(points, tower.x, tower.z) > 2.2, `at the edge, seed ${seed}`);
      const props = [...plan.chunks.values()].flatMap((chunk) => chunk.props);
      const near = props.filter((p) => Math.hypot(p.x - tower.x, p.z - tower.z) < 2.2);
      assert(near.length === 0, `seed ${seed}: ${near.map((p) => p.type)} in the tower`);
      const stalls = props.filter((p) => p.type === 'stall').length;
      assert(stalls >= 3, `seed ${seed}: ${stalls} stalls left`);
    }
  });
}
