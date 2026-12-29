import { QUALITY } from '../src/config.js';
import { createAutoQuality, createCrowdGuard, createSlowNotice } from '../src/core/auto-quality.js';
import { createEventBus } from '../src/core/events.js';
import { levelOf, PHONE_CHOICES } from '../src/core/reload.js';
import { createInput } from '../src/input/input.js';
import { createTouch } from '../src/input/touch.js';
import { readTouch } from '../src/save/settings.js';
import { assert } from './run.js';

const root = () => document.getElementById('touch');
/** The controls with a small stand-in for the game. The page's own ones are put back afterwards. */
function withTouch(own, body) {
  const kept = [...root().children];
  const stick = kept.find((child) => child.id === 'touch-stick').cloneNode(true);
  root().replaceChildren(stick);
  root().setPointerCapture = () => {};
  const input = createInput(document.createElement('canvas'));
  input.enabled = true;
  const state = { vehicleId: null };
  const done = [];
  const race = { phase: 'idle', atStart: false };
  const runs = { active: false, atStart: null };
  const tow = { vehicleId: null, truckId: null, offered: null };
  const touch = createTouch({
    towing: { state: tow }, runs, input, settings: { values: { touch: readTouch(own) } }, events: createEventBus(), race,
    player: { state, transform: { current: { position: null } } }, vehicles: { nearest: () => null }, stopPlay: () => done.push('pause'),
  });
  const fire = (target, type, pointerId, clientX = 0, clientY = 0) => target.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, pointerType: 'touch', bubbles: true, cancelable: true }));
  const button = (id) => {
    const found = document.getElementById(`touch-${id}`);
    found.setPointerCapture = () => {};
    return found;
  };
  try {
    input.use('touch');
    touch.update();
    body({ tow, race, runs, input, state, touch, done, button, fire: (...args) => fire(root(), ...args), on: fire });
  } finally {
    delete root().setPointerCapture;
    root().replaceChildren(...kept);
    root().hidden = true;
    document.body.removeAttribute('data-touch');
  }
}

