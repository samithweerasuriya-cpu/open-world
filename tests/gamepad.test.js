import { createGamepad, pastDeadZone } from '../src/input/gamepad.js';
import { createInput } from '../src/input/input.js';
import { assert } from './run.js';

function setup() {
  const canvas = document.createElement('canvas');
  const input = createInput(canvas);
  input.enabled = true;
  const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const said = [];
  const ctx = {
    input, said, player: { state: { vehicleId: null } }, cityMap: { open: false }, hud: { toast: (text) => said.push(text) },
    stopPlay: () => { said.push('pause'); input.enabled = false; }, play: () => said.push('play'), menu: { element: canvas, back: () => false, screen: 'pause' },
  };
  let there = [null, pad];
  const gamepad = createGamepad(ctx, () => there);
  const press = (i, value = 1) => (pad.buttons[i] = { pressed: value > 0.1, value });
  return { input, pad, ctx, said, press, poll: () => gamepad.poll(1 / 60), unplug: () => (there = [null, null]) };
}

export default async function gamepadTests(test) {
  const focused = document.hasFocus;
  document.hasFocus = () => true;
  try {
    await test('a stick at rest does nothing, and half pushed is about half', () => {
      assert(pastDeadZone(0.1) === 0 && pastDeadZone(-0.15) === 0 && pastDeadZone(1) === 1 && pastDeadZone(-1) === -1);
      assert(Math.abs(pastDeadZone(0.55) - 0.5) < 0.03, pastDeadZone(0.55));
    });
    await test('the gamepad steers, accelerates and brakes by degrees, and keys still count', () => {
      const g = setup();
      g.poll();
      assert(g.input.source === 'keys', 'a gamepad at rest took over');
      g.ctx.player.state.vehicleId = 3;
      g.pad.axes[0] = -0.55;
      g.press(7, 0.6);
      g.poll();
      assert(g.input.source === 'pad' && Math.abs(g.input.axis('left', 'right') + 0.5) < 0.03 && g.input.axis('back', 'forward') === 0.6, g.input.axis('back', 'forward'));
      g.press(7, 0);
      g.press(6, 1);
      g.poll();
      assert(g.input.axis('back', 'forward') === -1, 'no brake');
      g.input.simulate('forward', true);
      assert(g.input.axis('back', 'forward') === 0, 'keys are ignored');
      g.input.clear();
      assert(g.input.axis('back', 'forward') === 0 && g.input.axis('left', 'right') === 0, 'not cleared');
    });
    await test('in a car the pad hooks and winds the winch, on foot it does not', () => {
      const g = setup();
      g.ctx.player.state.vehicleId = 3;
      g.poll();
      g.press(4);
      g.press(12);
      g.poll();
      assert(g.input.wasPressed('hook') && g.input.isHeld('winch_in') && !g.input.isHeld('winch_out'), 'in');
      g.press(12, 0);
      g.press(14);
      g.poll();
      assert(!g.input.isHeld('winch_in') && g.input.isHeld('winch_out'), 'out');
      g.ctx.player.state.vehicleId = null;
      g.poll();
      assert(!g.input.isHeld('winch_out'), 'on foot');
      assert(g.input.label('hook') === 'Left shoulder' && g.input.label('winch_in') === 'D-pad up', 'labels');
    });
    await test('the button for what a vehicle can do works as a press and held down, and only where there is something', () => {
      const g = setup();
      g.ctx.player.state.vehicleId = 3;
      g.ctx.extras = { offered: { does: 'Hold for water' } };
      g.poll();
      g.press(11);
      g.poll();
      assert(g.input.wasPressed('car_extra') && g.input.isHeld('car_extra'), 'not held');
      g.press(11, 0);
      g.poll();
      assert(!g.input.isHeld('car_extra'), 'goes on after it');
      g.press(11);
      g.poll();
      g.ctx.extras.offered = null;
      g.poll();
      assert(!g.input.isHeld('car_extra'), 'in a car that has nothing');
    });
    await test('a button acts once each time it goes down', () => {
      const g = setup();
      let times = 0;
      g.input.onPress('interact', () => (times += 1));
      g.poll();
      g.press(3);
      g.poll();
      g.poll();
      assert(times === 1 && g.input.wasPressed('interact'), `${times} times`);
      assert(g.input.label('interact') === 'Y', 'wrong label');
      g.press(3, 0);
      g.poll();
      g.press(3);
      g.poll();
      assert(times === 2, `${times} times`);
    });
    await test('unplugging the gamepad in use pauses, and lets go of everything', () => {
      const g = setup();
      g.poll();
      g.pad.axes[1] = -1;
      g.poll();
      assert(g.input.axis('back', 'forward') === 1, 'not walking');
      g.unplug();
      g.poll();
      assert(g.said[0] === 'pause' && g.input.source === 'keys', g.said.join());
      g.input.enabled = true;
      assert(g.input.axis('back', 'forward') === 0, 'still walking');
    });
  } finally {
    document.hasFocus = focused;
  }
}
