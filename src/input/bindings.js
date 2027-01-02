/** Which key and which gamepad button does what, and what they are called. Gameplay code only sees the names of the actions. */

/** One key for each action that the player can change. `with` says where it counts: on foot, in a car, or in a car with gears changed by hand, where it goes before the others. */
export const ACTIONS = {
  forward: { key: 'KeyW', name: 'Forward, or accelerate' },
  back: { key: 'KeyS', name: 'Back, or brake' },
  left: { key: 'KeyA', name: 'Left' },
  right: { key: 'KeyD', name: 'Right' },
  sprint: { key: 'ShiftLeft', pad: 10, with: ['foot'], name: 'Sprint' },
  jump: { key: 'Space', pad: 0, name: 'Jump, or handbrake' },
  interact: { key: 'KeyE', pad: 3, name: 'Enter or exit a car or the motorboat' },
  reset: { key: 'KeyR', pad: 2, name: 'Reset the car or the motorboat' },
  toggle_camera: { key: 'KeyV', pad: 5, name: 'First or third person' },
  toggle_map: { key: 'KeyM', pad: 8, name: 'City map' },
  horn: { key: 'KeyH', pad: 10, with: ['car'], name: 'Horn' },
  start_race: { key: 'KeyF', pad: 1, name: 'Start a race' },
  restart_race: { key: 'KeyT', pad: 13, name: 'Restart a race' },
  hook: { key: 'KeyG', pad: 4, with: ['car'], name: 'Tow truck, harbour tractor: hook, unhook' },
  winch_in: { key: 'KeyC', pad: 12, with: ['car'], name: 'Tow truck: winch in' },
  winch_out: { key: 'KeyX', pad: 14, with: ['car'], name: 'Tow truck: winch out' },
  gear_up: { key: 'Digit2', pad: 5, with: ['gears'], name: 'Gear up, if you change them' },
  gear_down: { key: 'Digit1', pad: 4, with: ['gears'], name: 'Gear down, if you change them' },
  car_extra: { key: 'KeyB', pad: 11, with: ['car'], name: 'What this vehicle can do: ride height, water and more' },
  photo: { key: 'KeyP', name: 'Photo mode, and the picture' },
  lower: { key: 'KeyQ', name: 'Photo mode: down' },
};
/** Work as well, as long as the player has not given them to something else. */
const MORE_KEYS = { ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right', ShiftRight: 'sprint' };
const MORE_BUTTONS = { 11: 'toggle_camera', 15: 'hook' };
/** Came later: whoever had given their keys to something else keeps that, and these take the first free one. */
const LATER = ['gear_up', 'gear_down', 'car_extra'];
const SPARE = [4, 3, 6, 5, 8, 7, 0, 9].map((n) => `Digit${n}`).concat(['KeyZ', 'KeyB', 'KeyN', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI', 'KeyO', 'KeyY']);
/** Never to be changed. F4 only does something with ?debug=1. */
const FIXED = { F2: 'cycle_quality', F3: 'toggle_stats', F4: 'toggle_crowd_view' };

const BUTTON_NAMES = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'Left shoulder', 5: 'Right shoulder', 8: 'View', 10: 'Left stick', 11: 'Right stick', 12: 'D-pad up', 13: 'D-pad down', 14: 'D-pad left', 15: 'D-pad right' };
/** Buttons that can be given to an action: not the triggers, which drive, and not Menu, which pauses. */
export const FREE_BUTTONS = Object.keys(BUTTON_NAMES).map(Number);
const KEY_NAMES = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', NumpadEnter: 'Num Enter', Backspace: 'Backspace', Tab: 'Tab', CapsLock: 'Caps Lock',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '<',
  PageUp: 'Page Up', PageDown: 'Page Down', Home: 'Home', End: 'End', Insert: 'Insert', Delete: 'Delete',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .',
};

/** @param {string} code of a KeyboardEvent @returns {string} what is printed on it, or '' if it cannot be used */
export function keyName(code) {
  return KEY_NAMES[code] ?? /^(?:Key([A-Z])|Digit(\d))$/.exec(code)?.slice(1).find(Boolean) ?? (/^Numpad\d$/.test(code) ? `Num ${code.slice(-1)}` : '');
}
export const buttonName = (index) => BUTTON_NAMES[index] ?? '';

const everywhere = ['foot', 'car'];
const meet = (a, b) => (ACTIONS[a].with ?? everywhere).some((place) => (ACTIONS[b].with ?? everywhere).includes(place));
const usable = { key: (value) => typeof value === 'string' && keyName(value) !== '', pad: (value) => FREE_BUTTONS.includes(value) };
/** On the keyboard every key does one thing; a button may do one on foot and another in a car. */
const clash = { key: () => true, pad: meet };

/** @param {'key' | 'pad'} kind @returns {string[]} the actions that have one */
export const actionsOf = (kind) => Object.keys(ACTIONS).filter((action) => ACTIONS[action][kind] !== undefined);

/**
 * All of them, with what the player changed.
 * @param {'key' | 'pad'} kind
 * @param {Record<string, string | number> | undefined} own as it is saved: only what differs. Whatever does not fit is left out.
 */
export function bindingsOf(kind, own) {
  const all = Object.fromEntries(actionsOf(kind).map((action) => [action, ACTIONS[action][kind]]));
  for (const action in all) if (usable[kind](own?.[action])) all[action] = own[action];
  if (kind === 'key') {
    const used = (key, but) => Object.keys(all).some((other) => other !== but && all[other] === key);
    for (const action of LATER) if (own?.[action] === undefined && used(all[action], action)) all[action] = SPARE.find((key) => !used(key, action)) ?? all[action];
  }
  // The ride height came later than changed buttons too: it gives way, and shares the right stick with the camera, see gamepad.js.
  if (kind === 'pad' && own?.car_extra === undefined) {
    const used = (button) => Object.keys(all).some((other) => other !== 'car_extra' && all[other] === button && meet('car_extra', other));
    if (used(all.car_extra)) all.car_extra = FREE_BUTTONS.find((button) => !used(button)) ?? all.car_extra;
  }
  // A damaged save could give one key to two actions: then none of the changes counts.
  const list = Object.keys(all);
  const twice = list.some((a, i) => list.some((b, j) => j > i && all[a] === all[b] && clash[kind](a, b)));
  return twice ? Object.fromEntries(list.map((action) => [action, ACTIONS[action][kind]])) : all;
}

/** Only what differs from the start, as it is saved. */
export const ownOf = (kind, all) => Object.fromEntries(Object.entries(all).filter(([action, value]) => value !== ACTIONS[action][kind]));

/**
 * Gives an action another key or button. Whatever had it takes the old one in exchange.
 * @returns {{ own: object, swapped: string | null } | null} null if it cannot be used
 */
export function rebind(kind, own, action, value) {
  if (!usable[kind](value)) return null;
  const all = bindingsOf(kind, own);
  const old = all[action];
  let swapped = null;
  for (const other in all) {
    if (other === action || all[other] !== value || !clash[kind](action, other)) continue;
    all[other] = old;
    swapped = other;
  }
  all[action] = value;
  const result = ownOf(kind, all);
  // An exchange can put two on one button that meet somewhere, as on foot and in a car.
  if (Object.keys(ownOf(kind, bindingsOf(kind, result))).length !== Object.keys(result).length) return null;
  return { own: result, swapped };
}

/** @returns {Record<string, string>} from the code of a key to its action */
export function keyMap(own) {
  const map = { ...MORE_KEYS, ...FIXED };
  for (const [action, code] of Object.entries(bindingsOf('key', own))) map[code] = action;
  return map;
}
/** @returns {[number, string][]} button and action, also the ones that work as well */
export function buttonList(own) {
  const all = Object.entries(bindingsOf('pad', own)).map(([action, index]) => [index, action]);
  for (const [index, action] of Object.entries(MORE_BUTTONS)) if (!all.some(([used, by]) => used === Number(index) && by !== 'car_extra')) all.push([Number(index), action]);
  return all;
}
