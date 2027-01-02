/** Tuning constants shared across modules. Car handling lives in vehicles/handling.js, what differs between worlds in worlds/. */
import { WORLD } from './worlds/world.js';

/** Shown in the menu. Raise it with each release, then run tools/stamp.py. */
export const GAME_VERSION = '0.5.5';

export const FIXED_DT = 1 / 60;
export const MAX_STEPS_PER_FRAME = 5;
export const GRAVITY = WORLD.gravity;

export const CHUNK_SIZE = 128;
export const CHUNK_MIN = -5; // chunk indices, inclusive
export const CHUNK_MAX = 4;

export const SEA_LEVEL = -0.75;
export const PAVEMENT_HEIGHT = 0.15;
export const DECK_HEIGHT = 0.04; // boardwalk and docks
export const PLAY_LIMIT = 500; // original city generation extent. Live edges are in world/regions.js.

export const SAFETY = {
  resetAgain: 5, // seconds in which a second R means the road, and in which the message about it is shown
  fallMargin: 6, // metres below the terrain before a respawn
  safePointInterval: 0.5,
  playerDrownDepth: 1.3,
  carFloodDepth: 0.75, // water above the car's underside
  carFloodSeconds: 1.5,
};

/** Colliders load along the direction of travel so a fast car cannot outrun the ground. */
export const STREAMING = {
  colliderRadius: 110,
  mustHaveSeconds: 1, // built at once if missing
  lookaheadSeconds: 4, // queued, one per step
  unloadMargin: 90,
  visualBuildMs: 3, // time budget per frame
  detailMargin: 40, // metres further out than it shows that a layer of details is built
  visualLookahead: 2, // seconds along the way for which meshes are built too
};

/** Who the player is, by the ids in tools/make-people.py. Who walks the streets is in worlds/port-calder.js. */
export const PEOPLE = {
  player: 'jacket',
};

/** How a body answers to its movement, on top of the recorded clips. */
export const BODY = {
  meshes: [9, 24], // metres to the two simpler meshes
  look: 0.75, // radians the head turns ahead of the body, at most
  bank: 0.16, // radians into a turn at full speed
  push: 0.012, // radians of lean for each m/s² of speeding up
  fidget: [7, 16], // seconds between small movements of somebody who waits
  step: 0.28, // metres a foot may be moved to stand on a kerb
  plant: 14, // metres from the camera within which feet look for the ground
  hold: { ball: 0.13, heel: 0.05, near: 0.03, most: 0.17, swing: 0.55, letGo: 9 }, // a planted foot stays put: its two ends from the ankle, how near the ground counts, metres it may be held back, share of the walker's speed from which it swings, and how fast it gives way
  ease: { arm: 0.07, elbow: 0.13, shift: 0.018, tilt: 0.03, turn: 0.05 }, // somebody who waits: arms closer, weight on one leg
  bend: { back: 1.05, sink: 0.2 }, // radians and metres of somebody who reaches for something low
};

/** Getting in and out of a car. Times in seconds, for getting in from the moment the door is reached; shares are of sitting down. */
export const BOARDING = {
  walkSpeed: 3.4, longestWalk: 1.5,
  away: 0.46, behindHinge: 1.28, towards: 0.7, // where to stand, and the turn to the car
  enter: { length: 1.75, hold: [-0.1, 0.12], doorOpen: [0.1, 0.5], letGo: [0.25, 0.4], bend: [-0.35, 0.02], straighten: [0.28, 0.5], sit: [0.45, 1.15], grab: [1, 1.18], doorClose: [1.15, 1.48], wheel: [1.48, 1.72] },
  exit: { length: 1.75, doorOpen: [0.08, 0.42], stand: [0.3, 1.05], leave: [0.95, 1.6], grab: [1, 1.15], doorClose: [1.1, 1.42], letGo: [1.4, 1.55] },
  firstFoot: [0.05, 0.6], lastFoot: [0.5, 1], stepOver: 0.16,
  handle: [1.05, 0.7], atWheel: 0.12, // heights at which nobody and everybody bends down to it; how far the driver leans forward
  pedals: 0.52, reach: 0.95, handTurn: 0.4, bars: 1.6, onBike: 0.3, // hands move with the wheel, but less than it turns
};

export const PLAYER = {
  radius: 0.35,
  halfHeight: 0.55,
  walkSpeed: 3.2,
  jogSpeed: 5, // out of breath
  sprintSpeed: 7,
  acceleration: 14, // response rate, per second
  airControl: 3,
  blockedSteps: 4, // in a row before a wall takes the speed away
  jumpSpeed: 6.6,
  eyeHeight: 0.72, // above capsule centre
  enterReach: 2.4, // metres from the bodywork
  pullOut: 2.6, // m/s up to which somebody can be pulled out of a car
};

/** Shares of a full bar, and seconds. */
export const STAMINA = {
  sprintSeconds: 12, // from full to empty
  refillSeconds: 6,
  refillDelay: 1,
  jump: 0.05,
  tiredBelow: 0.1, // a sprint slows down gradually from here
  sprintAgain: 0.25, // needed after running out
};

/** Speeds in m/s: no damage up to `safe`, a full bar at `fatal`. */
export const HEALTH = {
  max: 100,
  healDelay: 6, // seconds without damage
  healRate: 5, // per second
  healsTo: 1, // share of the full bar
  crash: { safe: 45 / 3.6, fatal: 245 / 3.6, steps: 6 }, // speed lost within that many physics steps; no car is fast enough to knock its driver out in one crash
  fall: { safe: 11, fatal: 22 }, // drops of about 3.4 and 13 m
};

/** Seconds after health runs out. The gap gives the streets time to load in the dark. */
export const KNOCKOUT = {
  moveAfter: 1,
  wakeAfter: 2.4,
  clearance: 3, // metres around the start spot kept free of cars
};

export const RACE = {
  corners: 4, // places the loop is pulled toward
  drafts: 12, // loops to choose from
  length: [1500, 2500], // metres a good loop has
  short: [650, 1050],
  harbour: [2500, 3600],
  startsApart: 110, // metres between two starts
  clearOf: 30, // metres from the start of a small activity
  minGap: 60, // metres between checkpoints
  maxGap: 170,
  countdown: 3,
  startReach: 9, // metres from the start marker
};

/**
 * Controls on the screen. stick: pixels from the middle to full strength, at normal size; sprint: share of that from which the
 * player runs. split: share of the screen's width that belongs to the left thumb. look: mouse pixels for each pixel dragged.
 * tap, crashMs: vibration in milliseconds; crash: impulse from which a crash is felt.
 */
