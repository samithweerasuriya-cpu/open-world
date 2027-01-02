import { TOUCH } from '../config.js';

const SVG = 'http://www.w3.org/2000/svg';
/** Drawn in a box of 24 by 24. */
const ICONS = {
  gas: 'M12 4l7 8h-4v8H9v-8H5z',
  brake: 'M12 20l-7-8h4V4h6v8h4z',
  handbrake: 'M12 4a8 8 0 100 16 8 8 0 000-16zM9 8h4a3 3 0 010 6h-2v3H9z',
  jump: 'M12 3l6 7h-4v5h-4v-5H6zM6 18h12v2H6z',
  door: 'M5 12l3-6h9v13H5zM14 13h2',
  camera: 'M4 7h4l2-2h4l2 2h4v12H4zM12 10a3 3 0 100 6 3 3 0 000-6z',
  reset: 'M12 5a7 7 0 107 7h-2a5 5 0 11-5-5v3l5-4-5-4z',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  up: 'M12 5l7 8h-4v6H9v-6H5z',
  down: 'M12 19l-7-8h4V5h6v6h4z',
  horn: 'M4 10h4l7-5v14l-7-5H4zM17 9a5 5 0 010 6M19 7a8 8 0 010 10',
  hook: 'M12 3v8M12 11a4.5 4.5 0 104.5 4.5M10 3h4',
  'winch-in': 'M4 5h16M12 20V9M8 13l4-4 4 4',
  'winch-out': 'M4 5h16M12 9v11M8 16l4 4 4-4',
  'ride-height': 'M4 20h16M12 4v12M8 8l4-4 4 4M8 12l4 4 4-4',
  'gear-up': 'M5 14l7-7 7 7M5 19l7-7 7 7',
  'gear-down': 'M5 5l7 7 7-7M5 10l7 7 7-7',
  flag: 'M6 3v18M6 4h12l-3 4 3 4H6z',
};
/** when: 'foot', 'car', 'near' (on foot, beside a car), 'start' (on the start line), 'finish' (after a race), 'stop' (during a small activity), 'hook' (a car behind the tow truck), 'towing', 'gears' (changed by hand), 'ride' (a car whose height can be set) or 'photo' (photo mode). */
const BUTTONS = [
  { id: 'gas', label: 'Gas', hold: 'forward', when: ['car'] },
  { id: 'brake', label: 'Brake', hold: 'back', when: ['car'] },
  { id: 'handbrake', label: 'Handbrake', hold: 'jump', when: ['car'] },
  { id: 'jump', label: 'Jump', press: 'jump', when: ['foot'] },
  { id: 'door', label: 'Get in', press: 'interact', when: ['near', 'car'] },
  { id: 'horn', label: 'Horn', hold: 'horn', when: ['car'] },
  { id: 'camera', label: 'View', press: 'toggle_camera', when: ['foot', 'car'] },
  { id: 'reset', label: 'Reset', press: 'reset', when: ['car'] },
  { id: 'flag', label: 'Go', press: 'start_race', when: ['start', 'finish', 'stop'] },
  { id: 'hook', label: 'Hook', press: 'hook', when: ['hook', 'towing'] },
  { id: 'winch-in', label: 'Wind in', hold: 'winch_in', when: ['towing'] },
  { id: 'winch-out', label: 'Wind out', hold: 'winch_out', when: ['towing'] },
  { id: 'ride-height', label: 'Height', press: 'car_extra', hold: 'car_extra', when: ['ride'] },
  { id: 'gear-up', label: 'Gear up', press: 'gear_up', when: ['gears'] },
  { id: 'gear-down', label: 'Gear down', press: 'gear_down', when: ['gears'] },
  { id: 'map', label: 'Map', press: 'toggle_map', when: ['foot', 'car'] },
  { id: 'pause', label: 'Pause', when: ['foot', 'car'] },
  { id: 'up', label: 'Up', hold: 'jump', when: ['photo'] },
  { id: 'down', label: 'Down', hold: 'lower', when: ['photo'] },
];

const NO_TOW = { state: { vehicleId: null, offered: null } };

function drawIcon(path) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

