/**
 * The listening page: every sound of the game alone. Open ./tests/sounds/ on the local server.
 * It plays through the game's own mixer, so what is heard here is what the game plays.
 */
import { createAround } from '../../src/audio/around.js';
import { createBeds, noPlace } from '../../src/audio/beds.js';
import { createCarSounds } from '../../src/audio/car-sounds.js';
import { makeLoops } from '../../src/audio/loops.js';
import { createMixer } from '../../src/audio/mixer.js';
import { createPlaces } from '../../src/audio/places.js';
import { makeMusic, MUSIC, versionsOf } from './music.js';
import { makeSounds, SOUNDS } from '../../src/audio/sounds.js';
import { AROUND, BEDS, FEET } from '../../src/audio/spec.js';
import { PLAYER } from '../../src/config.js';
import { CAR_NAMES } from '../../src/names.js';
import { RATE } from '../../src/audio/synth.js';
import { createSettings } from '../../src/save/settings.js';
import { HANDLING } from '../../src/vehicles/handling.js';
import { createCityPlan } from '../../src/world/city-plan.js';
import { groundAt, SURFACES } from '../../src/world/underfoot.js';

const STRENGTHS = { Soft: 0.2, Normal: 0.55, Hard: 1 };
const STEPS = 8;
const ORDINARY_LANDING = 0.47; // after a jump on the spot
const GROUPS = {
  step: ['Footsteps', 'Walking in the game is a little softer than Normal, sprinting is close to Hard.'],
  jump: ['Jumping off', 'The game plays these near Normal.'],
  land: ['Landing', 'An ordinary jump lands a little softer than Normal; a long fall at Hard.'],
  car: ['Doors and starter', 'The game plays these at Hard.'],
  breath: ['Out of breath', 'In and out take turns while stamina is low. Soft is when it starts, Hard with nothing left.'],
  interface: ['Clicks and race signals', 'Always the same, so the strength changes nothing in the game: it plays them at Hard.'],
  ambience: ['Now and then', 'Each plays from as far away as in the game, a little to the left. Soft and Normal are the quietest the game uses.'],
  shout: ['Shouts', 'People in the street, from 9 m away.'],
  gasp: ['Fright', 'Somebody who jumps aside or falls, from 5 m away.'],
  hit: ['Hits', 'Soft is walking into it or a slow touch, Hard is a car at full speed. A prop that lands plays the same sound, softer.'],
};
const NAMES = {
  'breath-in': ['Breath in', ''],
  'breath-out': ['Breath out', ''],
  'ui-click': ['Click', 'every button in the menu'],
  'race-count': ['Countdown', 'three, two, one'],
  'race-go': ['Start', 'after the countdown'],
  'race-checkpoint': ['Checkpoint', ''],
  'race-finish': ['Finish', ''],
  'gull-0': ['Gull, long cry', 'near the shore'],
  'gull-1': ['Gull, two short cries', 'near the shore'],
  'gull-2': ['Gull, mewing', 'near the shore'],
  'shout-low': ['Shout, low voice', 'somebody in the street, without words'],
  'shout-high': ['Shout, high voice', 'somebody in the street, without words'],
  'gasp-low': ['Fright, low voice', 'jumping aside'],
  'gasp-high': ['Fright, high voice', 'jumping aside'],
  'ship-horn': ["Ship's horn", 'out at sea, every 3 to 7 minutes'],
  'far-siren': ['Far siren', 'streets away, every 4 to 10 minutes'],
  'far-clank': ['Yard', 'distant industry in the wasteland'],
  'sign-buzz': ['Buzzing sign', 'some bars, diners and electronics shops'],
  'tower-bell': ['Tower clock', 'strikes the hour on the market square'],
  thunder: ['Thunder', 'in a storm, after the flash'],
  steam: ['Steam vent', 'in the street, where the steam rises'],
  'car-starter': ['Starter', 'before the engine catches'],
  'car-door-open': ['Door opens', 'handle and latch'],
  'car-door-shut': ['Door falls shut', 'after getting in or out'],
  'hit-tin': ['Metal bin', 'litter bins'],
  'hit-box': ['Newspaper box', 'the red, blue and green boxes'],
  'hit-drum': ['Oil drum', 'barrels in the wasteland'],
  'hit-scrap': ['Scrap', 'planks and bent sheet on the ground'],
  'hit-rubbish': ['Rubbish bag', 'full plastic bags'],
  'hit-wood': ['Bench', 'wood'],
  'hit-slat': ['Crate, shop board', 'thin wood'],
  'hit-pole': ['Lamp post, traffic light', 'large steel pole'],
  'hit-thin-pole': ['Bus stop pole', 'thin steel pole'],
  'hit-iron': ['Hydrant, bollard', 'cast iron'],
  'hit-trunk': ['Tree', 'trunk and leaves'],
  'hit-stone': ['Rubble', 'stone and brick'],
  'hit-glass': ['Bus shelter', 'glass panel in a frame; it does not break'],
  'hit-car-bump': ['Car, light hit', 'touching a wall or another car; also under a hit on a heavy prop'],
  'hit-car-crash': ['Car, crash', 'a hard hit against anything'],
};