export const TOUCH = { stick: 56, deadZone: 0.1, sprint: 0.95, split: 0.45, look: 2.2, tap: 12, crash: 2500, crashMs: 60 };
/** A device too slow for the lowest level: seconds with fewer than `fps`. */
/** When a phone sends traffic and people away by itself: share of a frame's time that work may take, share of frames that may be late, seconds in a row. */
export const CROWD_GUARD = { work: 0.7, late: 0.04, seconds: 3 };
export const TOO_SLOW = { fps: 20, seconds: 10 };

/** Dead zone and outer edge of the sticks; look in mouse pixels a second at full tilt; repeat: seconds between steps in the menu. */
export const GAMEPAD = { deadZone: 0.16, full: 0.95, look: 1250, repeat: 0.22 };

/** The player's own best run. clear: metres away from the player's car where it is fully visible; least: share of it close by; night: share of its brightness left at night. */
export const GHOST = { color: 0xb9dbe6, opacity: 0.42, least: 0.12, clear: 7, night: 0.3 };

/** Minimap and city map. */
/** Seconds somebody may stay away from the car of a race or a round; deep: metres of water that take it; ring: metres from which a ring stands round it. */
export const LEFT_CAR = { seconds: 60, deep: 1.2, ring: 14 };
/** The first goal: metres from the start that count as there, seconds the last message stays. */
export const GOAL = { near: 22, shown: 7 };

export const MAP = {
  roomFor: { width: 900, height: 700 }, // in smaller windows the legend begins folded away
  west: -1400, east: 1520, extent: 1020, // metres that are drawn; extent: to the north and south
  pixelsPerMetre: 1,
  footScale: 1.05, // minimap pixels per metre
  carScale: 0.62,
  minZoom: 0.25,
  maxZoom: 5,
  arrive: 16, // metres from a waypoint that count as there
  offRoute: 28, // metres from the route before it is planned again
};

/**
 * Steps the quality down when it is on auto and frames stay slow. slowFrameMs: what counts as slow, or
 * `slack` times the time the frame limit gives a frame, if that is longer. seconds: for how long.
 * settle: seconds not judged after a change. notice: seconds the suggestion of 30 fps stays on screen.
 *
 * Earlier signs, in each of the last `slots` slots of `slotSeconds`. late: this share of slow frames.
 * lateBusy: this share is enough while the graphics chip needs `busy` of a frame's time.
 * falling: with this much fewer slow frames in the newer half, wait. buildMs: a frame that built this long on the city, and `afterBuild` after it, do not count.
 */
export const AUTO_QUALITY = {
  start: 'medium', slowFrameMs: 20, slack: 1.2, seconds: 4, settle: 5, notice: 9,
  slots: 4, slotSeconds: 1, late: 0.1, lateBusy: 0.03, busy: 0.9, falling: 0.2, buildMs: 1, afterBuild: 3,
};

/**
 * Measuring the screen's rate for the frame limit, over `samples` refreshes. fastest: the share of them
 * that is surely not slowed by the game. spread: how far others may be off and still count.
 * startMs: assumed until measured. lenience: a limit that does not fit the screen gives the nearest rate
 * that does, the faster one when in doubt: 90 at 90 Hz for 60, 37.5 at 75 Hz for 30.
 */
export const FRAME_LIMIT = { samples: 40, fastest: 0.2, spread: 1.4, startMs: 1000 / 60, lenience: 0.55 };

/**
 * Skid marks, tyre tracks and footprints, see world/ground-marks.js. most: pieces kept, each up to `piece` metres long;
 * lasts: seconds until one is gone; lift: metres above the ground; jump: metres between two steps that break a line.
 * slip in degrees and pace in m/s: where rubber begins, and where it is darkest. locked: share of that with the handbrake on.
 * washed: share of the rubber that a wet road does not take. slowest: m/s. shoe: metres.
 */
export const MARKS = {
  most: 1600, piece: 0.5, lasts: 120, lift: 0.012, jump: 2, slip: [10, 28], pace: [2, 9], locked: 0.7, washed: 0.75, slowest: 0.4,
  shoe: { length: 0.29, half: 0.055, apart: 0.1 },
};

/** Photo mode. speed in m/s, reach: metres from the player, room: metres kept free around the camera. */
export const PHOTO = { speed: 5, reach: 14, room: 0.3 };

/** Behind the start menu. height in metres, travel: share of the street to each side, period: seconds there and back, swing and pitch in radians. */
export const MENU_CAMERA = { height: 11, travel: 0.32, period: 150, swing: 0.32, pitch: -0.02 };

/**
 * The winch of the tow truck. Metres, seconds. reach: from the tip of the boom to the car. behind: cosine of how far beside the truck it may stand.
 * still: m/s, faster than that nothing is hooked. low: how far under its middle the hook goes in, as a share of the hull.
 * lift: how far that end of the car would come up, if the back of the truck did not sink under it. strain: how far the cable may be pulled beyond its length before the winch stalls, snaps: before it breaks.
 * drag, standing: m/s² with which the car rolls out, and holds while nothing pulls. camera: how much further back it goes.
 */
export const TOWING = {
  reach: 5.5, behind: 0.5, still: 1.5, low: 0.3, look: 0.15,
  lift: 0.65, longest: 12, speed: 0.75, strain: 0.25, snaps: 1.6, drag: 0.15, standing: 2.5,
  bar: 0.25, thick: 0.017, sag: 0.9, idle: 0.6, seen: 90, blink: 0.9, camera: 4.5,
};

/**
 * fov: degrees up and down until the player picks another; first: at least so much from the player's own eyes. fast: more at top speed.
 * The distances are for `sized` degrees: a narrower view stands further back, so that people and cars stay as large on the screen.
 */
export const CAMERA = {
  fov: 50, first: 64, sized: 68, fast: 9,
  near: 0.12,
  far: 1400,
  mouseSensitivity: 0.0022,
  probeRadius: 0.28,
  foot: { distance: 4.2, height: 0.75, shoulder: 0.35 },
  bike: { near: 0.7, lean: 0.45, down: 0.17 }, // of the distance to a car, how much of its lean the eyes of the rider see, and radians they look down, at the road and the bars
  car: { distance: 6.8, height: 1.5, pitch: -0.17, recentreDelay: 1.6 },
  hidePlayerBelow: 1,
};

/**
 * The same on every level. soft: metres a shadow's edge fades over to each side, but at most `spread` pixels of the
 * shadow map: further apart, the samples of world/soft-shadows.js show as separate lines.
 * faint: sunlight as a share of the light from all around, below which shadows end, and from which they are full.
 * bias: metres toward the sun, normalBias: metres off the surface; both keep walls from shading themselves.
 */
export const SHADOWS = { faint: [0.055, 0.1], soft: 0.15, spread: 1.8, bias: 0.2632, normalBias: 0.1 };