/**
 * Controls on the screen: a stick that appears under the left thumb, dragging on the right to look, and buttons.
 * They show while the player uses touch, and make way for a keyboard, a mouse or a gamepad. The stick walks, or
 * steers in a car. Every finger is followed on its own.
 */
export function createTouch(ctx) {
  const { input, settings } = ctx;
  const root = document.getElementById('touch');
  const stick = document.getElementById('touch-stick');
  const knob = stick.firstElementChild;
  const own = () => settings.values.touch;
  const thumb = { id: null, x: 0, y: 0 };
  const eye = { id: null, x: 0, y: 0 };
  const parts = {};
  let state = '';
  let line = ''; // what the flag button offers: 'start', 'finish' or 'stop'

  const push = (action, strength) => input.push('touch', action, strength);
  const drivingNow = () => (ctx.player.state.vehicleId !== null || ctx.player.state.aboard) && !ctx.photo?.open;
  const lift = () => {
    thumb.id = null;
    stick.hidden = true;
    for (const action of drivingNow() ? ['left', 'right'] : ['left', 'right', 'forward', 'back', 'sprint']) push(action, 0);
  };
  const letGo = () => {
    lift();
    for (const action of ['forward', 'back', 'sprint']) push(action, 0);
    eye.id = null;
    push('jump', 0);
    push('lower', 0);
    push('horn', 0);
    push('car_extra', 0);
    push('winch_in', 0);
    push('winch_out', 0);
    for (const id in parts) parts[id].classList.remove('down');
  };
  const vibrate = (ms) => {
    if (own().vibrate && input.source === 'touch') navigator.vibrate?.(ms);
  };

  const moveStick = (x, y) => {
    const reach = TOUCH.stick * own().size;
    const far = Math.hypot(x, y);
    const scale = far > reach ? reach / far : 1;
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    const across = Math.max(-1, Math.min(1, x / reach));
    const ahead = Math.max(-1, Math.min(1, -y / reach));
    const past = (value) => (Math.abs(value) < TOUCH.deadZone ? 0 : (value - Math.sign(value) * TOUCH.deadZone) / (1 - TOUCH.deadZone));
    push('left', Math.max(0, -past(across)));
    push('right', Math.max(0, past(across)));
    if (drivingNow()) return; // gas and brake belong to their buttons: a thumb that steers must not let go of them
    push('forward', Math.max(0, past(ahead)));
    push('back', Math.max(0, -past(ahead)));
    push('sprint', far > reach * TOUCH.sprint ? 1 : 0);
  };

  root.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (event.target.closest('button')) return;
    const left = event.clientX < window.innerWidth * TOUCH.split;
    const finger = left === own().left ? eye : thumb; // the stick is on the left, unless the player swapped them
    if (finger.id !== null) return;
    finger.id = event.pointerId;
    finger.x = event.clientX;
    finger.y = event.clientY;
    root.setPointerCapture(event.pointerId);
    if (finger !== thumb) return;
    stick.hidden = false;
    stick.style.left = `${event.clientX}px`;
    stick.style.top = `${event.clientY}px`;
    moveStick(0, 0);
  });
  root.addEventListener('pointermove', (event) => {
    if (event.pointerId === thumb.id) moveStick(event.clientX - thumb.x, event.clientY - thumb.y);
    else if (event.pointerId === eye.id) {
      input.look((event.clientX - eye.x) * TOUCH.look, (event.clientY - eye.y) * TOUCH.look);
      eye.x = event.clientX;
      eye.y = event.clientY;
    }
  });
  const up = (event) => {
    if (event.pointerId === thumb.id) lift();
    else if (event.pointerId === eye.id) eye.id = null;
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('contextmenu', (event) => event.preventDefault());

  for (const { id, label, hold, press } of BUTTONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `touch-${id}`;
    button.tabIndex = -1;
    const text = document.createElement('span');
    text.textContent = label;
    button.append(drawIcon(ICONS[id]), text);
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      button.classList.add('down');
      if (hold) push(hold, 1);
      if (id === 'pause') ctx.stopPlay();
      else if (press) input.press(id === 'flag' && line !== 'start' ? 'restart_race' : press); // what its label says
      vibrate(TOUCH.tap);
    });
    const release = () => {
      button.classList.remove('down');
      if (hold) push(hold, 0);
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    root.append(button);
    parts[id] = button;
  }

  const allowed = () => own().controls !== 'off';
  // Whatever is used last decides. In the capture phase, so that a click already knows.
  window.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') input.use(own().controls === 'on' ? 'touch' : 'keys');
    else if (allowed()) input.use('touch');
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && input.enabled) ctx.stopPlay();
  });
  ctx.events.on('vehicle_collided', ({ vehicleId, impulse }) => {
    if (vehicleId === ctx.player.state.vehicleId && impulse > TOUCH.crash) vibrate(TOUCH.crashMs);
  });

  const upright = window.matchMedia('(orientation: portrait)');
  const touch = {
    get shown() {
      return !root.hidden;
    },
    /** Size, place and strength from the settings. */
    refresh() {
      const { size, opacity, left } = own();
      document.documentElement.style.setProperty('--size', size); // on the page, since messages keep clear of the buttons
      root.style.setProperty('--strength', opacity);
      root.classList.toggle('mirrored', left);
      if (own().controls === 'on') input.use('touch');
      else if (!allowed() && input.source === 'touch') input.use('keys');
      document.body.toggleAttribute('data-touch', input.source === 'touch');
    },
    /** Once a frame. The page is touched only when something changes. */
    update() {
      const shown = input.source === 'touch' && input.enabled;
      if (root.hidden === shown) {
        root.hidden = !shown;
        letGo();
      }
      if (!shown) return;
      const { vehicleId } = ctx.player.state;
      const { race } = ctx;
      const car = vehicleId !== null || Boolean(ctx.player.state.aboard);
      const { garage } = ctx;
      const beside = !car && !garage?.inside && (Boolean(ctx.boats?.nearby) || ctx.vehicles.nearest(ctx.player.transform.current.position) !== null);
      const does = car ? 'Get out' : beside ? 'Get in' : garage?.does ?? ''; // the button for doors
      const near = !car && does !== '';
      line = race.phase === 'finished' ? 'finish' : (race.atStart || ctx.runs?.atStart) && car && !garage?.claims && !ctx.police?.hunting ? 'start' : ctx.runs?.active ? 'stop' : '';
      const photo = Boolean(ctx.photo?.open);
      const { state: tow } = ctx.towing ?? NO_TOW;
      const load = ctx.cargo?.state; // a container on the rope, or near it: nothing to wind there
      const winch = !car ? '' : tow.vehicleId !== null && tow.truckId === vehicleId ? 'towing' : load?.hooked != null ? 'hook held' : tow.offered !== null || load?.offered != null ? 'hook' : '';
      const now = photo ? 'photo' : `${car ? 'car' : 'foot'} ${near ? `near ${does.replace(' ', '-')}` : ''} ${line} ${ctx.driving?.byHand ? 'gears' : ''} ${car && ctx.extras?.offered ? 'ride' : ''} ${winch}`;
      if (now !== state) {
        if (photo || state === 'photo' || car !== state.startsWith('car')) letGo();
        if (state.endsWith('towing') && winch !== 'towing') {
          push('winch_in', 0); // the buttons go, maybe from under a finger
          push('winch_out', 0);
        }
        state = now;
        const words = now.split(' ');
        for (const { id, when } of BUTTONS) parts[id].hidden = !when.some((word) => words.includes(word));
        parts.door.lastChild.textContent = does;
        parts['ride-height'].lastChild.textContent = ctx.extras?.offered?.touch ?? '';
        parts.hook.lastChild.textContent = winch === 'towing' || winch === 'hook held' ? 'Unhook' : 'Hook';
        parts.flag.lastChild.textContent = { finish: 'Again', stop: 'Stop' }[line] ?? 'Go';
      }
      if (own().gas && car && !photo && !parts.gas.classList.contains('down')) push('forward', parts.brake.classList.contains('down') ? 0 : 1);
    },
  };
  input.onSource(() => touch.refresh());
  upright.addEventListener('change', () => {
    if (upright.matches && input.source === 'touch' && input.enabled) ctx.stopPlay();
  });
  touch.refresh();
  return touch;
}

/** The whole screen, lying down, where the browser allows it. */
export async function fillScreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch {
    // Not every phone can; the game runs in the page as well.
  }
}
