import * as THREE from 'three';
import { createAudioSystem, prepareSounds } from './audio/audio.js';
import { createCameraRig } from './camera/camera-rig.js';
import { createMarkers } from './activities/markers.js';
import { createRace } from './activities/race.js';
import { planCourse } from './activities/race-course.js';
import { AUTO_QUALITY, CAMERA, QUALITY } from './config.js';
import { createAutoQuality } from './core/auto-quality.js';
import { createEntityStore } from './core/entities.js';
import { createEventBus } from './core/events.js';
import { createFrameLimit } from './core/frame-limit.js';
import { createLoop } from './core/loop.js';
import { createPhysics } from './core/physics.js';
import { pixelRatioFor } from './core/pixel-ratio.js';
import { levelOf, withParam } from './core/reload.js';
import { createBenchmark, readProgress } from './debug/benchmark.js';
import { createCrowdLoad } from './debug/crowd-load.js';
import { createProfiler } from './debug/profiler.js';
import { createInput } from './input/input.js';
import { createPlayerSystem } from './player/player.js';
import { createSafetySystem } from './player/safety.js';
import { createVitalsSystem } from './player/vitals.js';
import { createLastPass } from './render/last-pass.js';
import { createSave } from './save/save.js';
import { createSettings, FRAME_LIMITS, QUALITY_CHOICES } from './save/settings.js';
import { createBuildProgress } from './core/build-progress.js';
import { createCityMap } from './ui/city-map.js';
import { createHud } from './ui/hud.js';
import { drawCity } from './ui/map-art.js';
import { createMinimap } from './ui/minimap.js';
import { createNavigation } from './ui/navigation.js';
import { createPauseMenu } from './ui/pause-menu.js';
import { createRaceHud } from './ui/race-hud.js';
import { createSaveMenu } from './ui/save-menu.js';
import { createSpeedometer } from './ui/speedometer.js';
import { createStreetSign } from './ui/street-sign.js';
import { createVitalsBars } from './ui/vitals-bars.js';
import { HANDLING } from './vehicles/handling.js';
import { createVehicleSystem } from './vehicles/vehicles.js';
import { createCityPlan } from './world/city-plan.js';
import { planLocations } from './world/locations.js';
import { installToneCurve } from './world/tone-curve.js';
import { createWorldSystem } from './world/world.js';

const params = new URLSearchParams(location.search);
/** F2 leaves out levels that need a reload. */
const QUICK_CHOICES = QUALITY_CHOICES.filter((name) => !QUALITY[name]?.lastPass);
const overlay = document.getElementById('overlay');
const status = document.getElementById('overlay-status');

function showPanel(title, text) {
  const pre = document.createElement('pre');
  pre.textContent = text;
  const heading = document.createElement('h1');
  heading.textContent = title;
  const panel = overlay.querySelector('.panel');
  panel.replaceChildren(heading, pre);
  overlay.hidden = false;
}

