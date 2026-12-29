/** Key codes to named actions. Gameplay code only sees the action names. */
const BINDINGS = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  Space: 'jump', // also the handbrake
  KeyE: 'interact',
  KeyR: 'reset',
  KeyV: 'toggle_camera',
  KeyF: 'start_race',
  KeyT: 'restart_race',
  KeyH: 'horn',
  KeyG: 'hook', // of the tow truck
  KeyC: 'winch_in',
  KeyX: 'winch_out',
  KeyM: 'toggle_map',
  KeyP: 'photo', // opens photo mode, and takes the picture there
  KeyQ: 'lower', // the camera in photo mode
  F2: 'cycle_quality',
  F3: 'toggle_stats',
  F4: 'toggle_crowd_view', // with ?debug=1
};

/** What the prompts call an action, by what the player uses now. */
const LABELS = {
  keys: { interact: 'E', start_race: 'F', restart_race: 'T', reset: 'R', pause: 'Esc', hook: 'G', winch_in: 'C', winch_out: 'X' },
  touch: { interact: 'Get in', start_race: 'Go', restart_race: 'Again', reset: 'Reset', pause: 'Pause', hook: 'Hook', winch_in: 'Wind in', winch_out: 'Wind out' },
  pad: { interact: 'Y', start_race: 'B', restart_race: 'D-pad down', reset: 'X', pause: 'Menu', hook: 'Left shoulder', winch_in: 'D-pad up', winch_out: 'D-pad left' },
};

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

  const refresh = () => {
    held.clear();
    for (const code of codesDown) held.add(BINDINGS[code]);
  };

  window.addEventListener('keydown', (event) => {
    const action = BINDINGS[event.code];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    // Menus keep the keys that move sliders and press buttons.
    if (!input.enabled && /^(Arrow|Space)/.test(event.code)) return;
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
    use(source) {
      if (input.source === source) return;
      input.source = source;
      for (const handler of sourceListeners) handler(source);
    },
    onSource: (handler) => sourceListeners.push(handler),
    label: (action) => LABELS[input.source]?.[action] ?? LABELS.keys[action],
    /** Hold an action down partly, for sticks and triggers. */
    push(source, action, strength) {
      strengths[source][action] = strength;
    },
    /** Look around, in mouse pixels. */
    look(x, y) {
      look.x += x;
      look.y += y;
    },
    isHeld: (action) => input.enabled && strengthOf(action) > 0.5,
    /** True during the first fixed step after the key went down. */
    wasPressed: (action) => pressed.has(action),
    /** -1 to 1. */
    axis: (negative, positive) => (input.enabled ? strengthOf(positive) - strengthOf(negative) : 0),
    press(action) {
      listeners.get(action)?.forEach((handler) => handler());
      if (input.enabled) pressed.add(action);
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
      for (const source in strengths) for (const action in strengths[source]) strengths[source][action] = 0;
      look.x = 0;
      look.y = 0;
    },
  };
  return input;
}