/** Metres from which each is usually heard. */
const AWAY = { shout: 9, gasp: 5, gull: 22, ship: 300, 'far-siren': 380, 'far-clank': 110, sign: 4, steam: 3, thunder: 0, 'tower-bell': 45 };
const spotOf = (id) => {
  const away = Object.entries(AWAY).find(([start]) => id.startsWith(start))[1];
  return { x: -away * 0.5, y: 0, z: -away * 0.87 };
};
const groupOf = (id) => (GROUPS[SOUNDS[id].bus] ? SOUNDS[id].bus : id.split('-')[0]);
const PLACE_NOTES = {
  city: ['Downtown', 'fans and mains hum behind the walls'],
  waves: ['Waterfront', 'waves on the beach'],
  boardwalk: ['Boardwalk', 'wind from the sea'],
  rain: ['Rain', 'everywhere, louder in a storm'],
  wasteland: ['Wasteland', 'wind over open ground, distant industry'],
};

const element = (id) => document.getElementById(id);
const title = (text) => text[0].toUpperCase() + text.slice(1);
const button = (text, press) => {
  const made = document.createElement('button');
  made.type = 'button';
  made.textContent = text;
  made.addEventListener('click', press);
  return made;
};
const nameOf = (id) => {
  if (NAMES[id]) return NAMES[id];
  const [kind, surface] = id.split('-');
  return [title(surface), { step: 'one step', jump: 'pushing off', land: 'both feet' }[kind]];
};

const buffers = {};
let context = null;
let mixer = null;
let carSounds = null;
const plan = createCityPlan(1);
const places = createPlaces(plan);
let beds = null;
let around = null; // single sounds during a walk
let place = noPlace(); // the ambience wanted now
let ambience = 1;
let car = null; // what is being driven, as in car-sounds.js
let strength = 'Normal';
let volume = createSettings({ get: () => null, set() {} }).values.volume;
let scene = 0; // number of the scene that may go on

const setVolume = () => {
  element('volume').value = volume;
  element('volume-value').textContent = `${Math.round(volume * 100)}%`;
  element('ambience').value = ambience;
  element('ambience-value').textContent = `${Math.round(ambience * 100)}%`;
  mixer?.setVolumes({ master: volume, effects: 1, ambience, muted: false });
};
/** Browsers allow sound only after a click, so the first button starts it. */
const ready = async () => {
  if (!context) {
    context = new AudioContext();
    mixer = createMixer(context, SOUNDS, buffers);
    setVolume();
    carSounds = createCarSounds(mixer);
    beds = createBeds(mixer);
    mixer.setInside(element('inside').checked);
    mixer.setOpen(!document.hidden);
    requestAnimationFrame(frame);
  }
  await context.resume();
};
let before = 0;
const frame = (now) => {
  const dt = Math.min(0.1, (now - before) / 1000);
  carSounds.update(dt, car);
  beds.update(dt, place);
  before = now;
  showCar();
  requestAnimationFrame(frame);
};
document.addEventListener('visibilitychange', () => mixer?.setOpen(!document.hidden));
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Runs a scene until it ends or another button is pressed. */
const play = async (body) => {
  const mine = ++scene;
  car = null;
  place = noPlace();
  await ready();
  mixer.listen(0, 0, 0, 1, 0, 0);
  await body(() => mine === scene);
  if (mine !== scene) return;
  car = null;
  place = noPlace();
  element('now').textContent = '';
};
const playOne = (id, variant) => play(async () => {
  element('now').textContent = `${nameOf(id)[0]}, variant ${variant + 1}, ${strength.toLowerCase()}`;
  const ambient = SOUNDS[id].bus === 'ambience';
  mixer.play(id, ambient ? Math.max(AROUND.strength[0], STRENGTHS[strength]) : STRENGTHS[strength], ambient ? spotOf(id) : null, variant);
  await wait(Math.max(1.5, buffers[id][variant].duration));
});
const walk = (name, strengthOfStep, pause) => play(async (going) => {
  for (const surface of SURFACES) {
    element('now').textContent = `${name}: ${surface}`;
    for (let i = 0; i < STEPS; i++) {
      if (!going()) return;
      mixer.play(`step-${surface}`, strengthOfStep);
      await wait(pause);
    }
    await wait(0.35);
  }
});
const jump = () => play(async (going) => {
  for (const surface of SURFACES) {
    if (!going()) return;
    element('now').textContent = `Jumping: ${surface}`;
    mixer.play(`jump-${surface}`, FEET.jump);
    await wait(0.73);
    if (!going()) return;
    mixer.play(`land-${surface}`, ORDINARY_LANDING);
    await wait(0.9);
  }
});