async function boot() {
  if (params.has('test')) {
    const { runTests } = await import('../tests/run.js');
    const results = await runTests();
    window.testResults = results;
    const failed = results.filter((r) => !r.ok);
    showPanel(failed.length ? `${failed.length} failed` : `All ${results.length} tests passed`,
      results.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : `\n${r.error}`}`).join('\n'));
    return;
  }

  const progress = createBuildProgress((done) => window.gameLoader?.building(done));
  const sounds = prepareSounds(); // first, so that nothing waits for them in the end
  const ctx = await createGame(await createPhysics(), progress, sounds);
  window.gameLoader?.finished();
  if (params.has('debug')) window.openWorld = ctx;
  if (params.has('bench')) {
    ctx.resume();
    return;
  }
  ctx.menu.show(false);
  ctx.captureMouse = async () => {
    ctx.audio.start();
    try {
      await ctx.canvas.requestPointerLock();
    } catch (error) {
      // Refused, for example just after Esc. Play on without it; a click tries again.
      ctx.input.freeLook = true;
      ctx.resume();
      ctx.hud.toast('Mouse not captured. Click to try again, Esc to pause.');
      console.info(`Pointer lock refused: ${error.message}`);
    }
  };
  ctx.canvas.addEventListener('click', () => {
    if (document.pointerLockElement !== ctx.canvas) ctx.captureMouse();
  });
  document.addEventListener('pointerlockchange', () => {
    ctx.input.freeLook = false;
    if (document.pointerLockElement === ctx.canvas) ctx.resume();
    else if (!ctx.cityMap.open) ctx.pause();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape') return;
    if (ctx.cityMap.open) ctx.closeMap();
    else if (ctx.input.freeLook) ctx.pause();
  });
  ctx.input.onPress('toggle_map', () => {
    if (ctx.cityMap.open) ctx.closeMap();
    else ctx.openMap();
  });
  window.addEventListener('blur', () => {
    if (!ctx.loop.paused) ctx.pause();
  });
}

/** Builds the game in pieces, so the loading bar can move in between. */
async function createGame(physics, progress, sounds) {
  const canvas = document.getElementById('view');
  const save = createSave();
  const settings = createSettings(save);
  const requested = params.get('quality');
  const level = params.has('bench') ? readProgress().results.length : 0;
  // A level in the address wins for this visit and is not saved.
  const asked = requested?.split(',')[level];
  const mode = asked === 'auto' || Object.hasOwn(QUALITY, asked) ? asked : params.has('bench') ? AUTO_QUALITY.start : settings.values.quality;
  // So does a frame limit. A benchmark must not depend on what the player once picked.
  let askedLimit = FRAME_LIMITS.find((limit) => String(limit) === params.get('limit'));
  const fixedSize = params.get('size')?.split('x').map(Number);
  await progress.reach(0.02);
  const ctx = {
    canvas, save, settings, physics, showPanel,
    /** What the player chose, and the level drawn now. They differ only on auto. */
    qualityMode: mode,
    qualityName: levelOf(mode),
    handling: HANDLING,
    events: createEventBus(),
    entities: createEntityStore(),
    input: createInput(canvas),
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far),
    plan: createCityPlan(Number.parseInt(params.get('seed') ?? '1', 10) || 1),
    /** What streaming and shadows follow: the player, or the car being driven. */
    focus: { position: new THREE.Vector3(), velocity: new THREE.Vector3(), renderPosition: new THREE.Vector3() },
  };
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: !QUALITY[ctx.qualityName].lastPass, powerPreference: 'high-performance',
  });
  renderer.shadowMap.type = THREE.PCFShadowMap;
  installToneCurve(renderer);
  ctx.renderer = renderer;
  ctx.profiler = createProfiler(renderer);

  await progress.reach(0.05);
  ctx.world = createWorldSystem(ctx);
  await progress.reach(0.2);
  ctx.vehicles = createVehicleSystem(ctx);
  ctx.player = createPlayerSystem(ctx);
  ctx.cameraRig = createCameraRig(ctx);
  ctx.hud = createHud(ctx);
  ctx.course = planCourse(ctx.plan);
  ctx.locations = planLocations(ctx.plan, ctx.course);
  ctx.navigation = createNavigation(ctx);
  ctx.race = createRace(ctx, ctx.course);
  const markers = createMarkers(ctx);
  await progress.reach(0.25);
  const city = drawCity(ctx.plan);
  await progress.reach(0.3);
  const minimap = createMinimap(ctx, city);
  ctx.cityMap = createCityMap(ctx, city);
  ctx.menu = createPauseMenu(ctx);
  createSaveMenu(ctx);
  ctx.vitals = createVitalsSystem(ctx);
  if (params.has('bench')) ctx.vitals.health.least = 1;
  const panels = [createSpeedometer(ctx), createRaceHud(ctx), createStreetSign(ctx), createVitalsBars(ctx)];
  ctx.safety = createSafetySystem(ctx);
  ctx.audio = createAudioSystem(ctx, undefined, sounds?.buffers);
  const benchmark = params.has('bench') ? createBenchmark(ctx, {
    qualities: requested?.split(',') ?? [ctx.qualityName],
    seconds: Number(params.get('seconds') ?? 20),
    load: params.has('load') ? createCrowdLoad(ctx) : null,
    fast: params.get('route') === 'fast',
    turns: Number(params.get('turns') ?? 0),
  }) : null;
  ctx.benchmark = benchmark;

  const updateFocus = () => {
    const { vehicleId, velocity } = ctx.player.state;
    const { focus } = ctx;
    if (vehicleId === null) {
      focus.position.copy(ctx.player.transform.current.position);
      focus.velocity.copy(velocity);
    } else {
      focus.position.copy(ctx.entities.get(vehicleId, 'transform').current.position);
      focus.velocity.copy(ctx.vehicles.bodyOf(vehicleId).linvel());
    }
  };

  const resize = () => {
    const quality = QUALITY[ctx.qualityName];
    const [width, height] = fixedSize ?? [window.innerWidth, window.innerHeight];
    renderer.setPixelRatio(fixedSize ? 1 : pixelRatioFor(quality, width, height, window.devicePixelRatio));
    renderer.setSize(width, height, false);
    ctx.camera.aspect = width / height;
    ctx.camera.updateProjectionMatrix();
    ctx.lastPass?.resize();
  };
  /** Everything on screen is drawn through this, tests and pictures too. */
  ctx.draw = () => {
    if (ctx.lastPass) ctx.lastPass.render();
    else renderer.render(ctx.scene, ctx.camera);
  };
  const auto = createAutoQuality({
    level: () => ctx.qualityName,
    lower(name) {
      ctx.setQuality(name);
      ctx.hud.toast(`Running slowly, so graphics are now ${name}. Change it in the menu.`);
    },
    target: () => ctx.frameLimit.target,
    advise: {
      wanted: () => Boolean(QUALITY[ctx.qualityName].lastPass) && ctx.frameLimit.limit !== 30
        && !settings.values.limitSuggested && !params.has('bench'),
      give() {
        settings.set('limitSuggested', true);
        ctx.hud.toast('Ultra does not hold 60 fps here. A frame limit of 30 in the menu runs more evenly.', AUTO_QUALITY.notice);
      },
    },
  });
  ctx.frameLimit = createFrameLimit();
  const updateLimit = () => {
    const chosen = params.has('bench') ? null : settings.values.frameLimit;
    const ofLevel = QUALITY[ctx.qualityName].frameLimit;
    const limit = askedLimit ?? chosen ?? ofLevel ?? 'screen';
    ctx.limitFrom = askedLimit ? 'address' : chosen ? 'player' : ofLevel ? 'level' : null;
    if (limit !== ctx.frameLimit.limit) auto.reset();
    ctx.frameLimit.limit = limit;
  };
  ctx.setQuality = (name) => {
    ctx.qualityName = name;
    if (QUALITY[name].lastPass) ctx.lastPass ??= createLastPass(renderer, ctx.scene, ctx.camera);
    else {
      ctx.lastPass?.dispose();
      ctx.lastPass = null;
    }
    renderer.shadowMap.enabled = QUALITY[name].shadow !== null;
    ctx.world.setQuality(QUALITY[name]);
    ctx.vehicles.visuals.setReach(QUALITY[name].cars, QUALITY[name].viewDistance, QUALITY[name].shadow?.cars);
    ctx.vehicles.visuals.setDetail(QUALITY[name].shaderDetail, QUALITY[name].lastPass);
    ctx.scene.traverse((o) => {
      if (o.material) o.material.needsUpdate = true;
    });
    resize();
    updateLimit();
  };
  window.addEventListener('resize', resize);
  ctx.setQuality(ctx.qualityName);

  auto.enabled = mode === 'auto';
  ctx.autoQuality = auto;
  /**
   * Keeps what the player picked. The address would win over the save on the next load, so it loses its
   * value for this; if the browser stores nothing, the address keeps the choice instead.
   */
  const remember = (key, param, value) => {
    if (params.has('bench')) return;
    const stored = settings.set(key, value);
    const search = withParam(location.search, param, stored ? null : String(value));
    history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
  };
  /**
   * The player's choice. Only 'auto' lets the game change the level by itself.
   * To or from ultra it takes `reloadWith`.
   */
  ctx.chooseQuality = (name) => {
    ctx.menu.closeQuestion();
    ctx.qualityMode = name;
    remember('quality', 'quality', name);
    auto.enabled = name === 'auto';
    auto.reset();
    ctx.setQuality(levelOf(name));
    ctx.menu.refresh();
  };
  ctx.reloadWith = (name) => {
    remember('quality', 'quality', name);
    location.reload();
  };
  ctx.chooseLimit = (limit) => {
    askedLimit = null;
    remember('frameLimit', 'limit', limit);
    updateLimit();
    ctx.menu.refresh();
  };
  ctx.input.onPress('cycle_quality', () => {
    if (!QUICK_CHOICES.includes(ctx.qualityMode)) {
      ctx.hud.toast('Leaving ultra needs a reload. Change graphics in the menu (Esc).');
      return;
    }
    const next = QUICK_CHOICES[(QUICK_CHOICES.indexOf(ctx.qualityMode) + 1) % QUICK_CHOICES.length];
    ctx.chooseQuality(next);
    ctx.hud.toast(`Graphics: ${next}`);
  });
  ctx.input.onPress('toggle_stats', () => ctx.hud.toggleStats());
  ctx.input.onPress('toggle_camera', () => {
    if (!ctx.loop.paused) ctx.cameraRig.toggle();
  });

  ctx.fixedStep = (dt) => {
    benchmark?.fixedUpdate(dt);
    ctx.vitals.fixedUpdate(dt);
    updateFocus();
    ctx.race.fixedUpdate(dt);
    ctx.navigation.fixedUpdate(dt);
    ctx.world.fixedUpdate();
    ctx.player.fixedUpdate(dt);
    ctx.vehicles.fixedUpdate(dt);
    ctx.world.propBodies.fixedUpdate();
    physics.step();
    ctx.vehicles.afterStep();
    ctx.world.propBodies.afterStep();
    ctx.vitals.afterStep(dt);
    ctx.safety.fixedUpdate(dt);
    ctx.input.endFixedStep();
  };
  ctx.renderFrame = (dt, alpha, rawDt) => {
    if (ctx.cityMap.open) return; // it covers the whole window
    ctx.player.update(dt, alpha);
    ctx.vehicles.update(dt, alpha);
    ctx.cameraRig.update(dt);
    ctx.vehicles.draw();
    const { vehicleId } = ctx.player.state;
    const shown = vehicleId === null ? ctx.player.transform : ctx.entities.get(vehicleId, 'transform');
    ctx.focus.renderPosition.copy(shown.render.position);
    ctx.world.propBodies.update(alpha);
    ctx.world.update(ctx.loop.paused ? 0 : dt);
    markers.update(dt);
    if (!ctx.loop.paused) {
      const mixing = performance.now();
      ctx.audio.update(dt);
      ctx.profiler.mark('audio', mixing);
    }
    ctx.profiler.beginGpu();
    const drawing = performance.now();
    ctx.draw();
    ctx.profiler.mark('draw', drawing);
    ctx.profiler.endGpu();
    ctx.hud.update(rawDt);
    minimap.update(dt);
    if (!ctx.loop.paused) {
      for (const panel of panels) panel.update(dt);
      auto.update(rawDt, ctx.profiler.takeGpu(), ctx.profiler.buildMs);
    }
    benchmark?.update(rawDt);
  };
  ctx.loop = createLoop({ fixed: ctx.fixedStep, render: ctx.renderFrame, due: ctx.frameLimit.due, profiler: ctx.profiler });
  ctx.resume = () => {
    overlay.hidden = true;
    ctx.cityMap.hide();
    ctx.loop.paused = false;
    ctx.input.enabled = true;
    ctx.events.emit('game_resumed');
  };
  const stop = () => {
    ctx.loop.paused = true;
    ctx.input.enabled = false;
    ctx.input.clear();
    ctx.events.emit('game_paused');
  };
  ctx.pause = () => {
    stop();
    ctx.cityMap.hide();
    ctx.menu.show(true);
    overlay.hidden = false;
  };
  ctx.openMap = () => {
    stop();
    overlay.hidden = true;
    ctx.cityMap.show();
    document.exitPointerLock();
  };
  /** Back to the game. The browser may refuse the mouse after Esc; captureMouse copes. */
  ctx.closeMap = () => {
    ctx.cityMap.hide();
    ctx.captureMouse();
  };

  updateFocus();
  for (const done of ctx.world.preloadSteps(ctx.focus.position.x, ctx.focus.position.z)) await progress.reach(0.3 + done * 0.6);
  physics.world.step(); // builds the query structures before the first ray cast
  await progress.reach(0.9);
  await warmUp(ctx, progress, sounds);
  ctx.loop.start();
  return ctx;
}

/**
 * Everything the first frames would otherwise wait for: all shaders of this level, then the first
 * view's textures, meshes and shadows. The second frame is not like the first: more things show in it.
 */
async function warmUp(ctx, progress, sounds) {
  const { renderer } = ctx;
  await (ctx.lastPass ? ctx.lastPass.compile() : renderer.compileAsync(ctx.scene, ctx.camera));
  for (const done of [0.94, 0.98]) {
    await progress.reach(done);
    ctx.renderFrame(0, 1, 0);
  }
  // Reading a pixel waits until the graphics chip has finished all of it.
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  await sounds?.finish(progress); // last, so the worker has had all this time
}

boot().catch((error) => {
  console.error(error);
  window.gameLoader?.finished();
  status.textContent = `Could not start: ${error.message}`;
});