/** Metres within which every prop that can be touched is drawn. */
export const PROPS_NEAR = 40;
/**
 * Nothing small is switched on at once. details: share of its distance at which a detail of a building begins to dissolve.
 * props: the same for street furniture, which shrinks into the ground.
 */
export const FADE_OUT = { details: 0.8, props: 0.8 };

const SHADOW_AREA = { reach: 56, ahead: 34, cars: 115, trees: false };

/**
 * pixelRatio, fullPixels: see core/pixel-ratio.js.
 * shaderDetail: 2 rooms behind windows, 1 blinds and reflections, 0 cheapest.
 * near / mid: metres within which street-level and rooftop detail exists.
 * fine: metres to bars and rungs too thin to see from further away.
 * life: share of stalls, tables and clutter still drawn further away than `PROPS_NEAR`; closer by, always all of them.
 * cover: rain stops at roofs. cones: lamps and headlamps show in fog and rain.
 * props: scales how far small props are drawn. cars: metres to full-detail cars.
 * shadow: one square map, null for none. size: pixels a side. reach: metres from its centre to its
 * edge. ahead: metres its centre lies in front of the player. cars: metres to the last car that casts
 * a shadow. trees: distant trees cast one too.
 * frameLimit: frames per second until the player picks a limit; without it, the screen's own rate.
 */
/**
 * Photographed surfaces (world/photo-surfaces.js). tile: metres one picture covers. relief: metres at which it starts to fade and is gone.
 * fade: seconds in which the pictures appear once they have arrived. strength: how far relief bends the light.
 */
export const PHOTO_SURFACES = {
  tile: { asphalt: 3.1, worn: 4.2, pavement: 2.3, concrete: 2.7, old: 3.4, rust: 1.6, grass: 2.1, dirt: 2.6, gravel: 1.9, bark: 1.3 },
  bricks: [2.4, 1.2],
  relief: { near: 9, far: 20 },
  strength: { ground: 0.85, wall: 0.8, brick: 0.6 },
  fade: 0.8,
  wide: [10, 18], // metres between which the small picture gives way to the large one
  gone: [55, 90], // and where the photograph ends: it is an even tone by then
};
/** Pictures of a level: size of the colours, of the relief (0 is none), and how sharp they stay at a slant. */
const PHOTOS = {
  low: { color: 512, relief: 0, anisotropy: 1 },
  medium: { color: 1024, relief: 512, anisotropy: 1 },
  high: { color: 1024, relief: 1024, anisotropy: 1 },
  ultra: { color: 2048, relief: 1024, anisotropy: 8, physical: true },
};

export const QUALITY = {
  // Phones and tablets only: no live shadows, a short view, and about 1280 x 600 pixels.
  phone: { pixelRatio: 1.5, fullPixels: 800_000, shadow: null, viewDistance: 210, shaderDetail: 0, near: 22, mid: 60, fine: 16, props: 0.4, cars: 12, life: 0.25, cover: false, cones: false, frameLimit: 30, photos: null, crowd: { cars: 5, people: 6 }, police: 2, people: { color: 256, relief: 0 } },
  low: { pixelRatio: 0.8, shadow: null, viewDistance: 260, shaderDetail: 0, near: 30, mid: 80, fine: 22, props: 0.55, cars: 18, life: 0.35, cover: true, cones: false, photos: PHOTOS.low, crowd: { cars: 14, people: 16 }, police: 3, people: { color: 256, relief: 0 } },
  medium: { pixelRatio: 1.25, fullPixels: 1920 * 1080, shadow: { size: 768, ...SHADOW_AREA }, viewDistance: 380, shaderDetail: 1, near: 60, mid: 140, fine: 45, props: 0.8, cars: 32, life: 0.7, cover: true, cones: true, photos: PHOTOS.medium, crowd: { cars: 22, people: 28 }, police: 3, people: { color: 512, relief: 0 } },
  high: { pixelRatio: 1.5, shadow: { size: 1536, ...SHADOW_AREA }, viewDistance: 540, shaderDetail: 2, near: 70, mid: 150, fine: 55, props: 1, cars: 50, life: 1, cover: true, cones: true, photos: PHOTOS.high, crowd: { cars: 30, people: 40 }, police: 5, people: { color: 1024, relief: 512 } },
  // Only when picked in the menu or the address, never by auto or F2; changing to or from it needs a reload.
  // Draws through render/last-pass.js, which smooths edges itself.
  ultra: { pixelRatio: 1.5, shadow: { size: 4096, reach: 100, ahead: 61, cars: 205, trees: true }, viewDistance: 540, lastPass: true, frameLimit: 60, shaderDetail: 2, near: 120, mid: 220, fine: 80, props: 1, cars: 50, life: 1, cover: true, cones: true, photos: PHOTOS.ultra, crowd: { cars: 30, people: 40 }, police: 5, people: { color: 1024, relief: 512 } },
};

/**
 * Shown beside the single settings: what each value costs the graphics chip against the cheapest one. Measured
 * with `singleCosts()` in tests/gpu-cost.js: Low under 0.7 ms, Medium up to 1.5, High above. Figures: docs/performance.md.
 */
export const SINGLE_COST = {
  resolution: { low: 'Low', medium: 'Medium', high: 'High' },
  shadows: { low: 'Low', medium: 'Medium', high: 'High', ultra: 'High' },
  reflections: { low: 'Low', medium: 'Low', high: 'Low' },
  distance: { low: 'Low', medium: 'Low', high: 'Low' },
  life: { low: 'Low', medium: 'Low', high: 'Low' },
  textures: { off: 'None', low: 'Low', medium: 'Low', high: 'Low', ultra: 'Low' },
  crowd: { off: 'None', few: 'Low', low: 'Low', medium: 'Medium', high: 'Medium' },
  edges: { off: 'Low', on: 'High' },
  effects: { off: 'Low', on: 'Medium' },
  blur: { off: 'None', soft: 'Low', strong: 'Low' },
};

/**
 * Ultra's passes. shade: contact shade within `radius` metres, gone at `far` metres, drawn at `scale`
 * of the picture's size. mirror: reflections of what is on screen up to `reach` metres from the
 * surface; they fade out over `edge` of the picture's width and height; at night they
 * show at most `nightMost` of each colour.
 * bloom: glow around light above `threshold`, at dusk and night only, worked out at `scale` of the picture's width.
 * samples: samples a pixel, for smooth edges. shafts: sunlight past roofs and trees, looked for up to `reach` of the way to the sun on
 * screen, brightest where the weather's haze passes from the first value of `haze` to the second.
 */
export const ULTRA = {
  samples: 4,
  shafts: { samples: 24, scale: 0.5, reach: 0.75, strength: 0.32, haze: [0.05, 0.5] },
  shade: { radius: 0.8, samples: 16, scale: 0.5, far: 150 },
  mirror: { reach: 50, steps: 56, scale: 0.5, edge: 0.16, nightMost: 0.5 },
  bloom: { strength: 0.5, threshold: [0.5, 1.3], scale: 0.25, most: 3 },
};