export default async function touchTests(test) {
  await test('the left thumb walks by degrees and sprints at the edge, the right one looks, both at once', () => {
    withTouch({}, ({ input, fire }) => {
      const right = window.innerWidth - 50;
      fire('pointerdown', 1, 100, 200);
      fire('pointerdown', 2, right, 200);
      fire('pointermove', 1, 100, 170);
      const half = input.axis('back', 'forward');
      assert(half > 0.4 && half < 0.6 && !input.isHeld('sprint'), `half: ${half}`);
      fire('pointermove', 1, 100, 100);
      assert(input.axis('back', 'forward') === 1 && input.isHeld('sprint'), 'no sprint');
      fire('pointermove', 2, right - 10, 200);
      const look = input.takeLook({ x: 0, y: 0 });
      assert(look.x < 0 && look.y === 0, JSON.stringify(look));
      fire('pointerup', 1);
      assert(input.axis('back', 'forward') === 0 && !input.isHeld('sprint'), 'still walking');
    });
  });
  await test('the tow truck shows its hook beside a car, and the winch while one hangs on it', () => {
    withTouch({}, ({ input, state, tow, touch, on, button }) => {
      const shown = () => ['hook', 'winch-in', 'winch-out'].filter((id) => !button(id).hidden).join();
      state.vehicleId = 4;
      touch.update();
      assert(shown() === '', shown());
      tow.offered = 7;
      touch.update();
      assert(shown() === 'hook' && button('hook').textContent === 'Hook', shown());
      on(button('hook'), 'pointerdown', 1);
      assert(input.wasPressed('hook'), 'not pressed');
      Object.assign(tow, { offered: null, vehicleId: 7, truckId: 4 });
      touch.update();
      assert(shown() === 'hook,winch-in,winch-out' && button('hook').textContent === 'Unhook', shown());
      on(button('gas'), 'pointerdown', 2);
      on(button('winch-in'), 'pointerdown', 3);
      assert(input.isHeld('winch_in') && input.isHeld('forward'), 'both at once');
      Object.assign(tow, { vehicleId: null, truckId: null });
      touch.update();
      assert(shown() === '' && !input.isHeld('winch_in') && input.isHeld('forward'), 'the winch goes on, or the gas went too');
    });
  });
  await test('in a car the thumb only steers, and gas, brake and handbrake hold', () => {
    withTouch({}, ({ input, state, touch, fire, on, button }) => {
      state.vehicleId = 4;
      touch.update();
      fire('pointerdown', 1, 100, 200);
      fire('pointermove', 1, 160, 100);
      assert(input.axis('left', 'right') === 1 && input.axis('back', 'forward') === 0, 'the stick accelerates');
      on(button('gas'), 'pointerdown', 2);
      on(button('handbrake'), 'pointerdown', 3);
      assert(input.axis('back', 'forward') === 1 && input.isHeld('jump'), 'not held');
      on(button('gas'), 'pointerup', 2);
      assert(input.axis('back', 'forward') === 0 && input.isHeld('jump') && input.axis('left', 'right') === 1, 'one finger let go of the others');
      input.enabled = false;
      touch.update();
      input.enabled = true;
      assert(!input.isHeld('jump') && input.axis('left', 'right') === 0, 'held while paused');
    });
  });
  await test('steering, in any order of fingers, never lets go of gas or brake, and lifting it does not either', () => {
    withTouch({}, ({ input, state, touch, fire, on, button }) => {
      state.vehicleId = 4;
      touch.update();
      const now = () => `${input.axis('back', 'forward')} ${input.axis('left', 'right')}`;
      on(button('gas'), 'pointerdown', 1); // gas first, then the thumb
      fire('pointerdown', 2, 100, 200);
      fire('pointermove', 2, 160, 190);
      assert(now() === '1 1', `gas, then steering: ${now()}`);
      fire('pointermove', 2, 40, 190);
      assert(now() === '1 -1', `the other way: ${now()}`);
      fire('pointerup', 2);
      assert(now() === '1 0', `thumb lifted: ${now()}`);
      on(button('gas'), 'pointerup', 1);
      fire('pointerdown', 2, 100, 200); // the thumb first, then the brake
      on(button('brake'), 'pointerdown', 3);
      fire('pointermove', 2, 160, 220);
      assert(now() === '-1 1', `braking and steering: ${now()}`);
      state.vehicleId = null; // out of the car: nothing stays held
      touch.update();
      assert(now() === '0 0', `on foot: ${now()}`);
    });
  });
  await test('accelerating by itself stops for the brake, and swapped sides swap the thumbs', () => {
    withTouch({ gas: true, left: true }, ({ input, state, touch, fire, on, button }) => {
      state.vehicleId = 4;
      touch.update();
      assert(input.axis('back', 'forward') === 1, 'does not accelerate');
      on(button('brake'), 'pointerdown', 2);
      touch.update();
      assert(input.axis('back', 'forward') === -1, 'does not brake');
      fire('pointerdown', 1, window.innerWidth - 100, 200);
      fire('pointermove', 1, window.innerWidth - 40, 200);
      assert(input.axis('left', 'right') === 1, 'the right thumb does not steer');
    });
  });
  await test('the flag button does what it says, in a car and on foot, with an activity under way', () => {
    withTouch({}, ({ input, state, touch, race, runs, button, on }) => {
      const tap = () => {
        on(button('flag'), 'pointerdown', 3);
        on(button('flag'), 'pointerup', 3);
        const did = ['start_race', 'restart_race'].filter((action) => input.wasPressed(action)).join();
        input.endFixedStep();
        return `${button('flag').textContent}: ${did}`;
      };
      runs.active = true;
      touch.update();
      assert(!button('flag').hidden && tap() === 'Stop: restart_race', `on foot ${tap()}`);
      Object.assign(state, { vehicleId: 3 });
      race.atStart = true;
      touch.update();
      assert(tap() === 'Go: start_race', `at the race ${tap()}`);
      Object.assign(race, { phase: 'finished' });
      runs.active = false;
      touch.update();
      assert(tap() === 'Again: restart_race', `after the race ${tap()}`);
    });
  });

  await test('every button is at least 48 px and has a label', () => {
    withTouch({ size: 0.8 }, ({ state, touch }) => {
      for (const vehicleId of [null, 4]) {
        state.vehicleId = vehicleId;
        touch.update();
        const shown = [...root().querySelectorAll('button')].filter((b) => !b.hidden);
        assert(shown.length > 3, 'no buttons');
        for (const b of shown) assert(b.offsetWidth >= 48 && b.offsetHeight >= 48 && b.textContent && b.querySelector('svg'), `${b.id}: ${b.offsetWidth} x ${b.offsetHeight}`);
      }
    });
  });
  await test('phones never get high or ultra, and only phones go below low', () => {
    for (const choice of ['auto', 'high', 'ultra', 'x', ...PHONE_CHOICES]) assert(['phone', 'low', 'medium'].includes(levelOf(choice, true)), choice);
    assert(!PHONE_CHOICES.includes('high') && !PHONE_CHOICES.includes('ultra') && QUALITY.phone.shadow === null);
    for (const [lowest, expected] of [['low', 'low'], ['phone', 'phone']]) {
      let level = 'medium';
      const auto = createAutoQuality({ level: () => level, lower: (name) => (level = name), lowest });
      auto.enabled = true;
      for (let i = 0; i < 3000; i++) auto.update(0.06);
      assert(level === expected, `${lowest}: ended on ${level}`);
    }
  });
  await test('a device that is too slow is told once, a hitch is not', () => {
    let told = 0;
    const notice = createSlowNotice(() => (told += 1));
    for (let i = 0; i < 900; i++) notice(i % 90 ? 1 / 30 : 0.4);
    assert(told === 0, 'told for hitches');
    for (let i = 0; i < 900; i++) notice(1 / 15);
    assert(told === 1, `told ${told} times`);
  });
  await test('a phone sends the crowd away before it stutters, once, and never one the player picked', () => {
    // [seconds of a frame by number, work in ms, goes?]
    const cases = [
      [() => 1 / 30, 12, false], // easy
      [() => 1 / 30, 27, true], // still even, but with hardly any time left
      [(i) => (i % 12 ? 1 / 30 : 0.06), 14, true], // the first late frames; on average still 28 fps
      [(i) => (i % 150 ? 1 / 30 : 0.2), 12, false], // a hitch now and then
      [(i) => (i % 20 ? 1 / 30 : 0.4), 12, false], // a hidden window
    ];
    for (const [frame, work, goes] of cases) {
      let [stops, wanted] = [0, true];
      const guard = createCrowdGuard({ wanted: () => wanted, target: () => 1000 / 30, stop: () => ((stops += 1), (wanted = false)) });
      for (let i = 1; i < 1200; i++) guard.update(frame(i), work);
      assert(stops === Number(goes), `${frame} with ${work} ms: ${stops}`);
      const picked = createCrowdGuard({ wanted: () => false, target: () => 1000 / 30, stop: () => (stops = 99) });
      for (let i = 1; i < 1200; i++) picked.update(0.1, 60);
      assert(stops !== 99, 'the player picked it');
    }
  });
  await test('damaged touch settings fall back', () => {
    const read = readTouch({ controls: 'maybe', size: 99, opacity: NaN, left: 1, gas: true });
    assert(read.controls === 'auto' && read.size === 1.5 && read.opacity === 0.7 && read.left === false && read.gas === true, JSON.stringify(read));
  });
}