const listenTo = (name) => play(async (going) => {
  element('now').textContent = `${PLACE_NOTES[name][0]}, without end`;
  place = { ...noPlace(), [name]: 1, ...(name === 'wasteland' && { industry: 1 }) };
  while (going()) await wait(0.2);
});
const PACE = 0.242; // seconds from step to step, as in the game
/** A straight walk through the real city, with everything that would be heard on the way but no walls in it. */
const stroll = (name, from, to, z) => play(async (going) => {
  const way = Math.sign(to - from);
  const singles = createAround(plan, places, (id, ...how) => {
    const heard = mixer.play(id, ...how);
    if (heard) last = nameOf(id)[0].toLowerCase();
    return heard;
  });
  let last = '';
  let x = from;
  let step = 0;
  for (let before = performance.now(); going() && (to - x) * way > 0; ) {
    await wait(1 / 15);
    if (!going()) return;
    const now = performance.now();
    const dt = Math.min(0.5, (now - before) / 1000);
    before = now;
    x += PLAYER.walkSpeed * dt * way;
    const y = Math.max(0, plan.terrain.height(x, z)) + 1.7;
    place = places.at(x, z, noPlace());
    mixer.listen(x, y, z, 0, 0, way);
    mixer.update();
    singles.update(dt, x, y, z, place);
    step += dt;
    if (step >= PACE) {
      step -= PACE;
      if (element('steps').checked) mixer.play(`step-${groundAt(plan, x, z)}`, FEET.walk);
    }
    const parts = Object.entries(PLACE_NOTES).filter(([key]) => place[key] > 0.05).map(([key, [label]]) => `${label.toLowerCase()} ${Math.round(place[key] * 100)}%`);
    element('now').textContent = `${name}, ${Math.ceil(Math.abs(to - x) / PLAYER.walkSpeed)} s left: ${parts.join(', ')}${last && `; last heard: ${last}`}`;
  }
});

for (const name of Object.keys(STRENGTHS)) {
  element('strengths').append(button(name, () => {
    strength = name;
    showStrength();
  }));
}
const showStrength = () => {
  for (const b of element('strengths').children) b.setAttribute('aria-pressed', String(b.textContent === strength));
};
element('volume').addEventListener('input', () => {
  volume = Number(element('volume').value);
  setVolume();
});
element('ambience').addEventListener('input', () => {
  ambience = Number(element('ambience').value);
  setVolume();
});
element('scenes').append(
  button('Walk', () => walk('Walking', FEET.walk, 0.242)), // the pace of the game's gait
  button('Sprint', () => walk('Sprinting', FEET.sprint, 0.214)),
  button('Jump', jump),
  button('Stop', () => play(async () => {})),
);