/**
 * Lights mirrored in a wet road, see world/wet-streaks.js. range: metres to the last one. sizes: half their width in metres. long: how many
 * times nearer than its mirrored place a streak ends. near: metres after which the list of what is close is made again. ease: of it a frame that
 * comes or goes when a house gets in the way. window.open: as in the shader of the walls, where that share of the shops is dark.
 */
export const WET_STREAKS = {
  range: 66, long: 2.6, near: 6, ease: 0.08, most: 160,
  sizes: { lamp: 0.16, signal: 0.14, sign: 0.34, car: 0.13 },
  powers: { lamp: 0.5, signal: 0.6, sign: 0.9, car: 0.7, window: 0.16 },
  window: { height: 1.6, share: 0.38, open: 0.22, color: [1, 0.66, 0.3] },
};

/**
 * The time of day, in minutes after midnight. start: where a new player begins. standard: the light of ATMOSPHERE, for
 * benchmarks. step: minutes the shown time moves by. refresh: seconds between changes of the light.
 */
export const DAY = { start: WORLD.day.start, standard: 962, step: 5, refresh: 0.25 };

/**
 * Weather, see core/weather.js. Of each kind: gloom takes the sun away and greys the sky, bright does the opposite,
 * haze shortens the view, and it lasts so many hours of the game. cover: clouds. next: what may follow, and how likely.
 * Seconds: change from one kind to the next, wetting and drying of the ground, and between two flashes, which are kept far
 * apart for people who cannot bear flicker.
 */
export const WEATHER = {
  kinds: {
    cloudy: { cover: 0.53, gloom: 0, bright: 0, haze: 0, rain: 0, storm: 0, hours: [4, 8] },
    clear: { cover: 0.22, gloom: 0, bright: 1, haze: 0, rain: 0, storm: 0, hours: [4, 9] },
    rain: { cover: 0.92, gloom: 0.75, bright: 0, haze: 0.3, rain: 0.65, storm: 0, hours: [3, 6] },
    storm: { cover: 1, gloom: 1, bright: 0, haze: 0.42, rain: 1, storm: 1, hours: [2, 4] },
    fog: { cover: 0.7, gloom: 0.6, bright: 0, haze: 1, rain: 0, storm: 0, hours: [2, 4] },
  },
  next: WORLD.weather.next,
  change: 45, wetting: 40, drying: 150,
  // thunder: seconds until it is heard, near and far, and how strong it is then.
  lightning: { every: [9, 28], fades: 0.5, thunder: { delay: [0.6, 5.5], strength: [1, 0.12] } },
  // Drops drawn at once by level of street life; area: metres around the camera that they fill.
  // splash: how many land at once around the camera, within `span` metres; lasts: seconds; size: metres.
  rain: {
    most: 2600, least: 500, area: [26, 16, 26], speed: 11.5, slant: 0.16, length: 0.42,
    splash: { most: 700, span: 22, lasts: 0.32, size: 0.13 },
  },
};

/**
 * What keeps the rain off, seen from above, see world/cover.js. size: pixels a side for `span` metres; drawn again every
 * `step` metres; top, bottom: heights between which it looks.
 */
export const COVER = { size: 256, span: 72, step: 10, top: 60, bottom: -4 };

/**
 * Everything small that flies, see world/particles.js. most: alive at once on the highest level. Of each kind: its shape
 * (puff, streak, flat, glow), size in metres at the start and at the end, life in seconds, falls: m/s2 downwards, air:
 * how soon the air stops it, per second.
 */
export const PARTICLES = {
  most: 1200,
  kinds: {
    spray: { shape: 'puff', color: 0xaeb6ba, size: [0.2, 1.3], life: [0.5, 1], strength: 0.26, falls: 4, air: 2.2 },
    smoke: { shape: 'puff', color: 0xb9b9b6, size: [0.35, 2.4], life: [0.9, 1.9], strength: 0.3, falls: -0.5, air: 1.6 },
    dust: { shape: 'puff', color: 0xa8987a, size: [0.4, 2.8], life: [0.9, 2.1], strength: 0.75, falls: 0.3, air: 1.5 },
    mist: { shape: 'puff', color: 0xb4bbbe, size: [4, 7], life: [6, 10], strength: 0.16, falls: 0, air: 0.05 },
    water: { shape: 'puff', color: 0xb9c4c9, size: [0.22, 1.3], life: [1, 1.7], strength: 0.8, falls: 9.8, air: 0.35 },
    jet: { shape: 'puff', color: 0xc3ced3, size: [0.13, 0.75], life: [0.95, 1.15], strength: 0.75, falls: 9.8, air: 0.02 },
    flame: { shape: 'glow', color: 0xff8a30, size: [0.42, 0.12], life: [0.25, 0.55], strength: 0.85, falls: -2, air: 1.5 },
    soot: { shape: 'puff', color: 0x4c4a48, size: [0.3, 2.2], life: [1.2, 2.4], strength: 0.6, falls: -0.9, air: 1.2 },
    spark: { shape: 'glow', color: 0xffb45a, size: [0.05, 0.02], life: [0.2, 0.6], strength: 1, falls: 9.8, air: 0.9 },
    glass: { shape: 'flat', color: 0xb8c6ca, size: [0.05, 0.05], life: [0.6, 1.4], strength: 0.9, falls: 9.8, air: 0.6 },
    leaf: { shape: 'flat', color: 0x7a5a2c, size: [0.1, 0.1], life: [4, 7], strength: 1, falls: 1.1, air: 0.7 },
    paper: { shape: 'flat', color: 0xb6b2a6, size: [0.2, 0.2], life: [5, 8], strength: 1, falls: 0.9, air: 0.6 },
  },
};

/**
 * What crashes leave on a car, see vehicles/damage.js. Looks only: it drives as before. from, to: speed in m/s lost in one
 * physics step, from a first dent to the worst. apart: seconds within which it is still the same crash. cars: how many can have dents
 * at once. dent: metres, for the lightest and the hardest hit; most: however often; edge: longest edge of a face that can bend.
 * glass, bumper, smoke.from: sum of the hits on one side. sparks.each: for every m/s lost.
 */
export const DAMAGE = {
  from: 1.6, to: 11, apart: 0.35, cars: 6,
  dent: { reach: [0.5, 1.15], deep: [0.05, 0.34], most: 0.4, edge: { paint: 0.17, trim: 0.3, glass: 0.4 } },
  glass: { ends: { cracks: 0.45, breaks: 0.95 }, sides: { cracks: 0.3, breaks: 0.65 } },
  lamp: { one: 0.22, both: 0.7, left: 0.35 }, bumper: { from: 0.6, drop: 0.17 }, shards: 26, dust: 7,
  sparks: { pace: 4, lost: 0.25, each: 3, most: 16 },
  smoke: { from: 0.8, every: 0.05, seen: 70 },
};

