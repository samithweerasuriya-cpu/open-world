import { WEATHER } from '../config.js';
import { rideHeight } from '../vehicles/car-physics.js';
import { groundAt } from '../world/underfoot.js';
import { createAround } from './around.js';
import { createBeds, noPlace } from './beds.js';
import { createBreath } from './breath.js';
import { createCarSounds } from './car-sounds.js';
import { createDoors } from './doors.js';
import { createFootsteps } from './footsteps.js';
import { createTrafficSounds } from './traffic-sounds.js';
import { createHorn } from './horn.js';
import { createSiren } from './siren.js';
import { createBoatSounds } from './boat-sounds.js';
import { createWinch } from './winch.js';
import { createImpacts } from './impacts.js';
import { createSignals } from './signals.js';
import { startMakingSounds } from './make-sounds.js';
import { createMixer } from './mixer.js';
import { createMusic, createMusicMaker, musicFor } from './music.js';
import { createPlaces } from './places.js';
import { SOUNDS } from './sounds.js';
import { createTowerBell } from './tower-bell.js';
import { AUDIO, MUSIC, WINCH } from './spec.js';

/**
 * Begin to make every sound beside the loading, as early as possible; `finish` of what it returns waits for them.
 * @returns {{ buffers: Record<string, AudioBuffer[]>, finish: Function } | null} null without Web Audio
 */
export function prepareSounds() {
  if (!globalThis.AudioContext) return null;
  const buffers = {};
  return { buffers, ...startMakingSounds(buffers) };
}

/**
 * Sound in the game. Starts on the first click on Play, since browsers allow none before, and is silent
 * while the game is paused, the map is open or the tab is hidden. Without Web Audio, or when the browser
 * blocks it, every call here does nothing and the game runs on.
 * @param {typeof AudioContext} [Context] tests pass their own
 * @param {Record<string, AudioBuffer[]>} [buffers] of `prepareSounds`, may still be empty
 */
