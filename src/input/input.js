import { bindingsOf, buttonList, buttonName, keyMap, keyName } from './bindings.js';

/** What the prompts call an action on a screen that is touched. Keys and buttons have their own names. */
const TOUCH_LABELS = { interact: 'Get in', start_race: 'Go', restart_race: 'Again', reset: 'Reset', gear_up: 'Gear up', gear_down: 'Gear down', pause: 'Pause', hook: 'Hook', winch_in: 'Wind in', winch_out: 'Wind out' };

/** @param {HTMLElement} canvas */
export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  const listeners = new Map();
  const codesDown = new Set();
  const look = { x: 0, y: 0 };
  const strengths = { pad: {}, touch: {} }; // of each action, 0 to 1
  const strengthOf = (action) => Math.max(Number(held.has(action)), strengths.pad[action] ?? 0, strengths.touch[action] ?? 0);
  const sourceListeners = [];
  let keys = keyMap();
  let names = {};
  const latched = { on: false }; // a sprint that goes on until the next press

  const refresh = () => {
    held.clear();
    for (const code of codesDown) if (keys[code]) held.add(keys[code]);
  };

  window.addEventListener('keydown', (event) => {
    const action = keys[event.code];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    // Menus keep the keys that move sliders and press buttons.
    if (!input.enabled && /^(Arrow|Space|Enter|Tab|Page|Home|End)/.test(event.code)) return;
    event.preventDefault();
    input.use('keys');
    if (event.repeat) return;
    codesDown.add(event.code);
    refresh();
    input.press(action);
  });
  window.addEventListener('keyup', (event) => {
    codesDown.delete(event.code);
    refresh();
  });
  window.addEventListener('blur', () => input.clear());
  document.addEventListener('mousemove', (event) => {
    if (document.pointerLockElement !== canvas && !input.freeLook) return;
    look.x += event.movementX;
    look.y += event.movementY;
  });

  const input = {
    enabled: false,
    /** Read mouse movement without pointer lock. */
    freeLook: false,
    /** What the player uses now: 'keys' (with the mouse), 'pad' or 'touch'. */
    source: 'keys',
    /** @param {{ keys?: object, pad?: object }} own what the player changed, see bindings.js */
    bind({ keys: ownKeys, pad } = {}) {
      input.clear();
      keys = keyMap(ownKeys);
      input.buttons = buttonList(pad);
      const [byKey, byPad] = [bindingsOf('key', ownKeys), bindingsOf('pad', pad)];
      names = {
        keys: Object.fromEntries(Object.entries(byKey).map(([action, code]) => [action, keyName(code)])),
        pad: Object.fromEntries(Object.entries(byPad).map(([action, index]) => [action, buttonName(index)])),
      };
    },
    /** Gamepad buttons and their actions. */
    buttons: buttonList(),
    /** Takes the next gamepad button in place of the game, while the player picks one. */
    capture: null,
    /** One press starts a sprint and the next one ends it. */
    sprintToggles: false,
    /** Ends a sprint that goes on by itself. */
    rest: () => (latched.on = false),
    use(source) {
      if (input.source === source) return;
      input.source = source;
      for (const handler of sourceListeners) handler(source);
    },
    onSource: (handler) => sourceListeners.push(handler),
    label: (action) => (action === 'pause' ? { keys: 'Esc', pad: 'Menu', touch: 'Pause' }[input.source] : (input.source === 'touch' ? TOUCH_LABELS : names[input.source])[action] ?? names.keys[action]),
    /** Hold an action down partly, for sticks and triggers. */
    push(source, action, strength) {
      strengths[source][action] = strength;
    },
    /** Look around, in mouse pixels. */
    look(x, y) {
      look.x += x;
      look.y += y;
    },
    isHeld: (action) => input.enabled && (action === 'sprint' && input.sprintToggles ? latched.on || (strengths.pad.sprint ?? 0) > 0.5 || (strengths.touch.sprint ?? 0) > 0.5 : strengthOf(action) > 0.5),
    /** True during the first fixed step after the key went down. */
    wasPressed: (action) => pressed.has(action),
    /** -1 to 1. */
    axis: (negative, positive) => (input.enabled ? strengthOf(positive) - strengthOf(negative) : 0),
    press(action) {
      listeners.get(action)?.forEach((handler) => handler());
      if (!input.enabled) return;
      pressed.add(action);
      if (action === 'sprint') latched.on = !latched.on;
    },
    /** For interface actions that must also work while paused. */
    onPress(action, handler) {
      if (!listeners.has(action)) listeners.set(action, []);
      listeners.get(action).push(handler);
    },
    /** Set an action's held state from code (benchmark and tests). */
    simulate(action, down) {
      if (down) held.add(action);
      else held.delete(action);
    },
    /** Move the mouse from code, in pixels. */
    simulateLook(x, y) {
      look.x += x;
      look.y += y;
    },
    endFixedStep: () => pressed.clear(),
    /** Mouse movement since the last call, in pixels. */
    takeLook(out) {
      out.x = look.x;
      out.y = look.y;
      look.x = 0;
      look.y = 0;
      return out;
    },
    clear() {
      codesDown.clear();
      held.clear();
      pressed.clear();
      latched.on = false;
      for (const source in strengths) for (const action in strengths[source]) strengths[source][action] = 0;
      look.x = 0;
      look.y = 0;
    },
  };
  input.bind();
  return input;
}