/** Water from a broken hydrant, see world/water-jets.js. every: seconds between two drops, up: m/s, fades: seconds at the end, hiss: between two sounds. */
export const HYDRANT = { most: 3, seconds: 45, fades: 12, every: 0.018, up: 9.5, seen: 90, hiss: 1.5 };

/** Vibration of a gamepad: from which impulse, speed in m/s or damage it is felt, and where it is strongest. */
export const RUMBLE = {
  crash: { from: 1200, to: 14000, ms: 320 }, prop: { from: 1.5, to: 18, ms: 140 }, fall: { from: 5, to: 60, ms: 260 },
};

/** Small activities, see activities/side-runs.js. Metres; slow: m/s below which a parcel counts as delivered. shown: seconds the result stays, tidyEvery: between two tries to put back what somebody stood on. */
export const RUNS = {
  startReach: 7, shown: 12, tidyEvery: 0.5,
  produce: { slow: 3 },
  delivery: { stops: 4, apart: 110, radius: 8, slow: 3 },
  smash: { seconds: 60 },
  // slip in degrees, pace in m/s; worth: points for a degree at 1 m/s in a second. keep: seconds a slide may rest and go on.
  drift: { seconds: 60, least: 8, most: 80, pace: 5, worth: 1, keep: 0.8, small: 60, crash: 3000 },
  // far: metres from the yard to the car. free: metres without another parked car at one end of it, for the truck.
  tow: { far: [150, 420], free: 11, choices: 3, radius: 9, slow: 1.5, ring: 3.4, deep: 1.2 },
  taxi: { rides: 3, apart: 130, slow: 1, kerb: 1.3, stays: 4 },
  bay: { radius: 13 },
  ferry: { radius: 12, slow: 1.6 },
  cargo: { ring: 9 },
  clear: 32, // metres between two starts
};

/**
 * Motion blur on ultra, see render/last-pass.js. shutter: share of a frame at 60 fps that the picture is open. most: of the
 * picture's height a point may smear. jump: metres and radians in one frame from which it was a cut and not a movement.
 */
export const MOTION_BLUR = { samples: 7, shutter: { off: 0, soft: 0.45, strong: 1 }, most: 0.045, jump: { metres: 2.5, turn: 0.35 } };

/**
 * Tin boats to find, see activities/finds.js. behind: the props they are hidden behind, beside: metres from their middle.
 * parts: how many in each part of the city. take: metres from which somebody on foot picks one up.
 */
export const FINDS = {
  behind: ['tree', 'dumpster', 'bin', 'barrel', 'scrap', 'crate', 'cableDrum', 'rubble', 'bush', 'bench', 'scrub', 'pallet'],
  parts: { north: 3, south: 3, water: 2, waste: 2 },
  beside: 1.35, clear: 0.7, offRoad: 1.4, apart: 85, reach: 460, take: 1.3, seen: 70,
};
/** Things to photograph. type: of the location. height, near and far in metres; slack: how far its own walls may stand in front. */
export const PHOTO_TASKS = {
  clock: { type: 'clock', height: 7, near: 8, far: 90, slack: 6 },
  tower: { type: 'tower', height: 45, near: 40, far: 420, slack: 45 },
  docks: { type: 'docks', height: 6, near: 15, far: 260, slack: 40 },
  factory: { type: 'factory', height: 7, near: 15, far: 160, slack: 25 },
  gull: { near: 0.5, far: 9 },
};

/** Speed traps, see activities/speed-traps.js. Metres; straight: how much a street may bend. least: km/h that are worth a word. standard: seconds of standard driving before one counts. */
export const TRAPS = { apart: 190, street: 90, straight: 0.05, across: 1.5, kerb: 0.7, least: 40, flash: 0.25, seen: 160, standard: 10 };

/** Leaves, paper and mist, see world/drift.js. wind in m/s, toward: its direction. every: seconds between two, away: metres. */
export const DRIFT = {
  wind: 2.6, toward: [0.86, 0.51],
  litter: { every: [1.2, 4], away: [5, 26], tree: 14 },
  mist: { every: 0.3, away: [9, 34] },
};

/**
 * Spray, smoke and dust behind the wheels of the car being driven, see vehicles/tyre-effects.js. slip in degrees and paces in
 * m/s: where it begins and where it is strongest. rate: particles a second for each wheel. carried: share of the car's
 * speed they keep, up: m/s.
 */
export const TYRE_EFFECTS = {
  slip: [11, 30], slidePace: [3, 10], sprayPace: [6, 28], dustPace: [5, 24],
  rate: { spray: 34, smoke: 26, dust: 20 },
  spray: { carried: 0.45, up: 1.5 }, smoke: { carried: 0.25, up: 0.6 }, dust: { carried: 0.2, up: 0.9 },
};

/**
 * Light that shows in fog and rain, see world/lamp-cones.js. most: lamps near the camera, up to `seen` metres away, looked for
 * again every `step` metres. width: of the cone at the ground, as a share of the lamp's height. beam: the headlamps, in metres.
 */
export const LAMP_CONES = {
  most: 36, seen: 95, step: 8, width: 0.62, strength: 0.34,
  beam: { apart: 0.62, width: 2.3, length: 17, strength: 0.13 },
};

/**
 * Neon signs, see world/neon.js. Metres: letter by letter below each other, tube: half its width. out, height: from the wall and
 * above the ground to the middle, beside: next to the shop's door. share: of the buildings with a bar, a diner or the like.
 * glow, strength: width and brightness of the light around it.
 */
export const NEON = {
  letter: { width: 0.3, height: 0.36, apart: 0.46 }, tube: 0.022, out: -1.05, height: 4.9, beside: 1.7,
  board: 0x1b1d20, share: 0.55, strength: 0.32, colors: [0xff3b3f, 0x35c8ff, 0xffa02e, 0x4dff9a, 0xff5bd0], glow: 3.4,
};

/** Beside the roads outside the city, drawn on level ground without a step: metres of kerb and of pavement, and the depth of the yards behind the fences. */
export const VERGE = { kerb: 0.24, pavement: 2.3, yard: 41 };

/**
 * Light at night, see world/city-lights.js. The picture of the ground has `size` pixels for `span` metres and is drawn
 * again every `step` metres. Lamps glow up to `seen` metres away, at most `glows` of them.
 * lamp: head above and beside its foot, light on the ground out to `radius`, what wet ground mirrors of it, what fog
 * and rain show of it, and the glow's colour and width.
 * beam: the player's headlamps. lift: how much light on the ground also reaches walls and people.
 */