/** Everything the game would read from the car. @param {string | null} type null for tyres and wind alone */
const drivenCar = (type) => ({ type, speed: 0, pace: 0, throttle: 0, slip: 0, grounded: 4, locked: false, surface: element('surface').value });
const setSpeed = (kmh) => {
  car.speed = kmh / 3.6;
  car.pace = Math.abs(car.speed);
};
const CRUISE = 75; // km/h
const REST = 1.4; // seconds of idling before and after
/** A drive with the game's own acceleration and brakes. */
const drive = async (type, going) => {
  const { acceleration, topSpeed, brake } = HANDLING[type];
  const now = element('now');
  car = drivenCar(type);
  now.textContent = `${CAR_NAMES[type]}: starting, idling`;
  await wait(REST + 0.5);
  const run = async (seconds, step) => {
    let last = performance.now();
    for (let left = seconds; left > 0 && going(); ) {
      await new Promise(requestAnimationFrame);
      const dt = Math.min(0.1, (performance.now() - last) / 1000);
      last = performance.now();
      left -= dt;
      if (!going() || step(dt) === false) return;
    }
  };
  if (!going()) return;
  now.textContent = `${CAR_NAMES[type]}: pulling away`;
  car.throttle = 1;
  await run(20, (dt) => {
    setSpeed((car.speed + acceleration * (1 - ((car.speed * 3.6) / topSpeed) ** 2) * dt) * 3.6);
    return car.speed * 3.6 < CRUISE;
  });
  if (!going()) return;
  now.textContent = `${CAR_NAMES[type]}: cruising`;
  car.throttle = 0.25;
  await run(5, () => true);
  if (!going()) return;
  now.textContent = `${CAR_NAMES[type]}: braking`;
  car.throttle = -1;
  await run(20, (dt) => {
    setSpeed(Math.max(0, car.speed - brake * 0.6 * dt) * 3.6);
    return car.speed > 0.9;
  });
  if (!going()) return;
  setSpeed(0);
  car.throttle = 0;
  now.textContent = `${CAR_NAMES[type]}: idling, off`;
  await wait(REST);
  if (going()) car = null;
  await wait(0.7);
};

const sliders = []; // { type, key, input, output, unit }
const slider = (type, name, key, [min, max, step], unit) => {
  const label = document.createElement('label');
  label.className = 'slider';
  const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value: 0 });
  input.setAttribute('aria-label', `${type ? CAR_NAMES[type] : 'Tyres and wind'}, ${name.toLowerCase()}`);
  const output = document.createElement('output');
  output.textContent = `0${unit}`;
  label.append(name, input, output);
  sliders.push({ type, key, input, output, unit });
  input.addEventListener('input', () => {
    output.textContent = `${input.value}${unit}`;
    if (!live || car?.type !== type) keepRunning(type);
    else follow();
  });
  return label;
};
let live = false; // the sliders are in charge
const follow = () => {
  for (const { type, key, input } of sliders) {
    if (type !== car.type) continue;
    if (key === 'speed') setSpeed(Number(input.value));
    if (key === 'throttle') car.throttle = Number(input.value) / 100;
    if (key === 'slip') car.slip = Number(input.value);
  }
  if (car.speed < 0) car.throttle *= -1;
};
const keepRunning = (type) => play(async (going) => {
  live = true;
  car = drivenCar(type);
  follow();
  element('now').textContent = type ? `${CAR_NAMES[type]}: the sliders are in charge` : 'Tyres and wind alone';
  while (going()) await wait(0.1);
}).finally(() => {
  if (car === null) live = false;
});
/** During a drive the sliders show what the car does, and beside them what its engine does. */
const showCar = () => {
  const { engine } = carSounds;
  for (const [type, output] of engineViews) {
    output.textContent = engine && car?.type === type ? `${Math.round(engine.rpm / 10) * 10} turns a minute, ${engine.gear < 0 ? 'reverse' : `gear ${engine.gear}`}` : '';
  }
  if (!car || live) return;
  for (const { type, key, input, output, unit } of sliders) {
    if (type !== car.type || key === 'slip') continue;
    input.value = key === 'speed' ? car.speed * 3.6 : car.throttle * 100;
    output.textContent = `${input.value}${unit}`;
  }
};
const engineViews = new Map();
const row = (name, about, ...parts) => {
  const made = document.createElement('div');
  made.className = 'sound';
  const label = document.createElement('div');
  const small = document.createElement('small');
  small.textContent = about;
  label.append(name, small);
  const group = document.createElement('div');
  group.className = 'group';
  group.append(...parts);
  made.append(label, group);
  return { made, small };
};
const stop = () => play(async () => {});
const { cityRect } = plan.network;
const SHORE_Z = 20;
element('strolls').append(
  button('Downtown to the shore, one minute', () => stroll('To the shore', -110, places.water + 8, SHORE_Z)),
  button('East end to the wasteland, 40 seconds', () => stroll('To the wasteland', cityRect.x1 - 70, places.strip.x0 + 30, -200)),
  button('Stop', stop),
);
for (const name of Object.keys(BEDS)) {
  const listen = button('Listen', () => listenTo(name));
  listen.dataset.bed = name;
  listen.setAttribute('aria-label', `Listen: ${PLACE_NOTES[name][0]}`);
  element('beds').append(row(...PLACE_NOTES[name], listen, button('Stop', stop)).made);
}
const startDrive = (type) => {
  live = false;
  play((going) => drive(type, going));
};
const ABOUT = { saloon: 'four cylinders, smooth', coupe: 'six cylinders, bright', offroader: 'eight cylinders, deep and uneven', towtruck: 'the same eight cylinders, slower and heavier', patrol: 'the four cylinders of the saloon, geared a little longer' };
for (const type of Object.keys(HANDLING)) {
  const { made, small } = row(CAR_NAMES[type], ABOUT[type],
    slider(type, 'Throttle', 'throttle', [0, 100, 1], '%'),
    slider(type, 'Speed', 'speed', [-HANDLING[type].reverseSpeed, HANDLING[type].topSpeed, 1], ' km/h'),
    button('Pull away, cruise, brake', () => startDrive(type)),
    button('Stop', stop));
  const view = document.createElement('output');
  small.after(view);
  engineViews.set(type, view);
  element('cars').append(made);
}
element('cars').append(row('Tyres and wind', 'without an engine; give it speed first, then slide',
  slider(null, 'Slide', 'slip', [0, 60, 1], '°'), slider(null, 'Speed', 'speed', [0, 195, 1], ' km/h'), button('Stop', stop)).made);
