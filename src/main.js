import * as THREE from 'three';
import { createAudioSystem, prepareSounds } from './audio/audio.js';
import { createCargo } from './island/cargo.js';
import { CARGO, ISLAND_FINDS, ISLAND_PLACES, planFerry, TRACTOR } from './island/places.js';
import { planBayRun } from './boats/bay-run.js';
import { planBerths } from './boats/berths.js';
import { createBeacon, seaFind } from './boats/beacon.js';
import { createBoats } from './boats/boats.js';
import { createCameraRig } from './camera/camera-rig.js';
import { createMarkers } from './activities/markers.js';
import { readChallenge, readRunChallenge } from './activities/challenge.js';
import { createLeftCar } from './activities/left-car.js';
import { createGhostSystem } from './activities/ghost.js';
import { createRace } from './activities/race.js';
import { planCourse, planCourses, planRing } from './activities/race-course.js';
import { AUTO_QUALITY, CAMERA, QUALITY } from './config.js';
import { createAutoQuality, createCrowdGuard, createSlowNotice } from './core/auto-quality.js';
import { createClock } from './core/clock.js';
import { createEntityStore } from './core/entities.js';
import { createPhotoMode } from './camera/photo-mode.js';
import { createWeather } from './core/weather.js';
import { createVisit } from './core/visit.js';
import { createEventBus } from './core/events.js';
import { createFrameLimit } from './core/frame-limit.js';
import { createLoop } from './core/loop.js';
import { createPhysics } from './core/physics.js';
import { pixelRatioFor } from './core/pixel-ratio.js';
import { levelOf, PHONE_CHOICES, withParam } from './core/reload.js';
import { singleOfLevel, singlesFor, smoothsEdges, withSingles } from './core/single-settings.js';
import { createBenchmark, readProgress } from './debug/benchmark.js';
import { createChaseLoad } from './debug/chase-load.js';
import { createCrowdLoad } from './debug/crowd-load.js';
import { createCrowdView } from './debug/crowd-view.js';
import { createProfiler } from './debug/profiler.js';
import { createGamepad } from './input/gamepad.js';
import { createTouch, fillScreen } from './input/touch.js';
import { createInput } from './input/input.js';
import { createEarning } from './owning/earning.js';
import { createDeeds } from './owning/deeds.js';
import { createGoals } from './owning/goals.js';
import { createGarage } from './owning/garage.js';
import { createLedger } from './owning/ledger.js';
import { createOwnedCars } from './owning/owned-cars.js';
import { createPlayerSystem } from './player/player.js';
import { createSafetySystem } from './player/safety.js';
import { createVitalsSystem } from './player/vitals.js';
import { createAdvice } from './police/advice.js';
import { createChase } from './police/chase.js';
import { createArrest } from './police/arrest.js';
import { createDuty } from './police/duty.js';
import { createFoot } from './police/foot.js';
import { createOfficer } from './police/officer.js';
import { createRespray } from './police/respray.js';
import { createPatrols } from './police/patrols.js';
import { createPolice } from './police/police.js';
import { createWitnesses } from './police/witnesses.js';
import { createLastPass } from './render/last-pass.js';
import { createSave } from './save/save.js';
import { createSettings, FRAME_LIMITS, QUALITY_CHOICES } from './save/settings.js';
import { createBuildProgress } from './core/build-progress.js';
import { createCityMap } from './ui/city-map.js';
import { createFirstGoal } from './ui/first-goal.js';
import { createHud } from './ui/hud.js';
import { drawCity } from './ui/map-art.js';
import { pressEscape } from './ui/escape.js';
import { createMenu } from './ui/menu.js';
import { createComfort } from './ui/comfort.js';
import { createMenuCamera } from './ui/menu-camera.js';
import { createClockFace } from './ui/clock-face.js';
import { createMoneyView } from './ui/money-view.js';
import { createMinimap } from './ui/minimap.js';
import { createNavigation } from './ui/navigation.js';
import { createRaceHud } from './ui/race-hud.js';
import { createSaveMenu } from './ui/save-menu.js';
import { createSpeedometer } from './ui/speedometer.js';
import { createStreetSign } from './ui/street-sign.js';
import { createVitalsBars } from './ui/vitals-bars.js';
import { createWantedView } from './ui/wanted-view.js';
import { HANDLING } from './vehicles/handling.js';
import { createTowing } from './vehicles/towing.js';
import { createCarLights } from './vehicles/car-lights.js';
import { createTyreEffects } from './vehicles/tyre-effects.js';
import { createSignalClock } from './roads/junction-rules.js';
import { createTraffic } from './traffic/traffic.js';
import { createTrafficLooks } from './traffic/looks.js';
import { createWalkers } from './walkers/walkers.js';
import { createWalkerLooks } from './walkers/look.js';
import { createReactions } from './walkers/reactions.js';
import { createSight } from './world/sight.js';
import { shared } from './world/shader-kit.js';
import { createWipers } from './vehicles/wipers.js';
import { createDrivingMode } from './vehicles/driving-mode.js';
import { createExtras } from './vehicles/extras.js';
import { createVehicleSystem } from './vehicles/vehicles.js';
import { createCityPlan } from './world/city-plan.js';
import { createShoreGulls } from './world/shore-gulls.js';
import { createWaterJets } from './world/water-jets.js';
import { createDamage } from './vehicles/damage.js';
import { BODIES } from './vehicles/car-models.js';
import { createSideRuns, planRuns } from './activities/side-runs.js';
import { moreLocations, planMoreRuns, planTraps } from './activities/more-runs.js';
import { createPassengers } from './activities/passenger.js';
import { createSpeedTraps } from './activities/speed-traps.js';
import { PLACE_NAMES } from './names.js';
import { boatId, createFinds, planFinds } from './activities/finds.js';
import { courseStarts, placesForRuns, planLocations, runStarts } from './world/locations.js';
import { installSoftShadows } from './world/soft-shadows.js';
import { installToneCurve } from './world/tone-curve.js';
import { createGroundMarks } from './world/ground-marks.js';
import { createBeacons } from './world/beacons.js';
import { attachEast, attachIsland, planEast, planRegion } from './world/regions.js';
import { createWorldSystem } from './world/world.js';
import { createPeople } from './player/character/people.js';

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
    const results = await runTests(params.get('only'));
    window.testResults = results;
    const failed = results.filter((r) => !r.ok);
    showPanel(failed.length ? `${failed.length} failed` : `All ${results.length} tests passed`,
      results.map((r) => `${r.skipped ? 'skip' : r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : `\n${r.error}`}`).join('\n'));
    return;
  }

  const progress = createBuildProgress((done) => window.gameLoader?.building(done));
  const sounds = prepareSounds(); // first, so that nothing waits for them in the end
  const ctx = await createGame(progress, sounds);
  window.gameLoader?.finished();
  if (params.has('debug')) window.openWorld = ctx;
  if (params.has('bench')) {
    ctx.resume();
    return;
  }
  ctx.toStart();
  /** Start or go on playing, with whatever the player uses. */
  ctx.play = () => {
    if (ctx.input.source === 'keys') return ctx.captureMouse();
    if (ctx.input.source === 'touch') fillScreen();
    ctx.audio.start();
    return ctx.resume();
  };
  ctx.stopPlay = () => {
    if (document.pointerLockElement) document.exitPointerLock(); // leads to ctx.pause
    else ctx.pause();
  };
  ctx.gamepad = createGamepad(ctx);
  if (ctx.phone) ctx.input.use('touch');
  ctx.touch = createTouch(ctx);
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
    if (!ctx.photo.open && ctx.input.source !== 'touch' && document.pointerLockElement !== ctx.canvas) ctx.captureMouse();
  });
  document.addEventListener('pointerlockchange', () => {
    ctx.input.freeLook = false;
    if (ctx.photo.open) return; // it uses the mouse without capturing it
    if (document.pointerLockElement === ctx.canvas) ctx.resume();
    else if (!ctx.cityMap.open) ctx.pause();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && !event.repeat) pressEscape(ctx, { menuOpen: !overlay.hidden, mouseHeld: document.pointerLockElement !== null });
  });
  ctx.input.onPress('photo', () => {
    if (ctx.photo.open) ctx.photo.save();
    else if (!ctx.cityMap.open && (overlay.hidden || ctx.menu.screen === 'pause')) ctx.openPhoto();
  });
  document.getElementById('photo-save').addEventListener('click', () => ctx.photo.save());
  document.getElementById('photo-back').addEventListener('click', () => ctx.closePhoto());
  ctx.input.onPress('toggle_map', () => {
    if (ctx.photo.open) return;
    if (ctx.cityMap.open) ctx.closeMap();
    else ctx.openMap();
  });
  window.addEventListener('blur', () => {
    if (!ctx.loop.paused) ctx.pause();
  });
}