export const CITY_LIGHTS = {
  size: 256, span: 512, step: 24, seen: 540, glows: 1000, carGlows: 220,
  lamp: { height: 6.8, arm: 2, radius: 17, spread: 3.8, color: [1, 0.6, 0.25], light: [4.2, 2.3, 0.97], mirror: [2.1, 1.14, 0.48], air: [1.25, 0.72, 0.33], glow: 2.6 },
  // A lamp over the front door of a home: radius of its light and how strong it is, metres within which its glow shows.
  door: { height: 2.62, out: 0.5, radius: 7, strength: 0.8, light: [2.6, 1.5, 0.66], color: [0.62, 0.4, 0.19], glow: 0.8, seen: 170 },
  // Glows of cars: colour, and width in metres. carGlows: at most so many at once.
  car: {
    head: { color: [1, 0.94, 0.8], glow: 1.1 }, tail: { color: [0.5, 0.03, 0.02], glow: 0.5 },
    brake: { color: [1.3, 0.1, 0.05], glow: 0.9 }, reverse: { color: [0.8, 0.8, 0.75], glow: 0.55 }, turn: { color: [1.2, 0.5, 0.06], glow: 0.6 },
  },
  beam: { reach: 70, light: [2.3, 2.12, 1.75], down: 0.05 },
};

/** The sky. Pass changes to `atmosphere.set()`; light, clouds, haze and reflections all follow. */
export const ATMOSPHERE = WORLD.sky;

/**
 * Cars on the move, see traffic/traffic.js. most: made when the game loads. reach: metres round the player they keep to. body: metres
 * within which they have a body, and the distance at which they lose it again. think: steps between two decisions of one car.
 * busy: share of the cars out at each hour, from midnight; the values between are blended. close: never closer than this when they come or go. called: metres within which police cars come that are called.
 */
export const TRAFFIC = {
  most: 30, reach: 190, body: [68, 80], think: 6, close: 45, called: 150,
  busy: [0.22, 0.14, 0.1, 0.1, 0.14, 0.3, 0.6, 0.95, 1, 0.8, 0.65, 0.68, 0.78, 0.74, 0.7, 0.8, 0.95, 1, 0.92, 0.72, 0.58, 0.5, 0.4, 0.3],
  park: { share: 0.3, seconds: [20, 75] },
  horn: { least: 5, seconds: [0.25, 0.9] },
  // People at the wheel are drawn to `reach` metres; light on the road ahead of the headlamps, in metres.
  figure: { reach: 45 },
  pool: { width: 7, length: 17, light: [0.34, 0.31, 0.25], reach: 150 },
};

/**
 * People in the street, see walkers/walkers.js. most: at once; spare: kept back for drivers and passengers who are pulled out. reach: metres round the player they live in; seen: metres
 * from which they are drawn. think: steps between two decisions of one person. solid: metres within which the player bumps into them.
 * busy: share of them out at each hour, from midnight. rain: share that stays out in heavy rain, umbrella: how many of those carry one.
 * pace: m/s of a walk. keep: metres left to others. stay: seconds at each kind of place.
 */
export const CROWD = {
  most: 40, spare: 4, reach: 92, seen: 110, think: 8, solid: 14, solids: 8, close: 22,
  stop: { room: 0.45, brake: 10 }, // on a crossing beside a passing car: metres kept to it, m/s2
  busy: [0.12, 0.08, 0.05, 0.05, 0.08, 0.18, 0.42, 0.8, 0.95, 0.75, 0.7, 0.85, 1, 0.95, 0.8, 0.8, 0.9, 1, 0.95, 0.8, 0.62, 0.48, 0.34, 0.2],
  rain: 0.55, umbrella: 0.75, wetLeast: 0.12,
  pace: [1.15, 1.65], hurry: 1.25, keep: 0.38, turn: 5.5,
  // What each kind of person likes, times the wish for a place; pace times the pace, phone: times a minute they stop and look at it.
  roles: {
    worker: { pace: 1.12, phone: 0.35, stop: 1.6, window: 0.4, bench: 0.6 },
    shopper: { pace: 0.95, phone: 0.15, window: 1.7, stall: 1.6, stop: 0.6 },
    stroller: { pace: 0.86, phone: 0.1, bench: 1.8, table: 1.2, stall: 1.2, stop: 0.3 },
    regular: { pace: 1, phone: 0.25, table: 1.8, window: 0.8 },
  },
  beside: { share: 0.5, reach: 22 }, // of those who appear, the share on pavements this near to the player
  pairs: 0.3, height: [0.95, 1.05],
  stay: { window: [7, 20], bench: [25, 90], table: [30, 100], stall: [8, 25], stop: [20, 70], talk: [15, 45], phone: [6, 18] },
};

/**
 * What people do about what happens, see walkers/reactions.js. reach: metres within which something is noticed. delay: seconds before anybody answers.
 * memory: how wary one of these makes, 1 at most; forget: seconds until that is gone. crash: smallest blow that turns heads.
 * fall: most people on the ground at once; least and push in m/s; lies, sits, hurt in seconds. player: a car of the traffic hits from this speed, health for each m/s above it.
 */
export const REACT = {
  reach: { horn: 16, near: 9, reckless: 13, crash: 34, theft: 24, hit: 34 },
  delay: [0.15, 0.6],
  memory: { horn: 0.05, near: 0.4, reckless: 0.2, crash: 0.25, theft: 0.35, hit: 0.5 },
  forget: 150,
  crash: 2500,
  call: { seconds: [12, 12] }, // ended by police/witnesses.js before that
  look: { seconds: [1.5, 4] }, back: { seconds: [1.6, 3] }, shout: { seconds: [2, 3.5] }, film: { seconds: [7, 16] }, help: { seconds: [14, 24] }, treat: { seconds: [18, 24], room: 0.7, speed: 1.7 },
  flee: { seconds: [7, 13], speed: 4.4 },
  dodge: { seconds: 0.7, speed: 4.2 },
  // room: metres round a car that count as touching; speed: m/s somebody is pushed aside at; apart: seconds until it can touch the same person again.
  touch: { room: 0.18, speed: 2.2, apart: 1 },
  fall: { most: 4, seconds: 0.7, least: 2.4, push: 7, lies: [2, 5], sits: [2, 6], hurt: 60 },
  player: { least: 2.5, each: 6 },
};