element('drives').append(button('All three cars, one after another', () => {
  live = false;
  play(async (going) => {
    for (const type of Object.keys(HANDLING)) if (going()) await drive(type, going);
  });
}));
for (const surface of SURFACES) element('surface').append(new Option(title(surface), surface));
element('surface').addEventListener('change', () => car && (car.surface = element('surface').value));
element('inside').addEventListener('change', () => mixer?.setInside(element('inside').checked));

for (const _ of makeSounds(buffers));
for (const _ of makeLoops(buffers));
for (const [kind, [heading, note]] of Object.entries(GROUPS)) {
  const section = document.createElement('section');
  const h2 = document.createElement('h2');
  h2.textContent = heading;
  const p = document.createElement('p');
  p.textContent = note;
  section.append(h2, p);
  for (const id of Object.keys(SOUNDS).filter((s) => groupOf(s) === kind)) {
    const row = document.createElement('div');
    row.className = 'sound';
    const label = document.createElement('div');
    const small = document.createElement('small');
    const [name, about] = nameOf(id);
    small.textContent = about;
    label.append(name, small);
    const buttons = document.createElement('div');
    buttons.className = 'group';
    for (let i = 0; i < SOUNDS[id].variants; i++) {
      const b = button(String(i + 1), () => playOne(id, i));
      b.setAttribute('aria-label', `${name}, ${about}, variant ${i + 1}`);
      b.dataset.sound = id;
      buttons.append(b);
    }
    row.append(label, buttons);
    section.append(row);
  }
  element('sounds').append(section);
}
showStrength();
setVolume();
window.soundPage = { get car() { return car; }, get carSounds() { return carSounds; }, get mixer() { return mixer; }, get beds() { return beds; }, get context() { return context; } };

// Music: made when first asked for, one piece at a time.
{
  const made = new Map();
  let context = null;
  let playing = null;
  const stop = () => {
    playing?.source.stop();
    playing?.button.setAttribute('aria-pressed', 'false');
    playing = null;
  };
  for (const [id, { title, about }] of Object.entries(MUSIC)) {
    const row = document.createElement('div');
    row.className = 'sound';
    const name = document.createElement('div');
    name.append(title, Object.assign(document.createElement('small'), { textContent: about }));
    const group = document.createElement('div');
    group.className = 'group';
    for (let version = 0; version < versionsOf(id); version++) {
      const label = versionsOf(id) > 1 ? `Version ${version + 1}` : 'Play';
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', `${label}: ${title}`);
      button.addEventListener('click', () => {
        const same = playing?.button === button;
        stop();
        if (same) return;
        context ??= new AudioContext();
        const key = `${id}-${version}`;
        if (!made.has(key)) {
          const { data, rate } = makeMusic(id, version);
          const buffer = context.createBuffer(1, data.length, rate);
          buffer.copyToChannel(data, 0);
          made.set(key, buffer);
        }
        const source = new AudioBufferSourceNode(context, { buffer: made.get(key) });
        const level = new GainNode(context, { gain: Number(document.querySelector('#volume').value) ** 2 });
        source.connect(level).connect(context.destination);
        source.start();
        source.onended = () => playing?.source === source && stop();
        playing = { source, button };
        button.setAttribute('aria-pressed', 'true');
      });
      group.append(button);
    }
    row.append(name, group);
    document.querySelector('#music').append(row);
  }
}
