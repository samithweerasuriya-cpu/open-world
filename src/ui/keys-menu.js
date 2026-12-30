import { ACTIONS, actionsOf, bindingsOf, buttonName, FREE_BUTTONS, keyName, rebind } from '../input/bindings.js';

const element = (id) => document.getElementById(id);
const PAGES = {
  key: { list: 'key-list', note: 'key-note', reset: 'key-defaults', setting: 'keys', name: keyName, ask: 'Press a key', start: 'Choose a line, then press its new key. Esc cancels.' },
  pad: { list: 'pad-list', note: 'pad-note', reset: 'pad-defaults', setting: 'pad', name: buttonName, ask: 'Press a button', start: 'Choose a line, then press its new button. Esc cancels. Sticks, triggers and Menu stay as they are.' },
};

/** The two pages on which keys and gamepad buttons are changed, and the page that lists them. */
export function createKeysMenu(ctx) {
  const { settings, input } = ctx;
  let waiting = null; // { kind, action }
  const rows = { key: {}, pad: {} };

  const say = (kind, text) => (element(PAGES[kind].note).textContent = text);
  const show = () => {
    for (const kind in PAGES) {
      const all = bindingsOf(kind, settings.values[PAGES[kind].setting]);
      for (const action in rows[kind]) {
        const asked = waiting?.kind === kind && waiting.action === action;
        rows[kind][action].textContent = asked ? PAGES[kind].ask : PAGES[kind].name(all[action]);
        rows[kind][action].classList.toggle('asked', asked);
      }
    }
    // The page "Controls" names what counts now.
    for (const cell of document.querySelectorAll('[data-keys], [data-pad]')) {
      const kind = cell.dataset.keys ? 'key' : 'pad';
      const actions = cell.dataset.keys ?? cell.dataset.pad;
      const all = bindingsOf(kind, settings.values[PAGES[kind].setting]);
      const names = actions.split(' ').map((action) => PAGES[kind].name(all[action]));
      cell.textContent = [...new Set(names)].join(cell.dataset.keys?.startsWith('forward') ? ' ' : ', ');
    }
  };
  const stop = () => {
    waiting = null;
    input.capture = null;
    show();
  };
  const take = (value) => {
    const { kind, action } = waiting;
    const page = PAGES[kind];
    const result = rebind(kind, settings.values[page.setting], action, value);
    if (!result) return say(kind, 'That one cannot be used here. Try another.');
    settings.set(page.setting, result.own);
    ctx.applyBindings();
    say(kind, result.swapped ? `${ACTIONS[result.swapped].name} is now ${page.name(bindingsOf(kind, result.own)[result.swapped])}.` : '');
    return stop();
  };

  for (const kind in PAGES) {
    const list = element(PAGES[kind].list);
    for (const action of actionsOf(kind)) {
      const row = document.createElement('div');
      row.className = 'setting binding';
      const label = document.createElement('span');
      label.textContent = ACTIONS[action].name;
      label.id = `${kind}-${action}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `${kind}-${action}-now`;
      button.setAttribute('aria-labelledby', `${label.id} ${button.id}`);
      button.addEventListener('click', () => {
        say(kind, PAGES[kind].start);
        waiting = { kind, action };
        // The press that chose this line must not be the answer.
        input.capture = kind === 'pad' ? (index) => waiting?.kind === 'pad' && FREE_BUTTONS.includes(index) && take(index) : () => {};
        show();
      });
      button.addEventListener('blur', () => waiting?.action === action && waiting.kind === kind && stop());
      row.append(label, button);
      list.append(row);
      rows[kind][action] = button;
    }
    element(PAGES[kind].reset).addEventListener('click', () => {
      settings.set(PAGES[kind].setting, {});
      ctx.applyBindings();
      say(kind, 'As at the start.');
      show();
    });
    say(kind, PAGES[kind].start);
  }
  // Before the menu and the game hear it.
  window.addEventListener('keydown', (event) => {
    if (!waiting) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code === 'Escape') stop();
    else if (waiting.kind === 'key') take(event.code);
  }, true);

  return { refresh: show, stop };
}