/**
 * Earning and owning, see owning/ledger.js. places: cars the player can keep, more: what each further place costs, in this order. giveUp: share of the price that is paid back. repair: shares of the price of the car, for each full dent, lamp and so on, least dollars and most share in all; paint: a colour. arrest: what it costs, a share of the money within limits. start: money for who asks for it in the settings, once. left: a car goes home by itself once the player has been further off than `far` metres for that long.
 * reward: money for the first finish of each kind; race for each course, trap for each speed trap, boat and photo for each one found. best: share of it for a new best,
 * again: for any other finish. fade: what every payment of a kind leaves for the next of it on the same day; least: never less than this for a finish. cities: in how many cities a
 * first finish of a kind counts as one. shown: seconds the money stays on the screen after a change.
 * enough: the least result that is paid at all, where the clock alone ends it.
 * price: of the papers for each car; towed: share of it for a car that comes on the hook. look: seconds between two looks at what happened to a car.
 * save: how much of it is kept. most: money; fold: hours after which the totals of a visit are added up; visits, folded, gone, claims: most entries of each; cars: more than `places`,
 * because a save may hold more than there is room for, and what was paid for stays. deals: payments remembered for `recent` seconds, to find those of two tabs that do not fit together;
 * settle: milliseconds until every tab has seen what another one wrote, with locks and without; rounds: how often it is written and read again.
 */
export const OWNING = {
  places: 4, more: [500, 700, 1000, 1400],
  reward: { race: { loop: 380, short: 180, harbour: 320, ring: 450, isle: 420 }, produce: 310, bay: 300, ferry: 330, cargo: 360, delivery: 250, smash: 180, drift: 220, tow: 380, taxi: 280, trap: 80, boat: 120, photo: 130 },
  best: 0.7, again: 0.5, fade: 0.92, least: 10, cities: 3, shown: 5, enough: { smash: 8, drift: 300 },
  price: { saloon: 750, offroader: 1700, coupe: 3000, towtruck: 2100, rear: 3300, estate: 3600, wedge: 6500, firetruck: 2600, icecream: 1700, sweeper: 1200, roadster: 4200, hauler: 1900, buggy: 1100, bike: 1400 }, towed: 0.7, giveUp: 0.4, look: 2, notice: 0.25, left: { far: 200, seconds: 300 },
  repair: { dent: 0.04, lamp: 0.01, engine: 0.06, steering: 0.03, tyre: 0.02, least: 10, most: 0.25 }, paint: { saloon: 90, offroader: 120, coupe: 150, towtruck: 150, rear: 150, estate: 160, wedge: 200, firetruck: 180, icecream: 110, sweeper: 110, roadster: 150, hauler: 130, buggy: 70, bike: 60 },
  arrest: { share: 0.05, least: 20, most: 250 }, start: 1000,
  save: { most: 1e9, fold: 48, visits: 40, folded: 40, cars: 24, gone: 20, claims: 1000, deals: 20, recent: 10, settle: [40, 120], rounds: 2 },
};

/** Falling off a motorbike: above: metres over it where the fall begins; hurt: health a crash must cost to throw the rider off, most: health it costs at most; share: of the speed the rider keeps, fastest: m/s, up: m/s;
 * drag: how quickly somebody slides to a stop; lies, rises: seconds; over: seconds lying on its side with somebody on it, tips: radians/s with which the bike falls over. */
export const THROWN = { above: 1, hurt: 5, most: 45, share: 0.6, fastest: 9, up: 2.6, drag: 1.8, falls: 0.4, lies: 0.7, rises: 0.9, over: 0.6, tips: 7 };

/** Deeds that open the papers of a special, see owning/deeds.js: what each pays, once. */
export const DEEDS = { reward: 200 };

/**
 * Burning bins and the water of the fire engine, see vehicles/fire-engine.js. count: in a city, apart: metres between them, beside: at most this far from a kerb; seconds: of water until one is out; again: seconds
 * until it burns again, out of sight; seen: metres; every: seconds between two flames; jet: m/s ahead and up, and how it falls; drops: in a step; wide: metres it covers where it
 * comes down; push: m/s it gives light things, and people. hiss: seconds between two sounds.
 */
export const FIRES = {
  count: 9, apart: 110, beside: 3.5, seconds: 2.2, again: 240, seen: 130, every: 0.05, hiss: 0.45,
  jet: { ahead: 16, up: 3.4, falls: 9.8 }, drops: 2, wide: 2.2, push: { things: 2.6, people: 0.9 },
};

/**
 * The chime of the ice cream van, see vehicles/ice-cream-van.js. tune: beats and note of each stroke, notes as in CHIME.notes (Hz); beat: seconds; every: seconds until it begins again.
 * reach: metres it draws people from; slow: m/s the van may still roll; close: metres from its side where somebody is served; takes: seconds; look: seconds between two looks round it;
 * left: metres its driver may walk away.
 */
export const CHIME = {
  notes: { g: 784, a: 880, c: 1047, d: 1175, e: 1319, f: 1397, g2: 1568, a2: 1760 },
  tune: [[0, 'c'], [1, 'e'], [1.5, 'd'], [2, 'g'], [3, 'a'], [3.5, 'c'], [4, 'e'], [5, 'd'], [6, 'f'], [6.5, 'e'], [7, 'a2'], [8, 'g2'], [9, 'e'], [9.5, 'c'], [10, 'd'], [10.5, 'a'], [11, 'c']],
  beat: 0.36, every: 8, reach: 28, slow: 0.6, close: 2.4, takes: 2, look: 0.25, left: 30,
};

/** Jumps of the scrap buggy: kick: m/s its springs throw it up with, rest: seconds until they can again, calm: share of its turning that is left after a second in the air; seconds in the air and metres until one is told, metres until it is a long one; upright: 1 is level. */
export const JUMPS = { kick: 7.6, rest: 1.2, calm: 0.12, seconds: 0.35, told: 5, long: 20, upright: 0.4 };

/** The brushes of the street sweeper, see vehicles/street-sweeper.js. every: seconds between two drops; hum: between two sounds; step: metres between two wet marks; fast: km/h at which they still clean; square: metres of a piece of street; stretch: new pieces for one that counts. */
export const SWEEPER = { every: 0.06, hum: 0.4, step: 0.9, fast: 40, square: 6, stretch: 8 };

/**
 * Small goals, see owning/goals.js. speed in km/h, drift in points, level in badges; photos and boats: how many a city has. shown: seconds a message about one stays.
 * quiet: seconds without anything to do until one is suggested, at most `hints` in a visit.
 */
export const GOALS = {
  speed: 120, drift: 3000, level: 3, photos: 5, boats: 10, shown: 6, quiet: 150, hints: 4,
  reward: { race: 100, papers: 100, boat: 50, taxi: 100, speed: 100, escape: 100, tow: 100, paint: 50, drift: 150, photos: 200, towed: 150, courses: 200, wanted: 250, boats: 300, full: 300 },
};

/** What is drawn on this layer of Three.js is seen in the garage; the city is on layer 0. Cars, the player and the daylight are on both. */
export const INDOORS = 1;

