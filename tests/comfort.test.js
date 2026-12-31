import { createHud } from '../src/ui/hud.js';
import { ACTIONS, actionsOf, bindingsOf, buttonList, keyMap, keyName, ownOf, rebind } from '../src/input/bindings.js';
import { createGamepad } from '../src/input/gamepad.js';
import { createInput } from '../src/input/input.js';
import { createSettings } from '../src/save/settings.js';
import { createComfort } from '../src/ui/comfort.js';
import { assert } from './run.js';

const open = (stored) => createSettings({ get: (key, other) => (key === 'settings' ? stored : other), set: () => true });

export default async function (test) {
  await test('a message that helps stays its time, the first goal steps back for it, and another message waits', async () => {
    const box = document.createElement('div');
    box.innerHTML = '<div id="messages"><div id="goal">Now follow the blue line</div><div id="toast"></div></div><div id="prompt"></div><div id="stats"></div><div id="fade"></div>';
    const real = ['messages', 'goal', 'toast', 'prompt', 'stats', 'fade'].map((id) => document.getElementById(id)).filter(Boolean);
    real.forEach((el) => (el.id = `real-${el.id}`)); // the page has its own
    document.body.append(box);
    try {
      const hud = createHud({});
      const toast = document.getElementById('toast');
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));
      hud.toast('Edge of the map', 9);
      hud.help('Press R again', 0.3);
      assert(toast.textContent === 'Press R again' && toast.matches('.help.on'), 'the help does not come at once');
      hud.toast('Graphics: low', 0.2);
      assert(toast.textContent === 'Press R again', 'another message takes its place');
      hud.help('Back on the road', 0.3);
      assert(toast.textContent === 'Back on the road', 'the next help has to wait');
      hud.toast('Graphics: high', 0.2);
      await pause(400);
      assert(toast.textContent === 'Graphics: high' && toast.matches('.on:not(.help)'), 'the message that waited is lost');
      await pause(300);
      assert(!toast.matches('.on'), 'it stays');
    } finally {
      box.remove();
      real.forEach((el) => (el.id = el.id.slice(5)));
    }
  });

  await test('at the start every key and button does one thing where it counts, and has a name', () => {
    for (const kind of ['key', 'pad']) assert(Object.keys(ownOf(kind, bindingsOf(kind, undefined))).length === 0);
    assert(new Set(Object.values(bindingsOf('key'))).size === actionsOf('key').length);
    for (const { key } of Object.values(ACTIONS)) assert(keyName(key), key);
    assert(keyMap().KeyW === 'forward' && keyMap().ArrowUp === 'forward' && keyMap().F2 === 'cycle_quality');
    for (const code of ['Escape', 'F2', 'F5', 'ControlLeft', 'MetaLeft', 'AltLeft', '']) assert(keyName(code) === '', `${code} could be taken`);
  });

  await test('a key that is taken changes places, on the pad only where both count', () => {
    const { own, swapped } = rebind('key', {}, 'horn', 'KeyE');
    assert(swapped === 'interact' && own.horn === 'KeyE' && own.interact === 'KeyH' && Object.keys(own).length === 2);
    const map = keyMap(own);
    assert(map.KeyE === 'horn' && map.KeyH === 'interact');
    assert(Object.keys(rebind('key', own, 'horn', 'KeyH').own).length === 0, 'and back again');
    assert(rebind('key', {}, 'horn', 'Escape') === null && rebind('key', {}, 'horn', 'F3') === null);
    const arrows = keyMap(rebind('key', {}, 'horn', 'ArrowUp').own);
    assert(arrows.ArrowUp === 'horn' && arrows.KeyW === 'forward');
    assert(rebind('pad', {}, 'hook', 15).swapped === null);
    assert(rebind('pad', {}, 'horn', 11).swapped === 'car_extra' && rebind('pad', {}, 'jump', 11).swapped === 'car_extra' && buttonList(rebind('pad', {}, 'horn', 11).own).filter(([i]) => i === 11).length === 1);
    assert(rebind('pad', {}, 'hook', 7) === null && rebind('pad', {}, 'hook', 9) === null, 'triggers and Menu stay');
    // Whatever is pressed, in any order: always a full set in which nothing clashes.
    let state = 7;
    const next = (n) => (state = (state * 1103515245 + 12345) % 2147483648) % n;
    for (const kind of ['key', 'pad']) {
      let all = {};
      const values = kind === 'key' ? ['KeyW', 'KeyE', 'KeyZ', 'Space', 'ArrowUp', 'Digit5', 'ShiftLeft', 'KeyH'] : [0, 1, 2, 3, 4, 5, 8, 10, 11, 12, 13, 14, 15];
      const actions = actionsOf(kind);
      for (let i = 0; i < 400; i++) {
        const [action, value] = [actions[next(actions.length)], values[next(values.length)]];
        const result = rebind(kind, all, action, value);
        if (!result) continue;
        all = result.own;
        assert(bindingsOf(kind, all)[action] === value, `${kind}: ${action} did not get ${value}`);
        assert(JSON.stringify(ownOf(kind, bindingsOf(kind, all))) === JSON.stringify(all), `${kind}: lost on the next start`);
      }
    }
  });

  await test('a damaged save cannot leave the player without controls', () => {
    const { values } = open({ keys: { forward: 'KeyS', nonsense: 'KeyB', horn: 7, back: 'Escape' }, pad: 'all', sprint: 'yes', motion: 1, textSize: 'big', hudSize: 40 });
    assert(JSON.stringify(values.keys) === '{}' && JSON.stringify(values.pad) === '{}', JSON.stringify(values.keys));
    assert(values.sprint === 'hold' && values.motion === 'auto' && values.textSize === 1 && values.hudSize === 1.5);
    assert(open({ keys: { horn: 'KeyB' } }).values.keys.horn === 'KeyB');
  });

  await test('changed keys and buttons work at once, and the prompts name them', () => {
    const input = createInput(document.createElement('canvas'));
    input.enabled = true;
    const key = (code, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type, { code }));
    input.bind({ keys: { interact: 'KeyB' }, pad: { interact: 15 } });
    key('KeyB');
    assert(input.wasPressed('interact') && input.label('interact') === 'B' && input.label('pause') === 'Esc');
    key('KeyB', 'keyup');
    input.endFixedStep();
    key('KeyE');
    assert(!input.wasPressed('interact'), 'the old key still works');
    key('KeyE', 'keyup');
    const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    const focus = document.hasFocus;
    document.hasFocus = () => true;
    try {
      const gamepad = createGamepad({ input, player: { state: { vehicleId: null } }, cityMap: { open: false }, hud: { toast() {} }, menu: { element: document.createElement('div') } }, () => [pad]);
      gamepad.poll(1 / 60);
      const press = (i) => {
        pad.buttons[i] = { pressed: true, value: 1 };
        gamepad.poll(1 / 60);
        pad.buttons[i] = { pressed: false, value: 0 };
      };
      press(15);
      assert(input.wasPressed('interact') && input.label('interact') === 'D-pad right');
      gamepad.poll(1 / 60);
      const taken = [];
      input.capture = (index) => taken.push(index);
      input.endFixedStep();
      press(3);
      assert(taken.join() === '3' && !input.wasPressed('interact'), 'while a button is picked, the game does not hear it');
    } finally {
      document.hasFocus = focus;
      input.enabled = false;
    }
  });

  await test('a sprint can go on after one press, and ends with the next one or at rest', () => {
    const input = createInput(document.createElement('canvas'));
    input.enabled = true;
    const tap = () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }));
      const during = input.isHeld('sprint');
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }));
      return during;
    };
    assert(tap() && !input.isHeld('sprint'), 'held, as before');
    input.clear();
    input.sprintToggles = true;
    assert(tap() && input.isHeld('sprint'), 'it goes on');
    assert(!tap() && !input.isHeld('sprint'), 'the second press ends it');
    tap();
    input.rest();
    assert(!input.isHeld('sprint'));
    input.push('touch', 'sprint', 1);
    assert(input.isHeld('sprint'), 'the edge of the touch stick still sprints');
    input.enabled = false;
  });

  await test('less motion follows the computer until the player decides', () => {
    const system = { matches: true };
    const settings = open(null);
    const root = document.documentElement.style;
    const kept = [root.getPropertyValue('--text'), root.getPropertyValue('--hud'), document.body.hasAttribute('data-calm')];
    try {
      const comfort = createComfort({ settings }, system);
      assert(comfort.calm);
      settings.set('motion', 'full');
      settings.set('textSize', 1.2);
      comfort.apply();
      assert(!comfort.calm && root.getPropertyValue('--text') === '1.2' && !document.body.hasAttribute('data-calm'));
      system.matches = false;
      settings.set('motion', 'less');
      comfort.apply();
      assert(comfort.calm && document.body.hasAttribute('data-calm'));
    } finally {
      root.setProperty('--text', kept[0]);
      root.setProperty('--hud', kept[1]);
      document.body.toggleAttribute('data-calm', kept[2]);
    }
  });
}
