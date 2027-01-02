import { GAMEPAD } from '../config.js';
import { moveFocus } from '../ui/menu.js';
import { createRumble } from './rumble.js';

/** Actions that last as long as their button is down, and where. The others happen once. */
const HELD = { jump: 'both', sprint: 'foot', horn: 'car', winch_in: 'car', winch_out: 'car', car_extra: 'car' };
const [CONFIRM, BACK, LEFT_TRIGGER, RIGHT_TRIGGER, VIEW, MENU] = [0, 1, 6, 7, 8, 9];
const [UP, DOWN, LEFT, RIGHT] = [12, 13, 14, 15];

/** Nothing inside the dead zone, then evenly up to 1. */
export function pastDeadZone(value, zone = GAMEPAD.deadZone) {
  const size = Math.abs(value);
  return size <= zone ? 0 : Math.sign(value) * Math.min(1, (size - zone) / (GAMEPAD.full - zone));
}

/**
 * Reads the first gamepad with the standard layout once a frame. In play it feeds `input`; in the menu it moves
 * the focus. Unplugging it pauses the game, if it was in use.
 * @param {() => (Gamepad | null)[]} read replaced by the tests
 */
export function createGamepad(ctx, read = () => navigator.getGamepads?.() ?? []) {
  const { input } = ctx;
  const down = new Array(17).fill(false);
  let connected = null; // the index of the one in use
  let repeatIn = 0;
  let wasEnabled = false;

  const find = () => {
    for (const pad of read()) if (pad?.connected && pad.mapping === 'standard') return pad;
    return null;
  };
  const release = () => {
    for (const action of ['forward', 'back', 'left', 'right', 'sprint', 'jump', 'lower', 'horn', 'winch_in', 'winch_out', 'car_extra']) input.push('pad', action, 0);
  };
  const isActive = (pad) => pad.buttons.some((b) => b.pressed) || pad.axes.some((a) => Math.abs(a) > 0.4);

  if (ctx.events) createRumble(ctx, find);

  const inMenu = (pad, hit, dt) => {
    const page = ctx.menu.element;
    if (hit(CONFIRM)) {
      const now = document.activeElement;
      if (page.contains(now)) now.click();
      else moveFocus(page, 0, 0);
    } else if (hit(BACK)) {
      if (!ctx.menu.back() && ctx.menu.screen === 'pause') ctx.play();
    } else if (hit(MENU)) ctx.play();
    else if (hit(VIEW)) ctx.openMap();
    const x = Number(pad.buttons[RIGHT]?.pressed || pad.axes[0] > 0.6) - Number(pad.buttons[LEFT]?.pressed || pad.axes[0] < -0.6);
    const y = Number(pad.buttons[DOWN]?.pressed || pad.axes[1] > 0.6) - Number(pad.buttons[UP]?.pressed || pad.axes[1] < -0.6);
    repeatIn -= dt;
    if (!x && !y) repeatIn = 0; // the next push counts at once
    else if (repeatIn <= 0) {
      repeatIn = GAMEPAD.repeat;
      const now = document.activeElement;
      if (x && now?.type === 'range') {
        now[x > 0 ? 'stepUp' : 'stepDown']();
        now.dispatchEvent(new Event('input', { bubbles: true }));
      } else moveFocus(ctx.menu.element, x, y);
    }
  };

  const lookAround = (pad, dt) => {
    const turn = pastDeadZone(pad.axes[2]);
    const tilt = pastDeadZone(pad.axes[3]);
    if (turn || tilt) input.look(turn * Math.abs(turn) * GAMEPAD.look * dt, tilt * Math.abs(tilt) * GAMEPAD.look * 0.7 * dt);
  };
  const pushStick = (x, ahead) => {
    input.push('pad', 'forward', Math.max(0, ahead));
    input.push('pad', 'back', Math.max(0, -ahead));
    input.push('pad', 'right', Math.max(0, x));
    input.push('pad', 'left', Math.max(0, -x));
  };
  const inPhoto = (pad, hit, dt) => {
    pushStick(pastDeadZone(pad.axes[0]), -pastDeadZone(pad.axes[1]));
    input.push('pad', 'jump', pad.buttons[RIGHT_TRIGGER]?.value ?? 0);
    input.push('pad', 'lower', pad.buttons[LEFT_TRIGGER]?.value ?? 0);
    lookAround(pad, dt);
    if (hit(CONFIRM)) input.press('photo');
    else if (hit(BACK) || hit(MENU)) ctx.closePhoto();
  };

  const inPlay = (pad, hit, dt) => {
    const driving = ctx.player.state.vehicleId !== null || Boolean(ctx.player.state.aboard);
    const x = pastDeadZone(pad.axes[0]);
    const y = pastDeadZone(pad.axes[1]);
    const right = pad.buttons[RIGHT_TRIGGER]?.value ?? 0;
    const left = pad.buttons[LEFT_TRIGGER]?.value ?? 0;
    const ahead = driving ? right - left : -y;
    pushStick(x, ahead);
    // Gears changed by hand have their buttons for themselves.
    const gears = driving && ctx.driving?.byHand;
    const height = driving && ctx.extras?.offered;
    const taken = (index, action) => (action === 'car_extra' ? !height : height && input.buttons.some(([other, name]) => other === index && name === 'car_extra') ? true : action.startsWith('gear_') ? !gears : gears && input.buttons.some(([other, name]) => other === index && name.startsWith('gear_')));
    for (const [index, action] of input.buttons) {
      const where = HELD[action];
      if (!where) continue;
      const counts = where === 'both' || (where === 'car') === driving;
      const goesOn = action === 'sprint' && input.sprintToggles; // the press alone counts
      input.push('pad', action, counts && !goesOn && !taken(index, action) ? Number(pad.buttons[index]?.pressed ?? false) : 0);
    }
    if (!driving && right > 0.5) input.push('pad', 'sprint', 1);
    lookAround(pad, dt);
    if (hit(MENU)) return ctx.stopPlay();
    for (const [index, action] of input.buttons) {
      const where = HELD[action] ?? 'both';
      if (hit(index) && !taken(index, action) && (where === 'both' || (where === 'car') === driving)) input.press(action);
    }
    return undefined;
  };

  return {
    /** Once a frame, before the fixed steps. */
    poll(dt) {
      const pad = find();
      if (!pad) {
        if (connected === null) return;
        connected = null;
        release();
        if (input.source !== 'pad') return;
        input.use('keys');
        if (input.enabled) ctx.stopPlay();
        ctx.hud.toast('Gamepad disconnected');
        return;
      }
      if (connected !== pad.index) {
        connected = pad.index;
        for (let i = 0; i < down.length; i++) down[i] = pad.buttons[i]?.pressed ?? false;
      }
      if (!document.hasFocus()) return release();
      if (input.source !== 'pad') {
        if (!isActive(pad)) return undefined;
        input.use('pad');
      }
      if (wasEnabled !== input.enabled) {
        wasEnabled = input.enabled;
        repeatIn = GAMEPAD.repeat;
      }
      const hit = (index) => Boolean(pad.buttons[index]?.pressed) && !down[index];
      if (input.capture) {
        for (let i = 0; i < down.length && input.capture; i++) if (hit(i)) input.capture(i);
      } else if (ctx.cityMap.open) {
        if (hit(BACK) || hit(VIEW)) ctx.closeMap();
      } else if (ctx.photo?.open) inPhoto(pad, hit, dt);
      else if (input.enabled) inPlay(pad, hit, dt);
      else inMenu(pad, hit, dt);
      for (let i = 0; i < down.length; i++) down[i] = pad.buttons[i]?.pressed ?? false;
      return undefined;
    },
  };
}