/**
 * The garage, see owning/garage.js. A car is taken in within `kerb` metres of the street in front of the shop or `wall` metres of its sign, once it has stood for `seconds` slower than `still` m/s;
 * somebody on foot within `door` metres of the sign. dark: seconds until the room or the street is there. near: metres within which something in the room can be used.
 * below: metres under the street, further than any look down from it. sky: the light in the room, on top of that of noon.
 */
export const GARAGE = {
  kerb: 12, wall: 9, seconds: 1.5, still: 0.4, door: 3.2, dark: 0.35, near: 1.7, below: 90,
  room: { width: 22, depth: 16, height: 4.4, more: 14.8 }, // more: metres it goes on to the left, for the places that have to be bought
  sky: { sunElevation: 74, sunAzimuth: 215, sunIntensity: 0.9, haze: 0 },
};

/**
 * The police, see police/police.js. levels: points from which each level counts. crimes: points of each, and the least level it brings.
 * lost: seconds without a view until a chase becomes a search; search: seconds a search lasts, by level; cool: seconds for each level to fall.
 */
export const POLICE = {
  levels: [1, 3, 6, 10, 15],
  crimes: {
    theft: { points: 1, least: 1 },
    ramming: { points: 1, least: 1 },
    person: { points: 2, least: 1 },
    police: { points: 2, least: 2 },
  },
  // Who saw it. reach: metres; asked: of the nearest people, how many may have seen it; notice: seconds until somebody takes out a phone; phone: seconds a call takes;
  // same: seconds in which the same thing with the same car or person is one crime; ram, blow: smallest m/s and push that count; patrol: metres a police car sees.
  witness: { reach: 32, asked: 6, notice: 1.4, phone: [5, 8], same: 6, ram: 3, blow: 168, patrol: 60 },
  cars: 5, // of the police, made when the game loads
  calm: 2, // of them on patrol while nothing is wrong, in place of other cars
  // Roof lights: seconds each of the two is on, so at most two changes a second; edge: seconds a change takes. Steady with the calm setting.
  lights: { on: 0.6, edge: 0.18, glow: 1.5, colors: [[1.2, 0.55, 0.08], [0.2, 0.75, 1.1]], steady: 0.55 },
  /**
   * Cars after the player, see police/chase.js. cars: by level. sight: metres an officer sees; change: seconds after which a new car is not known any more; face: metres within which they know somebody in another car or on foot. near: metres within
   * which they follow by eye. kerb: metres beside a street that still count as on it; beside: that they drive along for. crumb, crumbs: metres between places of the trail, and how many. look, route, blind, stuck, out: seconds
   * between two looks, between two routes, without a way until back to the streets, against something, and out of the chase after a crash. lose: metres at which one gives up; idle: seconds that one stands before another comes; pavement: m/s beside the street; fresh: seconds between two cars that are called in; reckon: seconds for which
   * they think that somebody went on as last seen; moved: metres until a new route is worth it; enter: m/s at the last known place; there: metres
   * at which it is reached. keep: metres kept at level 1. eager: m/s for each
   * metre left. boxed: m/s below which they get in front. bump: m/s faster than the player at most when they touch. room: metres beside people and cars. grip: m/s² in bends. still: part of
   * the sight that is left for somebody who hides: who does not move while they search.
   */
  chase: {
    cars: [0, 1, 2, 3, 4, 5], sight: 90, change: 1.2, face: { car: 14, foot: 30 }, near: 60, kerb: 1.5, beside: 16, crumb: 4, crumbs: 60, look: 0.2, route: 2, blind: 1.4, stuck: 1.6, tries: 3, out: 12, lose: 170, idle: 7, pavement: 6, fresh: 4, reckon: 8, moved: 18, enter: 11, there: 12,
    keep: 9, eager: 0.55, boxed: 9, bump: 2.5, room: { person: 1.2, car: 0.35 }, grip: 7, still: 0.4,
  },
  /**
   * Two cars across a street ahead of the player, see police/roadblock.js. level: from which on; every: seconds between two; ahead: metres before the place where the player was last seen;
   * cone: how straight ahead; stays: seconds; past: metres behind the player at which it is over; apart: metres between the two; tries: places looked at each time.
   */
  block: { level: 4, every: 18, ahead: [85, 175], cone: 0.75, stays: 28, past: 40, apart: 5.4, tries: 14 },
  lost: 4,
  search: [25, 35, 45, 60, 75], // seconds, by level; they pass twice as fast for a player outside the area
  area: { from: [90, 110, 130, 150, 170], least: 0.4 }, // metres round the last known place where they look, by level, and the part of it that is left at the end
  /**
   * Caught, see police/arrest.js. seconds: standing still with the police beside; near: metres to their car; still: m/s that count as standing; out: seconds after which an officer gets out,
   * walk, back: their m/s to the player and to the car; reach: metres they keep. place: where the player stands afterwards, kerb: metres from the kerb there.
   */
  arrest: { seconds: 3, near: 14, still: 0.6, out: 0.4, walk: 3.4, back: 3.8, reach: 1.5, place: 'tower', kerb: 1.8 },
  /**
   * The police near people, on the pavement too, see `care` in police/chase.js. slow: m/s beside somebody; room: metres beside the car that count as near, kerb: the same for whoever calmly walks along the pavement, wild: more for whoever runs or jumps; turn: m/s² with which it may turn to somebody, may: m/s past those it could still turn to; brake: m/s² they reckon with; reach: metres looked at;
   * hear: metres at which people wait at the kerb for a siren; jump: seconds before it reaches them that they jump aside, across: metres beside the car within which they do.
   */
  care: { slow: 4, kerb: 0.5, room: 1.4, wild: 1.6, turn: 7, may: 10, brake: 6, reach: 48, hear: 45, jump: 1.6, across: 1 },
  /**
   * On foot beside the street, see police/foot.js. most: officers out at once, from level 3, else one; beside: metres from the street from which on a car may not get near enough; after: seconds without a car near; call: metres
   * to a car that stops for it, leash: and how far they go from it at most; jog, walk, aside: m/s, near: metres from which they walk; reach: metres they keep;
   * hold: metres within which somebody who stands still is caught, looks: seconds at the place where they saw the player last; stuck: seconds without getting on; longest: seconds out.
   */
  foot: { most: 2, beside: 5, after: 2, call: 45, leash: 95, jog: 4.4, walk: 2.6, aside: 5, near: 7, reach: { foot: 1.4, car: 2 }, hold: { foot: 2.6, car: 3.6 }, looks: 5, stuck: 6, longest: 120 },
  respray: { reach: 15, seconds: 2.5 }, // metres from the auto parts shop, and how long the car has to stand there
  cool: 12,
  advice: { seconds: 6, read: 5 }, // how long a message about the police stays, and after how many seconds it counts as read
};
