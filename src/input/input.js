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
  KeyM: 'toggle_map',
  F2: 'cycle_quality',
  F3: 'toggle_stats',
};

/** @param {HTMLElement} canvas */
export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  const listeners = new Map();
  const codesDown = new Set();
  const look = { x: 0, y: 0 };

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
    isHeld: (action) => input.enabled && held.has(action),
    /** True during the first fixed step after the key went down. */
    wasPressed: (action) => pressed.has(action),
    axis: (negative, positive) => Number(input.isHeld(positive)) - Number(input.isHeld(negative)),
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
      look.x = 0;
      look.y = 0;
    },
  };
  return input;
}