/** Builds the game in pieces, so the loading bar can move in between. */
async function createGame(progress, sounds) {
  const canvas = document.getElementById('view');
  const save = createSave();
  const settings = createSettings(save);
  const requested = params.get('quality');
  const level = params.has('bench') ? readProgress().results.length : 0;
  // A level in the address wins for this visit and is not saved.
  const asked = requested?.split(',')[level];
  const fromAddress = asked === 'auto' || Object.hasOwn(QUALITY, asked);
  const phone = Boolean(window.gameLoader?.phone);
  const mode = fromAddress ? asked : params.has('bench') ? AUTO_QUALITY.start : settings.values.quality;
  // So does a frame limit. A benchmark must not depend on what the player once picked.
  let askedLimit = FRAME_LIMITS.find((limit) => String(limit) === params.get('limit'));
  const fixedSize = params.get('size')?.split('x').map(Number);
  await progress.reach(0.02);
  // Let the browser compile the physics module while we plan the city and set up WebGL.
  const physicsReady = createPhysics();
  const ctx = {
    canvas, save, settings, showPanel, phone,
    /** What the player chose, and the level drawn now. They differ only on auto. */
    qualityMode: phone && !PHONE_CHOICES.includes(mode) ? 'auto' : mode,
    qualityName: levelOf(mode, phone),
    /** Single settings on top of the level, and the two together. */
    singles: fromAddress || params.has('bench') ? {} : singlesFor(settings.values.graphics, phone),
    /** A phone that got slow has sent the traffic and the people away, for this visit. */
    crowdSent: false,
    /** `?edges=off`: for one visit, also on phones, and never saved. */
    edgesOff: params.get('edges') === 'off',
    quality: null,
    handling: HANDLING,
    events: createEventBus(),
    entities: createEntityStore(),
    input: createInput(canvas),
    scene: new THREE.Scene(),
    /** Money and cars of the player, the same in every city. */
    ledger: createLedger(save),
    camera: new THREE.PerspectiveCamera(settings.values.fov, 1, CAMERA.near, CAMERA.far),
    plan: createCityPlan(Number.parseInt(params.get('seed') ?? '1', 10) || 1),
    /** What streaming and shadows follow: the player, or the car being driven. */
    focus: { position: new THREE.Vector3(), velocity: new THREE.Vector3(), renderPosition: new THREE.Vector3() },
  };
  const easternPlan = planEast(ctx.plan), islandPlan = planRegion('island', ctx.plan);
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: !ctx.edgesOff && smoothsEdges(QUALITY, ctx.qualityName, ctx.singles), powerPreference: 'high-performance',
  });
  renderer.shadowMap.type = THREE.PCFShadowMap;
  installToneCurve(renderer);
  installSoftShadows();
  ctx.renderer = renderer;
  ctx.profiler = createProfiler(renderer);

  let whenLost = () => {};
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    ctx.graphicsLost = true;
    whenLost();
    const lost = document.getElementById('lost');
    lost.hidden = false;
    document.getElementById('lost-reload').focus();
  });
  document.getElementById('lost-reload').addEventListener('click', () => location.reload());

  const visit = createVisit({ params, settings, save, bench: params.has('bench') });
  ctx.clock = createClock({
    start: visit.time,
    still: params.has('bench'),
    length: () => settings.values.dayLength,
  });

  ctx.weather = createWeather({
    start: visit.weather,
    still: params.has('bench'),
    chosen: visit.chosen,
    clock: ctx.clock,
  });

  const physics = await physicsReady;
  ctx.physics = physics;
  await progress.reach(0.05);
  ctx.world = createWorldSystem(ctx);
  ctx.people = createPeople(ctx.renderer);
  ctx.world.showTime();
  await progress.reach(0.2);
  ctx.course = planCourse(ctx.plan);
  ctx.locations = planLocations(ctx.plan, ctx.course);
  const courses = planCourses(ctx.plan, ctx.course, runStarts(ctx.locations));
  ctx.locations.push(...courseStarts(courses));
  const moreRuns = planMoreRuns(ctx.plan, ctx.locations);
  ctx.haulCars = moreRuns.tow.cars; // the city keeps these as they are
  ctx.driving = createDrivingMode(ctx);
  ctx.east = await easternPlan;
  ctx.harbour = TRACTOR;
  ctx.vehicles = createVehicleSystem(ctx);
  ctx.player = createPlayerSystem(ctx);
  const trapSpots = planTraps(ctx.plan);
  const cityRuns = planRuns(ctx.plan, placesForRuns(ctx.locations));
  const finds = planFinds(ctx.plan);
  attachEast(ctx.plan, ctx.east);
  attachIsland(ctx.plan, await islandPlan);
  ctx.world.lights.addLamps(ctx.plan.region.props);
  ctx.world.lights.addLamps(ctx.plan.island.props);
  ctx.beacons = createBeacons(ctx.scene, ctx.plan.island.beacons);
  const { z } = ctx.plan.region;
  courses.ring = planRing(ctx.plan.network);
  const valePlace = (type, x, z) => ({ id: type, type, name: PLACE_NAMES[type], x, z });
  cityRuns.produce = {
    start: { x: 617, z: -276 },
    stops: [valePlace('fuel', 650, z + 8), valePlace('mill', 1348, -385), valePlace('lake', 980, 522), valePlace('farm', 598, -310)],
  };
  ctx.locations.push(...courseStarts({ ring: courses.ring }), { ...valePlace('produce', 617, -276), type: 'delivery' },
    valePlace('farm', 584, -310), valePlace('fuel', 659, z + 31), valePlace('lake', 980, 516), valePlace('mill', 1290, -385));
  for (const [x, north, y] of [[554, -327, -0.08], [1233, -430, -0.08], [980, 480, -0.04]]) {
    finds.push({ x, z: north, y, yaw: 0, id: boatId(ctx.plan.seed, x, north) });
  }
  cityRuns.bay = planBayRun(ctx.plan.seed, planBerths(ctx.plan)[0]);
  ctx.locations.push({ id: 'bay', type: 'race', name: PLACE_NAMES.bay, ...cityRuns.bay.start });
  finds.push(seaFind(ctx.plan.seed));
  courses.isle = planRing(ctx.plan.network, 'island', [5, -1]);
  cityRuns.ferry = planFerry(planBerths(ctx.plan));
  cityRuns.cargo = { ...CARGO, stops: [] };
  ctx.locations.push(...courseStarts({ isle: courses.isle }), { id: 'ferry', type: 'delivery', name: PLACE_NAMES.ferry, ...cityRuns.ferry.start }, { id: 'cargo', type: 'cargo', name: PLACE_NAMES.cargo, ...CARGO.start },
    ...Object.entries(ISLAND_PLACES).map(([id, { x, z, type }]) => ({ id, type, name: PLACE_NAMES[id], x, z })));
  for (const [x, y, north] of ISLAND_FINDS) finds.push({ x, y, z: north, yaw: 0, id: boatId(ctx.plan.seed, x, north) });
  ctx.sight = createSight(ctx.plan);
  ctx.signals = createSignalClock(shared.uSignals);
  ctx.traffic = createTraffic(ctx, { sight: ctx.sight, signals: ctx.signals });
  const trafficLooks = createTrafficLooks(ctx, ctx.traffic);
  ctx.walkers = createWalkers(ctx, { sight: ctx.sight, signals: ctx.signals, traffic: ctx.traffic });
  ctx.reactions = createReactions(ctx, ctx.walkers, { traffic: ctx.traffic });
  ctx.walkers.setMind(ctx.reactions);
  const walkerLooks = (ctx.walkerLooks = createWalkerLooks(ctx, ctx.walkers));
  ctx.towing = createTowing(ctx);
  ctx.cargo = createCargo(ctx);
  ctx.extras = createExtras(ctx);
  const carLights = createCarLights(ctx);
  const wipers = createWipers(ctx);
  ctx.marks = createGroundMarks(ctx);
  const tyreEffects = createTyreEffects(ctx);
  ctx.damage = createDamage(ctx);
  ctx.waterJets = createWaterJets(ctx);
  ctx.shoreGulls = createShoreGulls(ctx);
  ctx.comfort = createComfort(ctx);
  ctx.applyBindings = () => {
    ctx.input.bind(settings.values);
    ctx.input.sprintToggles = settings.values.sprint === 'toggle';
  };
  ctx.applyBindings();
  ctx.cameraRig = createCameraRig(ctx);
  ctx.photo = createPhotoMode(ctx);
  ctx.hud = createHud(ctx);
  ctx.navigation = createNavigation(ctx);
  ctx.race = createRace(ctx, courses);
  const challenge = params.has('bench') ? null : readChallenge(location.search);
  if (challenge?.current) ctx.race.challenge = challenge;
  ctx.oldChallenge = Boolean(challenge) && !challenge.current;
  ctx.runs = createSideRuns(ctx, { ...cityRuns, ...moreRuns });
  ctx.locations.push(...moreLocations(moreRuns, trapSpots));
  ctx.boats = createBoats(ctx);
  createBeacon(ctx);
  ctx.traps = createSpeedTraps(ctx, trapSpots);
  ctx.finds = createFinds(ctx, finds);
  const passengers = createPassengers(ctx);
  const runChallenge = params.has('bench') ? null : readRunChallenge(location.search);
  if (runChallenge?.current) {
    ctx.runs.challenge = runChallenge;
    const { x, z } = ctx.runs.plans[runChallenge.kind]?.start ?? trapSpots[runChallenge.kind];
    ctx.navigation.set(x, z);
  }
  ctx.oldChallenge ||= Boolean(runChallenge) && !runChallenge.current;
  ctx.leftCar = createLeftCar(ctx);
  ctx.ghosts = createGhostSystem(ctx);
  const markers = createMarkers(ctx);
  await progress.reach(0.25);
  const city = drawCity(ctx.plan);
  await progress.reach(0.3);
  const minimap = createMinimap(ctx, city);
  const clockFace = createClockFace(ctx);
  ctx.cityMap = createCityMap(ctx, city);
  ctx.menu = createMenu(ctx);
  const menuCamera = createMenuCamera(ctx);
  createSaveMenu(ctx);
  window.addEventListener('storage', () => { // sent only by other tabs
    save.sync();
    ctx.owned?.note();
  });
  ctx.vitals = createVitalsSystem(ctx);
  ctx.police = createPolice(ctx);
  ctx.patrols = createPatrols(ctx, { traffic: ctx.traffic });
  ctx.witnesses = createWitnesses(ctx, { walkers: ctx.walkers, reactions: ctx.reactions, police: ctx.police, patrols: () => ctx.patrols.out });
  ctx.chase = createChase(ctx, { traffic: ctx.traffic, police: ctx.police, patrols: ctx.patrols, freeView: ctx.witnesses.freeView });
  const duty = createDuty(ctx, { police: ctx.police });
  ctx.respray = createRespray(ctx);
  ctx.owned = createOwnedCars(ctx);
  ctx.deeds = createDeeds(ctx, { ledger: ctx.ledger });
  ctx.garage = createGarage(ctx);
  ctx.foot = createFoot(ctx, { traffic: ctx.traffic, police: ctx.police, chase: ctx.chase, freeView: ctx.witnesses.freeView });
  ctx.chase.setWalking(ctx.foot.officers);
  ctx.arrest = createArrest(ctx, { police: ctx.police, chase: ctx.chase, foot: ctx.foot });
  const officer = createOfficer(ctx, { arrest: ctx.arrest });
  if (params.has('bench')) ctx.vitals.health.least = 1;
  const firstGoal = params.has('goal') || (save.fresh && !challenge && !runChallenge && !params.has('bench') && !params.has('debug'));
  ctx.firstGoal = createFirstGoal(ctx, firstGoal);
  const panels = [ctx.firstGoal, createSpeedometer(ctx), createRaceHud(ctx), createStreetSign(ctx), createVitalsBars(ctx), createWantedView(ctx)];
  // What the benchmark does belongs to nobody.
  if (!params.has('bench')) {
    ctx.earning = createEarning(ctx, { ledger: ctx.ledger });
    const money = createMoneyView(ctx); // before the goals, which may pay at once
    ctx.goals = createGoals(ctx, { ledger: ctx.ledger });
    panels.push(createAdvice(ctx), money, ctx.goals);
  }
  ctx.safety = createSafetySystem(ctx);
  ctx.audio = createAudioSystem(ctx, undefined, sounds?.buffers);
  ctx.weather.onFlash = (near) => ctx.audio.lightning(near);
  const benchmark = params.has('bench') ? createBenchmark(ctx, {
    qualities: requested?.split(',') ?? [ctx.qualityName],
    seconds: Number(params.get('seconds') ?? 20),
    load: params.has('load') ? createCrowdLoad(ctx) : null,
    chase: params.has('chase') ? createChaseLoad(ctx) : null,
    route: params.get('route'),
    turns: Number(params.get('turns') ?? 0),
  }) : null;
  ctx.benchmark = benchmark;

  ctx.toStart = () => {
    ctx.audio.toStart();
    menuCamera.place();
    ctx.vehicles.setInteriorView(false);
    ctx.cameraRig.hidesPlayer = false;
    ctx.menu.show(false);
  };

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
    const { quality } = ctx;
    const [width, height] = fixedSize ?? [window.innerWidth, window.innerHeight];
    renderer.setPixelRatio(fixedSize ? 1 : pixelRatioFor(quality, width, height, window.devicePixelRatio));
    renderer.setSize(width, height, false);
    ctx.camera.aspect = width / height;
    ctx.camera.updateProjectionMatrix();
    ctx.lastPass?.resize();
  };
  /** Who is played stays sharp in motion: the car, or the person. */
  const keepSharp = () => {
    const { vehicleId } = ctx.player.state;
    const { ride } = ctx.boats;
    if (ride) return ctx.lastPass.keepSharp(ride.transform.render, ride, ctx.cameraRig.view);
    const { render } = vehicleId === null ? ctx.player.transform : ctx.entities.get(vehicleId, 'transform');
    const body = vehicleId === null ? null : BODIES[ctx.entities.get(vehicleId, 'vehicle').type];
    ctx.lastPass.keepSharp(render, body, ctx.cameraRig.view);
  };
  /** Everything on screen is drawn through this, tests and pictures too. */
  ctx.draw = () => {
    if (ctx.lastPass) {
      ctx.lastPass.setHaze(ctx.weather.now.haze);
      if (ctx.lastPass.blurs) keepSharp();
      ctx.lastPass.render();
    }
    else renderer.render(ctx.scene, ctx.camera);
  };
  const slowNotice = createSlowNotice(() => ctx.hud.toast('This device is too slow for the game. You can go on playing, but not smoothly.', AUTO_QUALITY.notice));
  const auto = createAutoQuality({
    level: () => ctx.qualityName,
    lowest: phone ? 'phone' : 'low',
    lower(name) {
      ctx.setQuality(name);
      ctx.hud.toast(`Running slowly, so graphics are now ${name}. Change it in the menu.`);
    },
    target: () => ctx.frameLimit.target,
    advise: {
      wanted: () => Boolean(ctx.quality.lastPass) && ctx.frameLimit.limit !== 30
        && !settings.values.limitSuggested && !params.has('bench'),
      give() {
        settings.set('limitSuggested', true);
        ctx.hud.toast('Ultra does not hold 60 fps here. A frame limit of 30 in the menu runs more evenly.', AUTO_QUALITY.notice);
      },
    },
  });
  const crowdGuard = createCrowdGuard({
    wanted: () => phone && !params.has('bench') && !ctx.singles.crowd && !ctx.crowdSent,
    target: () => ctx.frameLimit.target,
    stop() {
      ctx.crowdSent = true;
      ctx.setQuality(ctx.qualityName);
      ctx.menu.refresh();
      ctx.hud.toast('To keep the game smooth, traffic and people are off now. Change it in the menu under Graphics.', AUTO_QUALITY.notice);
    },
  });
  ctx.frameLimit = createFrameLimit();
  const updateLimit = () => {
    const chosen = params.has('bench') ? null : settings.values.frameLimit;
    const ofLevel = ctx.quality.frameLimit;
    const limit = askedLimit ?? chosen ?? ofLevel ?? 'screen';
    ctx.limitFrom = askedLimit ? 'address' : chosen ? 'player' : ofLevel ? 'level' : null;
    if (limit !== ctx.frameLimit.limit) {
      auto.reset();
      crowdGuard.reset();
    }
    ctx.frameLimit.limit = limit;
  };
  // The benchmark drives through empty streets, or with everybody out: never by the hour.
  const withoutCrowd = params.get('crowd') === 'off' || (params.has('bench') && !params.has('load'));
  ctx.applyBlur = () => ctx.lastPass?.setBlur(ctx.comfort.calm ? 'off' : ctx.singles.blur ?? 'off');
  ctx.setQuality = (name) => {
    ctx.qualityName = name;
    const quality = withSingles(QUALITY, name, ctx.crowdSent ? { ...ctx.singles, crowd: 'off' } : ctx.singles, phone);
    ctx.quality = quality;
    if (quality.lastPass) {
      ctx.lastPass ??= createLastPass(renderer, ctx.scene, ctx.camera);
      ctx.lastPass.effects.shade = ctx.lastPass.effects.mirror = ctx.lastPass.effects.shafts = ctx.singles.effects !== 'off';
      ctx.applyBlur();
    }
    else {
      ctx.lastPass?.dispose();
      ctx.lastPass = null;
    }
    renderer.shadowMap.enabled = quality.shadow !== null;
    ctx.world.setQuality(quality);
    ctx.traffic.setAmount(withoutCrowd ? 0 : quality.crowd?.cars ?? 0);
    ctx.walkers.setAmount(withoutCrowd ? 0 : quality.crowd?.people ?? 0);
    ctx.people.setQuality(quality.people);
    ctx.vehicles.visuals.setReach(quality.cars, quality.viewDistance, quality.shadow?.cars);
    ctx.vehicles.visuals.setDetail(quality.shaderDetail, quality.lastPass);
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
    const inAddress = !stored && value !== null && typeof value !== 'object';
    const search = withParam(location.search, param, inAddress ? String(value) : null);
    history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
  };
  const rememberSingles = (singles) => {
    ctx.singles = singles;
    // A phone changes only its own setting and leaves the others in the save alone.
    const { crowd, ...others } = settings.values.graphics;
    remember('graphics', 'graphics', phone ? { ...others, ...singles } : singles);
  };
  /**
   * The player's choice, which clears the single settings. Only 'auto' lets the game change the level by itself.
   * To or from ultra it takes `reloadWith`.
   */
  ctx.chooseQuality = (name) => {
    ctx.menu.closeQuestion();
    ctx.qualityMode = name;
    rememberSingles(phone ? ctx.singles : {}); // on a phone there is only the crowd, and it stays
    remember('quality', 'quality', name);
    auto.enabled = name === 'auto';
    auto.reset();
    ctx.setQuality(levelOf(name, phone));
    ctx.menu.refresh();
  };
  ctx.reloadWith = (name) => {
    rememberSingles({});
    remember('quality', 'quality', name);
    location.reload();
  };
  /** One setting on top of the level; the level's own value takes it away again. The level is kept with it. */
  const pickSingle = (key, value) => {
    const singles = { ...ctx.singles, [key]: value };
    // On a phone the pick itself counts: only a crowd nobody picked is sent away by itself.
    if (!phone && value === singleOfLevel(key, ctx.qualityName)) delete singles[key];
    rememberSingles(singles);
    remember('quality', 'quality', ctx.qualityMode);
  };
  ctx.chooseSingle = (key, value) => {
    ctx.menu.closeQuestion();
    if (key === 'crowd') ctx.crowdSent = false;
    pickSingle(key, value);
    auto.reset();
    ctx.setQuality(ctx.qualityName);
    ctx.menu.refresh();
  };
  ctx.reloadWithSingle = (key, value) => {
    pickSingle(key, value);
    location.reload();
  };
  ctx.restoreGraphics = () => {
    askedLimit = null;
    ctx.crowdSent = false;
    rememberSingles({});
    remember('frameLimit', 'limit', null);
    ctx.chooseQuality('auto');
  };
  ctx.reloadWithDefaults = () => {
    remember('frameLimit', 'limit', null);
    ctx.reloadWith('auto');
  };
  ctx.chooseLimit = (limit) => {
    askedLimit = null;
    remember('frameLimit', 'limit', limit);
    updateLimit();
    ctx.menu.refresh();
  };
  /** A kind that stays, or 'auto'. */
  ctx.chooseWeather = (kind) => {
    visit.picked();
    remember('weather', 'weather', kind);
    if (kind !== 'auto') { // at once, or the choice would seem to do nothing for a minute
      ctx.weather.set(kind);
      ctx.world.showTime();
    }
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
  const crowdView = params.has('debug') ? createCrowdView(ctx) : null;
  ctx.input.onPress('toggle_crowd_view', () => crowdView?.toggle());
  ctx.input.onPress('toggle_camera', () => {
    if (!ctx.loop.paused) ctx.cameraRig.toggle();
  });

  ctx.fixedStep = (dt) => {
    if (ctx.garage.inside) {
      ctx.garage.step(dt);
      ctx.input.endFixedStep();
      return;
    }
    benchmark?.fixedUpdate(dt);
    ctx.driving.fixedUpdate(dt);
    ctx.clock.fixedUpdate(dt);
    ctx.weather.fixedUpdate(dt);
    ctx.vitals.fixedUpdate(dt);
    updateFocus();
    ctx.race.fixedUpdate(dt);
    ctx.runs.fixedUpdate(dt);
    ctx.leftCar.fixedUpdate(dt);
    ctx.traps.fixedUpdate(dt);
    ctx.finds.fixedUpdate();
    ctx.ghosts.fixedUpdate();
    ctx.navigation.fixedUpdate(dt);
    ctx.world.fixedUpdate();
    ctx.signals.advance(dt);
    ctx.traffic.fixedUpdate(dt);
    ctx.walkers.fixedUpdate(dt);
    duty.fixedUpdate();
    ctx.patrols.fixedUpdate(dt);
    ctx.witnesses.fixedUpdate(dt);
    ctx.chase.fixedUpdate(dt);
    ctx.foot.fixedUpdate(dt);
    ctx.respray.fixedUpdate(dt);
    ctx.owned.fixedUpdate(dt);
    ctx.garage.fixedUpdate(dt);
    if (ctx.garage.inside) { // since this step: from here on the city stands still
      ctx.input.endFixedStep();
      return;
    }
    ctx.arrest.fixedUpdate(dt);
    ctx.police.fixedUpdate(dt);
    walkerLooks.fixedUpdate();
    ctx.player.fixedUpdate(dt);
    ctx.boats.fixedUpdate(dt);
    ctx.towing.fixedUpdate(dt);
    ctx.cargo.fixedUpdate();
    ctx.extras.fixedUpdate(dt);
    ctx.vehicles.fixedUpdate(dt);
    ctx.world.propBodies.fixedUpdate();
    physics.step();
    ctx.vehicles.afterStep();
    ctx.boats.afterStep();
    ctx.cargo.afterStep();
    ctx.marks.fixedUpdate();
    tyreEffects.fixedUpdate(dt);
    ctx.damage.fixedUpdate(dt);
    ctx.waterJets.fixedUpdate(dt);
    ctx.world.propBodies.afterStep();
    ctx.vitals.afterStep(dt);
    ctx.safety.fixedUpdate(dt);
    ctx.input.endFixedStep();
  };
  ctx.renderFrame = (dt, alpha, rawDt) => {
    if (ctx.graphicsLost) return; // nothing can be drawn until the page is loaded again
    clockFace.update();
    if (ctx.cityMap.open) return; // it covers the whole window
    const atStart = ctx.menu.screen === 'main' && !overlay.hidden;
    if (atStart) {
      ctx.signals.advance(dt);
      ctx.traffic.idle(dt);
      ctx.walkers.idle(dt);
    }
    if (!ctx.loop.paused) ctx.damage.update();
    ctx.boats.update(dt, atStart ? 1 : alpha);
    ctx.beacons.update(dt, ctx.camera, canvas.height);
    ctx.player.update(dt, alpha);
    ctx.vehicles.update(dt, atStart ? 1 : alpha);
    ctx.towing.update(dt);
    ctx.cargo.update(atStart ? 1 : alpha);
    ctx.shoreGulls.update(dt);
    ctx.traps.update();
    ctx.finds.update(dt);
    passengers.update(dt);
    officer.update(ctx.loop.paused ? 0 : dt);
    ctx.foot.update(ctx.loop.paused ? 0 : dt, alpha);
    ctx.ghosts.update(alpha);
    if (atStart) menuCamera.update(dt, ctx.quality.shadow === null || ctx.comfort.calm);
    else if (ctx.photo.open) ctx.photo.update(dt);
    else ctx.cameraRig.update(dt);
    if (!ctx.loop.paused) {
      wipers.update(dt);
      ctx.marks.update();
    }
    ctx.garage.show(atStart);
    ctx.vehicles.draw();
    const { vehicleId } = ctx.player.state;
    const shown = vehicleId === null ? ctx.player.transform : ctx.entities.get(vehicleId, 'transform');
    carLights.update();
    ctx.patrols.update();
    ctx.towing.draw();
    trafficLooks.update(ctx.loop.paused && !atStart ? 0 : dt);
    walkerLooks.update(ctx.loop.paused && !atStart ? 0 : dt, atStart ? 1 : alpha);
    ctx.focus.renderPosition.copy(shown.render.position);
    ctx.world.propBodies.update(alpha);
    ctx.world.update(ctx.loop.paused && !atStart ? 0 : dt);
    ctx.people.update();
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
    crowdView?.update();
    ctx.hud.update(rawDt);
    minimap.update(dt);
    ctx.touch?.update();
    if (!ctx.loop.paused) {
      for (const panel of panels) panel.update(dt);
      if (ctx.qualityName === 'phone') slowNotice(rawDt);
      auto.update(rawDt, ctx.profiler.takeGpu(), ctx.profiler.buildMs);
      crowdGuard.update(rawDt, ctx.profiler.cpuMs, ctx.profiler.buildMs);
    }
    benchmark?.update(rawDt);
  };
  ctx.loop = createLoop({ fixed: ctx.fixedStep, render: ctx.renderFrame, before: (dt) => ctx.gamepad?.poll(dt), due: ctx.frameLimit.due, profiler: ctx.profiler });
  let mapOver = false; // the map was opened from a menu, and leads back to it
  let photoOver = false; // so was photo mode
  let pageNext = null; // a page of the menu to begin with
  ctx.resume = () => {
    ctx.photo.hide();
    if (!overlay.hidden && ctx.menu.screen === 'main') {
      ctx.hud.flash(); // the view jumps from the street to the player
      if (!params.has('bench') && settings.settleDriving()) ctx.hud.toast('Cars now have gears and weight you can feel. The driving you know is still there: Settings, Game, Driving: Classic', 9);
    }
    overlay.hidden = true;
    delete document.body.dataset.screen;
    ctx.cityMap.hide();
    ctx.loop.paused = false;
    ctx.input.enabled = true;
    ctx.events.emit('game_resumed');
  };
  const keepTime = () => visit.keep(ctx.clock.minutes, ctx.weather.kind);
  window.addEventListener('pagehide', () => {
    if (ctx.player.state.aboard) ctx.boats.remember();
    keepTime();
    ctx.owned.note();
  });
  const stop = () => {
    if (!ctx.loop.paused) keepTime();
    ctx.loop.paused = true;
    ctx.input.enabled = false;
    ctx.input.clear();
    ctx.events.emit('game_paused');
  };
  whenLost = stop;
  if (ctx.graphicsLost) stop();
  ctx.pause = () => {
    stop();
    ctx.photo.hide();
    ctx.cityMap.hide();
    overlay.hidden = false; // first: nothing hidden can take the focus
    ctx.menu.show(true);
    if (pageNext) ctx.menu.open(pageNext);
    pageNext = null;
  };
  /** The page about the cars of the player, from inside the garage and back to it. */
  ctx.openCars = () => {
    pageNext = 'cars';
    ctx.stopPlay();
  };
  /** The game stands still, but the controls stay on: they move the camera. */
  ctx.openPhoto = () => {
    photoOver = !overlay.hidden;
    stop();
    overlay.hidden = true;
    document.body.dataset.screen = 'photo';
    ctx.photo.show();
    ctx.input.enabled = true;
    if (document.pointerLockElement) document.exitPointerLock();
  };
  /** Back to the pause menu or to the game, wherever it was opened from. */
  ctx.closePhoto = () => {
    ctx.input.clear();
    if (photoOver) return ctx.pause();
    ctx.photo.hide();
    return ctx.play();
  };
  ctx.openMap = () => {
    mapOver = !overlay.hidden;
    stop();
    overlay.hidden = true;
    ctx.cityMap.show();
    document.exitPointerLock();
  };
  /** Back to the menu it was opened from, or to the game. The browser may refuse the mouse after Esc; captureMouse copes. */
  ctx.closeMap = () => {
    ctx.cityMap.hide();
    if (!mapOver) return ctx.play();
    overlay.hidden = false;
    ctx.menu.focus();
  };

  updateFocus();
  // Queue the shared scene programs while the CPU builds the street meshes.
  // The last pass uses a different render target. warmUp handles it and all late additions.
  if (!ctx.lastPass) renderer.compile(ctx.scene, ctx.camera);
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
  const wrecksReady = ctx.vehicles.visuals.warmWrecks();
  await (ctx.lastPass ? ctx.lastPass.compile() : renderer.compileAsync(ctx.scene, ctx.camera));
  for (const done of [0.94, 0.98]) {
    await progress.reach(done);
    ctx.renderFrame(0, 1, 0);
  }
  wrecksReady();
  ctx.world.warmUp();
  if (new URLSearchParams(window.location.search).has('bench')) {
    // Or the first seconds would be measured without them.
    await Promise.all([ctx.world.photos.settled(), ctx.people.settled()]);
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
