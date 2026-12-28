/** Tuning constants shared across modules. Car handling lives in vehicles/handling.js. */

/** Shown in the menu. Raise it with each release, then run tools/stamp.py. */
export const GAME_VERSION = '0.1.3';

export const FIXED_DT = 1 / 60;
export const MAX_STEPS_PER_FRAME = 5;
export const GRAVITY = 18; // heavier than real life: jumps and cars feel less floaty

export const CHUNK_SIZE = 128;
export const CHUNK_MIN = -5; // chunk indices, inclusive
export const CHUNK_MAX = 4;

export const SEA_LEVEL = -0.75;
export const PAVEMENT_HEIGHT = 0.15;
export const DECK_HEIGHT = 0.04; // boardwalk and docks
export const PLAY_LIMIT = 500; // invisible wall behind the ridge, metres from centre

export const SAFETY = {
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
  healDelay: 8, // seconds without damage
  healRate: 4, // per second
  healsTo: 0.5, // share of the full bar
  crash: { safe: 35 / 3.6, fatal: 135 / 3.6, steps: 6 }, // speed lost within that many physics steps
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
  minGap: 60, // metres between checkpoints
  maxGap: 170,
  countdown: 3,
  startReach: 9, // metres from the start marker
};

/** Minimap and city map. */
export const MAP = {
  extent: 520, // metres from the centre to the edge of the drawing
  pixelsPerMetre: 2,
  footScale: 1.05, // minimap pixels per metre
  carScale: 0.62,
  minZoom: 0.6,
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

export const CAMERA = {
  fov: 68,
  near: 0.12,
  far: 1400,
  mouseSensitivity: 0.0022,
  probeRadius: 0.28,
  foot: { distance: 4.2, height: 0.75, shoulder: 0.35 },
  car: { distance: 6.8, height: 1.5, pitch: -0.17, recentreDelay: 1.6 },
  hidePlayerBelow: 1,
};

/**
 * The same on every level. soft: metres a shadow's edge fades over to each side.
 * bias: metres toward the sun, normalBias: metres off the surface; both keep walls from shading themselves.
 */
export const SHADOWS = { soft: 0.15, bias: 0.2632, normalBias: 0.1 };

const SHADOW_AREA = { reach: 56, ahead: 34, cars: 115, trees: false };

/**
 * pixelRatio, fullPixels: see core/pixel-ratio.js.
 * shaderDetail: 2 rooms behind windows, 1 blinds and reflections, 0 cheapest.
 * near / mid: metres within which street-level and rooftop detail exists.
 * fine: metres to bars and rungs too thin to see from further away.
 * props: scales how far small props are drawn. cars: metres to full-detail cars.
 * shadow: one square map, null for none. size: pixels a side. reach: metres from its centre to its
 * edge. ahead: metres its centre lies in front of the player. cars: metres to the last car that casts
 * a shadow. trees: distant trees cast one too.
 * frameLimit: frames per second until the player picks a limit; without it, the screen's own rate.
 */
export const QUALITY = {
  low: { pixelRatio: 0.8, shadow: null, viewDistance: 260, shaderDetail: 0, near: 25, mid: 70, fine: 20, props: 0.55, cars: 18 },
  medium: { pixelRatio: 1.25, fullPixels: 1920 * 1080, shadow: { size: 768, ...SHADOW_AREA }, viewDistance: 380, shaderDetail: 1, near: 45, mid: 120, fine: 40, props: 0.8, cars: 32 },
  high: { pixelRatio: 1.5, shadow: { size: 1536, ...SHADOW_AREA }, viewDistance: 540, shaderDetail: 2, near: 60, mid: 140, fine: 50, props: 1, cars: 50 },
  // Only when picked in the menu or the address, never by auto or F2; changing to or from it needs a reload.
  // Draws through render/last-pass.js, which smooths edges itself.
  ultra: { pixelRatio: 1.5, shadow: { size: 4096, reach: 100, ahead: 61, cars: 205, trees: true }, viewDistance: 540, lastPass: true, frameLimit: 60, shaderDetail: 2, near: 60, mid: 140, fine: 50, props: 1, cars: 50 },
};

/**
 * Ultra's passes. shade: contact shade within `radius` metres, gone at `far` metres, drawn at `scale`
 * of the picture's size. mirror: reflections of what is on screen up to `reach` metres from the
 * surface; they fade out over `edge` of the picture's width and height. bloom: glow around light above `threshold`.
 * Bloom is off until there are lamps at night (v0.1.5): in daylight it costs 1.4 ms and changes almost nothing.
 * samples: samples a pixel, for smooth edges.
 */
export const ULTRA = {
  samples: 4,
  shade: { radius: 0.8, samples: 16, scale: 0.5, far: 150 },
  mirror: { reach: 50, steps: 56, scale: 0.5, edge: 0.16 },
  bloom: { on: false, strength: 0.12, radius: 0.6, threshold: 1 },
};

/**
 * The sky. Angles in degrees: azimuth clockwise from north. Pass changes to
 * `atmosphere.set()`; light, clouds, haze and reflections all follow.
 */
export const ATMOSPHERE = {
  sunAzimuth: 232,
  sunElevation: 40,
  sunColor: 0xfff0dc,
  sunIntensity: 1.5,
  cloudCover: 0.53, // 0 clear, 1 solid
  cloudLight: 0xd0d7da,
  cloudDark: 0x677886,
  zenith: 0x6c89a6,
  horizon: 0xb9c1c5,
  ambientSky: 0xcfd8de,
  ambientGround: 0x8a857c,
  ambientIntensity: 3.4,
  daylight: 1, // scales reflections, water and unlit rooms
  // The tone curve and grade.
  exposure: 0.68,
  saturation: 1.1,
  shadows: 0.16, // higher opens dark places up
};