export function createAudioSystem(ctx, Context = globalThis.AudioContext, buffers = {}) {
  let context = null;
  let mixer = null;
  let carSounds = null;
  let boatSounds = null;
  let horn = null;
  let siren = null;
  let winch = null;
  let passing = null;
  let beds = null;
  let places = null;
  let singles = null;
  let music = null;
  let started = false; // the player has left the start menu
  const moment = { id: null, held: false, rain: 0 };
  const around = noPlace();
  let thunder = 0; // how strong the next one is, and in how many seconds
  let thunderIn = 0;
  let failed = false;
  let since = 0;

  const setVolumes = () => {
    const { volume, effects, ambience, music: tune, muted } = ctx.settings.values;
    mixer?.setVolumes({ master: volume, effects, ambience, music: tune, muted });
  };
  const settle = () => {
    mixer?.setOpen(!ctx.loop.paused && !document.hidden);
  };
  const shown = () => {
    settle();
    listen(0); // a hidden tab has slow timers
  };
  /** By a timer, as it also plays in the menu, where `update` does not run. */
  const listen = (dt) => {
    if (!music || context.state !== 'running') return;
    const { music: tune, volume, muted } = ctx.settings.values;
    if (!tune || !volume || muted) moment.held = true; // nobody would hear it, so nothing is made or used up
    else musicFor(moment, ctx, { started, hidden: document.hidden }, dt);
    music.update(dt, moment);
  };
  const ticking = setInterval(listen, MUSIC.every * 1000, MUSIC.every);
  const start = () => {
    if (!context && !failed) {
      try {
        context = new Context({ latencyHint: 'interactive' });
        mixer = createMixer(context, SOUNDS, buffers);
        carSounds = createCarSounds(mixer);
        boatSounds = createBoatSounds(mixer);
        horn = createHorn(mixer);
        siren = createSiren(ctx, mixer);
        winch = createWinch(mixer);
        passing = createTrafficSounds(ctx, mixer);
        places = createPlaces(ctx.plan);
        beds = createBeds(mixer);
        singles = createAround(ctx.plan, places, play);
        music = createMusic({ play: mixer.playMusic }, createMusicMaker(context, MUSIC.by[ctx.phone ? 'phone' : 'other']));
        setVolumes();
      } catch (error) {
        failed = true;
        mixer = null;
        console.info(`No sound: ${error.message}`);
      }
    }
    if (mixer && context.state !== 'running') context.resume().catch(() => {}); // blocked: the next click tries again
  };
  /** @returns {boolean} whether the sound plays */
  const play = (id, strength, at = null) =>
    mixer !== null && mixer.open && context.state === 'running' && mixer.play(id, strength, at);
  /** A click or a signal: also in the menu, where the game is silent, and with the first click of all. */
  const signal = (id) => {
    start();
    if (!mixer || document.hidden) return;
    if (context.state === 'running') mixer.play(id, 1);
    else context.resume().then(() => mixer?.play(id, 1)).catch(() => {});
  };
  const signals = createSignals(ctx, signal);
  const breath = createBreath(ctx, play);
  const footsteps = createFootsteps(ctx, play);
  const impacts = createImpacts(ctx, play);
  const doors = createDoors(ctx, play);
  const bell = createTowerBell(ctx.plan?.clockTower, play);
  const driven = { type: '', speed: 0, throttle: 0, grounded: 0, pace: 0, slip: 0, locked: false, surface: 'asphalt', engine: null };
  /** The car the player sits in, or null. */
  const drivenCar = () => {
    const { state, seated } = ctx.player;
    if (!seated) return null;
    const { type, speed, car } = ctx.entities.get(state.vehicleId, 'vehicle');
    driven.type = type;
    driven.engine = ctx.driving?.isStandard(state.vehicleId) ? ctx.vehicles.engine : null;
    driven.speed = speed;
    driven.throttle = car?.throttle ?? 0;
    driven.grounded = car?.grounded ?? 0;
    driven.pace = car?.pace ?? 0;
    driven.slip = car?.slip ?? 0;
    driven.locked = car?.locked ?? false;
    if (since === 0) { // the ground does not change every frame
      const { x, y, z } = ctx.entities.get(state.vehicleId, 'transform').render.position;
      const surface = groundAt(ctx.plan, x, z, y - rideHeight(type));
      driven.surface = car?.loose && surface === 'pavement' ? 'soil' : surface;
    }
    return driven;
  };
  /** Hits come during the physics steps; their time counts as sound too. */
  const timed = (handler) => (payload) => {
    if (!mixer) return;
    const began = performance.now();
    handler(payload);
    ctx.profiler?.mark('audio', began);
  };

  const stopListening = [
    ctx.events.on('vehicle_collided', timed(impacts.collided)),
    ctx.events.on('prop_hit', timed(impacts.propHit)),
    ctx.events.on('prop_landed', timed(impacts.propLanded)),
    ctx.events.on('car_scraped', timed(({ speed, position }) => mixer.play('hit-iron', Math.min(0.5, 0.12 + speed * 0.12), position))),
    ctx.events.on('boat_bumped', timed(({ strength, position }) => mixer.play('hit-wood', Math.min(1, 0.2 + strength * 0.07), position))),
    ctx.events.on('boat_slapped', timed(({ strength, position }) => mixer.play('hit-trunk', Math.min(0.45, strength * 0.09), position))),
    ctx.events.on('car_hooked', timed(({ position }) => mixer.play('hit-iron', WINCH.hook.car_hooked, position))),
    ctx.events.on('car_unhooked', timed(({ position }) => mixer.play('hit-iron', WINCH.hook.car_unhooked, position))),
    ctx.events.on('person_called', timed(({ sound, strength, position }) => mixer.play(sound, strength, position))),
    ctx.events.on('game_paused', settle),
    ctx.events.on('game_resumed', () => {
      started = true;
      start();
      settle();
    }),
  ];
  document.addEventListener('visibilitychange', shown);
  /** The first click or key anywhere in the start menu lets it have music. */
  const greet = () => {
    if (!started && ctx.loop.paused) start();
  };
  for (const kind of ['click', 'keydown']) document.addEventListener(kind, greet, { once: true });

  return {
    /** Call from a click: some browsers start sound only inside one. */
    start,
    /** Call when the start menu comes back. */
    toStart() {
      started = false;
    },
    /** Call after the player changed a volume or muted the sound. */
    setVolumes,
    get car() {
      return carSounds;
    },
    /** What the ambience is made of here. */
    get around() {
      return around;
    },
    /** The piece that is heard now, or null. */
    get music() {
      return music?.playing ?? null;
    },
    get horn() {
      return horn;
    },
    get mixer() {
      return mixer;
    },
    /** 'none' before the first click and without Web Audio, else as the browser calls it. */
    get state() {
      return mixer ? context.state : 'none';
    },
    play,
    /** Lightning struck. @param {number} near 0 to 1: near ones are loud and soon heard */
    lightning(near) {
      const { delay: [soon, late], strength: [loud, soft] } = WEATHER.lightning.thunder;
      thunder = soft + (loud - soft) * near;
      thunderIn = late + (soon - late) * near;
    },
    /** Once per frame of play, after the camera has moved. */
    update(dt) {
      if (!mixer) return;
      footsteps.update(dt);
      impacts.update(dt);
      doors.update();
      breath.update(dt);
      signals.update();
      const { state, boarding } = ctx.player;
      mixer.setInside(Boolean(ctx.garage?.inside) || (ctx.cameraRig.view === 'first' && state.vehicleId !== null && !boarding)); // the door is open until then
      since += dt;
      const passed = since;
      const move = since >= AUDIO.update;
      if (move) since = 0;
      const car = drivenCar();
      if (context.state === 'running') {
        carSounds.update(dt, car);
        horn.update(car && ctx.input.isHeld('horn') && car.type !== 'patrol' ? car.type : null);
        siren.update(dt);
        boatSounds.update(dt, ctx.boats?.heard ?? null);
        winch.update(ctx.towing?.state.winding ?? 0);
        if (ctx.traffic) passing.update(dt);
      }
      if (!move) return;
      const e = ctx.camera.matrixWorld.elements;
      mixer.listen(e[12], e[13], e[14], e[0], e[1], e[2]);
      mixer.update();
      if (context.state !== 'running') return;
      places.at(e[12], e[14], around);
      around.rain = ctx.weather?.now.rain ?? 0;
      beds.update(passed, around);
      if (thunderIn > 0 && (thunderIn -= passed) <= 0) play('thunder', thunder);
      if (ctx.clock) bell.update(passed, ctx.clock.minutes);
      singles.update(passed, e[12], e[13], e[14], around);
    },
    dispose() {
      signals.dispose();
      clearInterval(ticking);
      music?.stop();
      for (const kind of ['click', 'keydown']) document.removeEventListener(kind, greet);
      for (const stop of stopListening) stop();
      document.removeEventListener('visibilitychange', shown);
      context?.close().catch(() => {});
      mixer = null;
    },
  };
}
