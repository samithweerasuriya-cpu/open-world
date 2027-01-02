import * as THREE from 'three';
import { GeoBuilder } from '../world/geo-builder.js';
import { createSkin, lineArches, loftCabin, loftSkin, STYLES } from './car-body.js';
import { addCone, addDeck, addCage, addHopper, addPump, addRig, addScrap, addEnds, addSides, addStall, addTop, beam, BLACK, DARK } from './car-parts.js';
import { addLivery } from './car-livery.js';
import { buildBike, gripPoint } from './bike-body.js';

export { buildWheelGeometry } from './car-parts.js';

/**
 * Body dimensions in metres. The origin is the middle of the lower hull; -z is forward.
 * cabin: front and back of the base (z0, z1) and of the roof (t0, t1), and its height.
 * solid: the box the physics has for the cabin, where that is not the shape drawn. It decides how a car rolls: leave it alone.
 */
export const BODIES = {
  saloon: {
    width: 1.82, length: 4.6, hull: 0.62, clearance: 0.24,
    cabin: { z0: -0.85, z1: 1.74, t0: -0.22, t1: 1.2, height: 0.6, width: 1.68, topWidth: 1.44 },
    solid: { t0: -0.2, t1: 0.95, height: 0.6, topWidth: 1.3 },
    wheel: { radius: 0.34, width: 0.24, front: -1.42, back: 1.4, track: 0.8 },
    eye: [-0.36, 0.68, 0.12],
    colors: [0xb4b5b1, 0x74849a, 0x2b3a4c, 0x451a1e, 0x202325, 0x877e6b, 0x263a30, 0xa19f95, 0x565b61, 0x8595a6],
  },
  coupe: {
    width: 1.88, length: 4.25, hull: 0.52, clearance: 0.17,
    cabin: { z0: -0.55, z1: 1.5, t0: 0.1, t1: 1.02, height: 0.5, width: 1.64, topWidth: 1.28 },
    solid: { t0: 0.12, t1: 0.75, height: 0.5, topWidth: 1.18 },
    wheel: { radius: 0.35, width: 0.3, front: -1.35, back: 1.28, track: 0.82 },
    eye: [-0.36, 0.56, 0.42],
    colors: [0x521a1d, 0x26344a, 0x7d7460, 0x8f979d, 0x1f2123, 0x2f4550, 0x24382e, 0xb4b3ad],
  },
  offroader: {
    width: 2.02, length: 4.75, hull: 0.8, clearance: 0.42,
    cabin: { z0: -0.75, z1: 2.2, t0: -0.35, t1: 2.05, height: 0.72, width: 1.84, topWidth: 1.66 },
    wheel: { radius: 0.45, width: 0.32, front: -1.45, back: 1.45, track: 0.86 },
    eye: [-0.42, 0.86, 0.18],
    colors: [0xa3a29b, 0x746b5c, 0x25382d, 0x25292c, 0x471f1e, 0x6d787f, 0x2b3b4d, 0x7f745c],
  },
  /** Short cab, open deck, and a boom. boom: where its tip is, above the middle of the hull and from the middle of the truck. */
  towtruck: {
    width: 2.14, length: 6.2, hull: 0.8, clearance: 0.4,
    cabin: { z0: -1.45, z1: 0.35, t0: -1.02, t1: 0.24, height: 0.8, width: 1.92, topWidth: 1.74 },
    wheel: { radius: 0.46, width: 0.34, front: -2.24, back: 1.72, track: 0.88 },
    eye: [-0.46, 0.88, -0.52],
    boom: [1.4, 3.7],
    colors: [0xc4922c],
  },
};
/**
 * One in the city, on the frame of the tow truck. deck: the high body behind the cab, [front, back, height above the belt].
 * cannon: where its water leaves, from the middle of the hull. solid: that body too.
 */
BODIES.firetruck = {
  ...BODIES.towtruck,
  like: 'towtruck', width: 2.2, length: 6.4,
  boom: undefined,
  cabin: { z0: -3.0, z1: -0.92, t0: -2.84, t1: -0.97, height: 1.06, width: 2.04, topWidth: 1.86 },
  eye: [-0.46, 0.89, -2.02],
  face: 'flat', // the driver sits in front of the wheel, behind a tall windscreen
  deck: [-0.8, 3.12, 1.1],
  cannon: [0, 2.0, -0.85],
  coarse: 1.4, // so large that finer dents would cost every car room
  solid: { t0: -2.8, t1: 3.0, height: 1.0, topWidth: 1.86 },
  colors: [0x8e2420],
};
/** A tall van with a hatch to the pavement and a cone on its roof. chime: it has one. */
BODIES.icecream = {
  ...BODIES.towtruck,
  like: 'towtruck', width: 2.04, length: 5.2, clearance: 0.32, boom: undefined,
  cabin: { z0: -1.72, z1: 0.3, t0: -1.2, t1: 0.2, height: 0.94, width: 1.84, topWidth: 1.62 },
  face: 'round',
  solid: { t0: -1.1, t1: 2.5, height: 1.1, topWidth: 1.7 },
  wheel: { radius: 0.38, width: 0.26, front: -1.8, back: 1.42, track: 0.84 },
  eye: [-0.44, 0.92, -0.62],
  deck: [0.34, 2.56, 1.2], chime: true, coarse: 1.15,
  colors: [0xcfc6ae],
};
/** Short, with the cab in front and a hopper behind it. brushes: where they turn, from the middle to the side and to the front. */
BODIES.sweeper = {
  ...BODIES.towtruck,
  like: 'towtruck', width: 1.9, length: 4.3, clearance: 0.3, boom: undefined,
  cabin: { z0: -1.5, z1: -0.02, t0: -1.16, t1: -0.1, height: 0.82, width: 1.72, topWidth: 1.56 },
  solid: { t0: -1.1, t1: 1.9, height: 0.8, topWidth: 1.5 },
  wheel: { radius: 0.36, width: 0.28, front: -1.3, back: 1.3, track: 0.77 },
  eye: [-0.4, 0.88, -0.68],
  deck: [0.04, 2.08, 0.72], brushes: [0.78, -2.02],
  colors: [0xa8582a],
};
/** The harbour tractor: a narrow cab far in front, a low deck with a turning plate, and a bar at its back. rig: where the plate lies, and its height above the deck. */
BODIES.hauler = {
  ...BODIES.towtruck,
  like: 'towtruck', width: 2.3, length: 4.9, clearance: 0.35, boom: undefined,
  cabin: { z0: -2.1, z1: -0.62, t0: -1.98, t1: -0.68, height: 1.26, width: 1.5, topWidth: 1.4 },
  solid: { t0: -1.96, t1: -0.7, height: 1.2, topWidth: 1.4 },
  face: 'flat',
  wheel: { radius: 0.5, width: 0.36, front: -1.5, back: 1.35, track: 0.94 },
  eye: [-0.34, 0.9, -1.2],
  hitch: [-0.1, 2.72], rig: [1.2, 0.2],
  colors: [0xc4922c],
};
/** An open cockpit with only a windscreen. */
BODIES.roadster = {
  like: 'rear', open: true, width: 1.78, length: 4.13, hull: 0.51, clearance: 0.18,
  cabin: { z0: -0.4, z1: 1.25, t0: -0.12, t1: 1, height: 0.57, width: 1.48, topWidth: 1.33 },
  wheel: { radius: 0.33, width: 0.24, front: -1.34, back: 1.29, track: 0.77 },
  eye: [-0.33, 0.57, 0.36], colors: [0x1c5143],
};
/** A scrap frame and a windscreen. */
BODIES.buggy = {
  width: 1.74, length: 3.5, hull: 0.46, clearance: 0.4, cage: true,
  cabin: { z0: -0.8, z1: 0.72, t0: -0.42, t1: 0.6, height: 0.76, width: 1.5, topWidth: 1.2 },
  wheel: { radius: 0.42, width: 0.34, front: -1.2, back: 1.15, track: 0.84 },
  eye: [-0.34, 0.71, 0.1],
  colors: [0x8a4a2a],
};
/** Two wheels: `bike` holds the height of the middle of its wheels and where the feet stand, and `cabin` is only what others ask a car for. Its wheels are pairs in one place. */
BODIES.bike = {
  width: 0.62, length: 2.1, hull: 0.5, clearance: 0.26, skid: 0.12,
  bike: { hub: -0.19, pegs: [0.2, -0.14, 0.2] },
  cabin: { z0: -1.1, z1: 0.6, t0: -0.4, t1: 0.4, height: 0.16, width: 0.3, topWidth: 0.24 },
  wheel: { radius: 0.32, width: 0.15, front: -0.72, back: 0.7, track: 0.001 },
  eye: [0, 1.13, 0.2],
  colors: [0x5a1f1f, 0x22303f, 0x24272a, 0x6d5a2e],
};
/** Small and round, the engine behind the back wheels: they stand far forward, and there is no grille. */
BODIES.rear = {
  width: 1.76, length: 3.98, hull: 0.56, clearance: 0.17,
  cabin: { z0: -0.92, z1: 1.32, t0: -0.3, t1: 0.86, height: 0.58, width: 1.58, topWidth: 1.24 },
  solid: { t0: -0.24, t1: 0.7, height: 0.54, topWidth: 1.14 },
  wheel: { radius: 0.34, width: 0.27, front: -1.2, back: 1.06, track: 0.745 },
  eye: [-0.34, 0.6, 0.16],
  colors: [0x8a4a2a, 0x3c5550, 0xb8b2a0, 0x55606a, 0x2a2d31, 0x6f7a4e, 0x7d2b2a],
};
/** Low and wide: people sit far in front, the engine lies behind them. flap: the panel at its back that stands up, [width, depth, height above the belt, z of its front edge].
 * skid: metres its solid underside lies above the drawn one, or its long nose would stop dead at every kerb. */
BODIES.wedge = {
  width: 1.98, length: 4.34, hull: 0.53, clearance: 0.12,
  cabin: { z0: -1.16, z1: 0.96, t0: -0.3, t1: 0.42, height: 0.5, width: 1.7, topWidth: 1.16 },
  solid: { t0: -0.24, t1: 0.34, height: 0.46, topWidth: 1.06 },
  wheel: { radius: 0.34, width: 0.32, front: -1.36, back: 1.28, track: 0.84 },
  eye: [-0.36, 0.51, 0.06],
  skid: 0.1,
  flap: [1.44, 0.3, 0.012, 1.74],
  colors: [0x9a6b1f, 0x3a4c5c, 0x6d2a2a, 0x2a2d31, 0xb4b1a6, 0x4a5d46],
};
/** Long, high and calm, with room for a family. hitch: where its tow bar ends, as `boom`. */
BODIES.estate = {
  width: 2.02, length: 5.08, hull: 0.82, clearance: 0.34,
  cabin: { z0: -0.92, z1: 2.36, t0: -0.3, t1: 1.86, height: 0.68, width: 1.86, topWidth: 1.6 },
  wheel: { radius: 0.43, width: 0.3, front: -1.6, back: 1.52, track: 0.86 },
  eye: [-0.42, 0.84, 0.2],
  hitch: [-0.24, 2.9],
  colors: [0x2f3b36, 0x3a3f4a, 0x8f8a7c, 0x5a2f2c, 0x24272a, 0xa9aaa5],
};
/** The police drive the saloon in their own paint: the same shape, `like` it wherever a table goes by type. bar: how far back on the roof the lights stand. */
BODIES.patrol = { ...BODIES.saloon, like: 'saloon', bar: 0.34, colors: [0xc9c4b2] };
/** What the garage paints: id -> colour, all as calm as the streets. Names: PAINT_NAMES. */
export const PAINTS = {
  ash: 0xb4b5b1, sand: 0x877e6b, rain: 0x74849a, slate: 0x565b61, soot: 0x202325, harbour: 0x2b3a4c, pine: 0x263a30, moss: 0x4c5640, oxblood: 0x521a1d, rust: 0x6e3a24, ochre: 0x9a7432, plum: 0x3d2a3a, works: 0xc4922c,
};
const without = (...ids) => Object.keys(PAINTS).filter((id) => !ids.includes(id));
/** The choice for each car of the player, ids of PAINTS. */
export const PALETTE = {
  roadster: without('slate', 'soot', 'works'),
  hauler: without('plum', 'soot'),
  saloon: without('ochre', 'plum', 'works'), coupe: without('sand', 'moss', 'works'), offroader: without('plum', 'ash', 'works'), towtruck: without('plum', 'soot', 'ochre'), rear: without('ash', 'works', 'sand'), estate: without('works', 'ochre'), wedge: without('works', 'sand'), buggy: without('rain', 'ash', 'plum'), bike: without('sand', 'works', 'moss'), icecream: without('soot', 'works', 'rust', 'plum'), sweeper: without('soot', 'plum', 'works'), firetruck: without('plum', 'soot', 'moss', 'sand', 'rain'),
};
/** Can a car of this type have this colour? */
export const hasColor = (type, color) => BODIES[type].colors.includes(color) || Boolean(PALETTE[type]?.some((id) => PAINTS[id] === color));
const SEAT = 0x4a4238;
const WHITE = 0xffffff;

export const SEAT_COLOR = SEAT;
const GLASS_GAP = 0.036; // metres kept between the interior and the glass

const mix = (a, b, t) => a + (b - a) * t;
const boxy = (id) => ['offroader', 'towtruck'].includes(BODIES[id].like ?? id);
/** Whose shape a type has. */
const shapeOf = (id) => BODIES[id].like ?? id;
const DOOR_LIFT = 0.08; // of the hull: the middle of the front doors above the middle of the car

/**
 * Close-up car in four parts, plus `far` and `low`: the same skin as one cheap mesh, for the street and for the horizon.
 * @returns {{ paint: THREE.BufferGeometry, trim: THREE.BufferGeometry, glass: THREE.BufferGeometry, far: THREE.BufferGeometry, low: THREE.BufferGeometry }}
 */
export function buildCarGeometry(id) {
  const body = BODIES[id];
  if (body.bike) return buildBike(body);
  const shape = shapeOf(id);
  const skin = createSkin(body, STYLES[id]);
  const { W, L, H, c, wheel, belt } = skin;
  const paint = new GeoBuilder();
  const trim = new GeoBuilder();
  const glass = new GeoBuilder();
  loftSkin(paint, skin);
  const cabin = new GeoBuilder();
  if (!body.cage && !body.open) loftCabin(cabin, trim, skin);

  // Dark underside, narrower between the wheels than the skin, and the wells round the wheels.
  trim.box(0, -belt + 0.02, 0, W * 0.5, H * 0.62, L * 0.86, BLACK, { bottom: true });
  const reach = skin.arch + 0.02;
  for (const [z0, z1, wide] of [[-L / 2 + 0.22, wheel.front - reach, 0.6], [wheel.front + reach, wheel.back - reach, 0.86], [wheel.back + reach, L / 2 - 0.2, 0.66]]) {
    if (z1 > z0) trim.box(0, -belt - 0.01, (z0 + z1) / 2, W * wide, 0.14, z1 - z0, BLACK, { bottom: true });
  }
  lineArches(trim, skin);

  const g = 0.02;
  const top = belt + c.height;
  const [bw, tw] = [c.width / 2, c.topWidth / 2];
  if (body.cage || body.open) glass.quad([bw - g, belt, c.z0 + g], [-bw + g, belt, c.z0 + g], [-tw + g, top - 0.12, mix(c.z0, c.t0, 0.84) + g], [tw - g, top - 0.12, mix(c.z0, c.t0, 0.84) + g], 0x2a3134);
  else glass.hexa([
    [-bw + g, belt, c.z0 + g], [bw - g, belt, c.z0 + g], [bw - g, belt, c.z1 - g], [-bw + g, belt, c.z1 - g],
    [-tw + g, top, c.t0 + g], [tw - g, top, c.t0 + g], [tw - g, top, c.t1 - g], [-tw + g, top, c.t1 - g],
  ], 0x2a3134, { top: null });

  addInterior(trim, { c, belt, W, boxy: boxy(id) || id === 'estate', cards: [wheel.back - skin.arch - 0.02, skin.hub + skin.arch + 0.03], between: W - 0.94 }, body.eye);
  const lamps = body.cage ? addScrap(paint, trim, skin) : addEnds(paint, trim, skin, shape);
  const handle = doorPoint(new THREE.Vector3(), id, 1, 0, 'handle').toArray();
  addSides(paint, trim, skin, shape, handle);
  if (body.cage) addCage(trim, skin);
  else if (body.open) {
    for (const side of [-1, 1]) {
      trim.box(side * 0.695, belt, -0.26, 0.04, 0.46, 0.05, 0xb0aca0);
      trim.box(side * 0.4, belt + 0.014, 1.48, 0.32, 0.05, 0.42, 0x1c1a16);
    }
    trim.box(0, top - 0.12, -0.16, 1.43, 0.035, 0.04, 0xc7c3b8);
    trim.box(0, belt + 0.06, 0.9, 1.36, 0.12, 0.23, 0x593728);
  } else addTop(paint, trim, skin, shape);
  if (body.bar !== undefined) addLivery(trim, skin, body.bar);
  if (body.boom) addDeck(paint, trim, skin, body.boom);
  if (body.cannon) addPump(paint, trim, skin, body);
  if (body.chime) addStall(paint, trim, skin, body);
  if (body.brushes) addHopper(paint, trim, skin, body);
  if (body.rig) addRig(paint, trim, skin, body);
  return {
    paint: paint.smooth(58).merge(cabin.smooth(60)).build(), trim: trim.build(), glass: glass.build(), far: buildFar(id, 1), low: buildFar(id, 0),
    lamps, wipers: wiperSpots({ c, belt }),
  };
}

/** Where the wipers turn, and the way up the windscreen. */
function wiperSpots({ c, belt }) {
  const tilt = Math.atan2(c.height, c.t0 - c.z0);
  return { pivots: [-0.65, -0.11], y: belt + 0.03, z: c.z0 + 0.02, up: [0, Math.sin(tilt), Math.cos(tilt)], out: [0, Math.cos(tilt), -Math.sin(tilt)] };
}

/** One wiper blade, from where it turns along +x. */
export function buildWiperGeometry() {
  const g = new GeoBuilder();
  g.box(0.23, 0, 0, 0.46, 0.014, 0.014, BLACK, { bottom: true });
  return g.build();
}

/** Room inside the sloping glass at a height: back, front and half width, less a safe gap. */
function cabinRoom({ c, belt }, y) {
  const f = Math.max(0, (y - belt) / c.height);
  const inset = (from, to) => 0.02 + GLASS_GAP * Math.hypot(1, (from - to) / c.height);
  return {
    back: mix(c.z1, c.t1, f) - inset(c.z1, c.t1),
    front: mix(c.z0, c.t0, f) + inset(c.t0, c.z0),
    half: mix(c.width, c.topWidth, f) / 2 - inset(c.width / 2, c.topWidth / 2),
  };
}

/** Seats, dash, wheel and door cards. The driver's eye line must stay clear. */
function addInterior(target, shape, eye) {
  const { c, belt, W, boxy } = shape;
  const trim = new GeoBuilder();
  const floor = -belt + 0.12;
  const middle = (c.z0 + c.z1) / 2;
  const long = c.z1 - c.z0;
  trim.box(0, floor - 0.02, middle, W * 0.8, 0.02, long, 0x1d1f20);
  const [end, high] = shape.cards; // the lining of the sides ends at the rear wheel, and goes on above it
  for (const side of [-1, 1]) {
    const x = side * (c.width / 2 - 0.06);
    const z1 = Math.min(end, c.z1);
    trim.box(x, floor, (c.z0 + z1) / 2, 0.03, belt - floor - 0.01, z1 - c.z0, 0x3a3630);
    if (c.z1 > z1 && belt > high + 0.01) trim.box(x, high, (z1 + c.z1) / 2, 0.03, belt - high - 0.01, c.z1 - z1, 0x3a3630);
  }
  trim.box(0, floor, c.z0 + 0.02, W * 0.84, belt - floor, 0.05, DARK);
  trim.box(0, floor, c.z1 - 0.02, W * 0.84, belt - floor, 0.05, DARK);
  const dash = eye[2] - 0.72;
  trim.box(0, belt - 0.1, dash, c.width - 0.16, 0.22, 0.34, DARK, { topZ: 0.2, bottom: true });
  trim.box(eye[0], belt + 0.12, dash + 0.04, 0.34, 0.05, 0.14, BLACK, { topZ: 0.06 });
  trim.box(0.02, belt - 0.02, dash + 0.17, 0.24, 0.1, 0.02, 0x3f4547);
  /** rise: how far the backrest stands above the window line. It leans back as far as the glass allows. */
  const seat = (x, z, w, rise, headrests) => {
    trim.box(x, floor, z - 0.12, w, 0.26, 0.5, SEAT, { topZ: 0.44 });
    const base = floor + 0.2;
    const lean = Math.min(0.14, cabinRoom(shape, belt + rise).back - (z + 0.185));
    trim.box(x, base, z + 0.12, w, belt + rise - base, 0.13, SEAT, { shiftZ: lean, topX: w * 0.86 });
    const headTop = belt + rise + 0.15;
    const headZ = Math.min(z + 0.12 + lean, cabinRoom(shape, headTop).back - 0.04);
    for (const dx of headrests) trim.box(x + dx, belt + rise + 0.02, headZ, 0.24, 0.13, 0.08, SEAT, { bottom: true });
  };
  const frontRise = Math.min(0.3, c.height * 0.45);
  for (const x of [eye[0], -eye[0]]) seat(x, eye[2] + 0.26, 0.48, frontRise, [0]);
  if (c.z1 - eye[2] > 1.05) {
    const rise = boxy ? 0.3 : c.height * 0.16;
    const z = Math.min(c.z1 - 0.42, cabinRoom(shape, belt + rise).back - 0.3);
    // The wheels take the room beside the lower part of the bench: it is only wide above them.
    const wide = c.width - 0.35;
    seat(0, z, Math.min(wide, shape.between), rise, boxy ? [-0.42, 0.42] : []);
    const base = floor + 0.2;
    const lean = Math.min(0.14, cabinRoom(shape, belt + rise).back - (z + 0.185));
    const share = (high - base) / (belt + rise - base);
    trim.box(0, high, z + 0.12 + lean * share, wide, belt + rise - high, 0.12, SEAT, { shiftZ: lean * (1 - share), topX: wide * 0.86 });
    // Parcel shelf under the sloping rear window.
    if (!boxy) trim.box(0, belt - 0.05, (z + 0.2 + c.z1) / 2, c.width - 0.14, 0.03, c.z1 - z - 0.24, 0x1d1f20);
  }
  trim.box(0, floor, eye[2], 0.18, 0.24, 0.9, 0x2b2e30);

  // Steering wheel, tilted toward the driver.
  const wheel = new GeoBuilder();
  const RIM = 0x15181a;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const b = ((i + 1) / 14) * Math.PI * 2;
    const p = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r];
    wheel.hexa([p(b, 0.17, 0), p(a, 0.17, 0), p(a, 0.195, 0), p(b, 0.195, 0), p(b, 0.17, 0.024), p(a, 0.17, 0.024), p(a, 0.195, 0.024), p(b, 0.195, 0.024)], RIM, { bottom: true });
  }
  wheel.box(0, 0, 0, 0.34, 0.015, 0.04, RIM, { bottom: true });
  wheel.box(0, -0.01, 0.02, 0.12, 0.04, 0.1, 0x202426, { bottom: true });
  wheel.transform(new THREE.Matrix4().makeRotationX(WHEEL.tilt).setPosition(eye[0], belt + WHEEL.up, eye[2] - WHEEL.ahead));
  trim.merge(wheel);
  // The dash follows the windscreen: nothing may reach the glass.
  const p = trim.position.data;
  for (let i = 0; i < trim.position.length; i += 3) {
    if (p[i + 1] < belt) continue;
    const room = cabinRoom(shape, p[i + 1]);
    p[i] = Math.max(-room.half, Math.min(room.half, p[i]));
    p[i + 2] = Math.max(room.front, Math.min(room.back, p[i + 2]));
  }
  target.merge(trim);
}

/** One mesh, one draw: body, dark glass, lamps and wheels. @param {number} detail as in createSkin */
function buildFar(id, detail) {
  const body = BODIES[id];
  const skin = createSkin(body, STYLES[id], detail);
  const { belt, c, W, H, L, wheel, sill, hub, style } = skin;
  const g = new GeoBuilder();
  loftSkin(g, skin);
  if (!body.cage && !body.open) loftCabin(g, null, skin);
  g.smooth(58);
  if (body.cage) addCage(g, skin, detail);
  const [bw, tw, top] = [c.width / 2 - 0.02, c.topWidth / 2 - 0.02, belt + c.height];
  if (body.open) {
    const z = mix(c.z0, c.t0, 0.84);
    const screen = [[bw, belt, c.z0], [-bw, belt, c.z0], [-tw, top - 0.12, z], [tw, top - 0.12, z]];
    g.quad(...screen, 0x394447);
    g.quad(...screen.reverse(), 0x394447);
    g.box(0, belt + 0.06, 0.9, 1.36, 0.12, 0.23, 0x593728);
  }
  if (!body.cage && !body.open) g.hexa([[-bw, belt - 0.02, c.z0 + 0.02], [bw, belt - 0.02, c.z0 + 0.02], [bw, belt - 0.02, c.z1 - 0.02], [-bw, belt - 0.02, c.z1 - 0.02], [-tw, top, c.t0 + 0.02], [tw, top, c.t0 + 0.02], [tw, top, c.t1 - 0.02], [-tw, top, c.t1 - 0.02]], 0x3d464b, { top: null });
  g.box(0, -belt - 0.01, 0, W * 0.84, H * 0.55, L * 0.88, BLACK, { bottom: true });
  const [nose, tail] = [skin.shoulder(-L / 2), skin.shoulder(L / 2)];
  const cuts = detail ? 3 : 1;
  const dark = 0x33383a;
  if (boxy(id)) {
    skin.patch(g, 'front', id === 'offroader' ? 0.72 : 0.56, 0.96, nose - 0.075 - style.lamp, nose - 0.075, 0.02, 0xc9cbc4, cuts);
    skin.patch(g, 'back', id === 'offroader' ? 0.74 : 0.8, 0.98, tail - 0.38, tail - 0.08, 0.02, 0xbd2d23, cuts);
    skin.patch(g, 'front', 0, id === 'offroader' ? 0.66 : 0.5, nose - 0.075 - style.lamp, nose - 0.075, 0.015, BLACK, cuts);
    if (id === 'offroader') skin.patch(g, 'front', 0, 0.68, nose - 0.075 - style.lamp * 0.62, nose - 0.075 - style.lamp * 0.38, 0.03, WHITE, cuts);
    skin.patch(g, 'front', 0, 1.02, sill - 0.02, sill + 0.2, 0.05, dark, cuts + 1);
    skin.patch(g, 'back', 0, W / 2 + 0.04, sill - 0.02, sill + 0.2, 0.05, dark, cuts + 1);
  } else if (id === 'wedge') {
    skin.patch(g, 'front', 0.44, 0.94, nose - 0.17, nose - 0.08, 0.012, 0xa9adab, cuts);
    skin.patch(g, 'back', 0.5, 0.92, tail - 0.18, tail - 0.09, 0.02, 0xbd2920, cuts);
    skin.patch(g, 'front', 0, 0.44, sill + 0.045, sill + 0.13, 0.012, BLACK, cuts);
  } else if (id === 'estate') {
    skin.patch(g, 'front', 0.72, 0.95, nose - 0.36, nose - 0.08, 0.012, BLACK, cuts);
    skin.patch(g, 'front', 0.76, 0.9, nose - 0.34, nose - 0.1, 0.02, 0xa9adab, cuts);
    skin.patch(g, 'front', 0, 0.62, nose - 0.36, nose - 0.24, 0.012, BLACK, cuts);
    skin.patch(g, 'back', 0.84, 1.0, tail - 0.5, tail - 0.07, 0.015, 0xbd2920, cuts);
    skin.patch(g, 'front', 0, 0.9, sill + 0.02, sill + 0.12, 0.012, dark, cuts);
  } else if (id === 'rear') {
    skin.patch(g, 'front', 0, 0.94, nose - 0.07 - style.lamp, nose - 0.075, 0.012, BLACK, cuts + 1);
    skin.patch(g, 'front', 0.53, 0.77, nose - 0.17, nose - 0.095, 0.02, 0xa9adab, cuts);
    skin.patch(g, 'back', 0, 0.92, tail - 0.205, tail - 0.08, 0.012, BLACK, cuts + 1);
    skin.patch(g, 'back', 0.51, 0.76, tail - 0.18, tail - 0.1, 0.02, 0xbd2920, cuts);
    skin.patch(g, 'front', 0, 0.44, sill + 0.045, sill + 0.13, 0.012, BLACK, cuts);
  } else {
    const drop = id === 'coupe' ? 0.12 : 0.07;
    skin.patch(g, 'front', id === 'coupe' ? 0.34 : 0.44, 1.04, nose - drop - style.lamp, nose - drop, 0.02, 0xa9adab, cuts + 1);
    skin.patch(g, 'back', id === 'coupe' ? 0.3 : 0.46, 1.04, tail - (id === 'coupe' ? 0.16 : 0.21), tail - 0.075, 0.02, 0xbd2920, cuts + 1);
    skin.patch(g, 'front', 0, 0.33, nose - drop - style.lamp + (id === 'coupe' ? 0.012 : 0.05), nose - drop - 0.012, 0.012, BLACK, cuts);
    skin.patch(g, 'front', 0, 0.44, sill + 0.045, sill + 0.13, 0.012, BLACK, cuts);
  }
  if (detail) {
    const plate = plateSpot(id);
    for (const side of [-1, 1]) g.box(0, plate.y - 0.055, side * plate.reach, 0.5, 0.11, 0.02, 0xc4c5bd);
  }
  if (id === 'offroader') {
    const spare = new GeoBuilder();
    spare.prism(0, 0, 0, 0.35, 0.35, 0.2, detail ? 12 : 8, 0x191b1d);
    if (detail) spare.prism(0, 0.2, 0, 0.21, 0.2, 0.012, 8, 0x7f8587);
    spare.transform(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.1, L / 2));
    g.merge(spare);
  }
  if (body.bar !== undefined) addLivery(g, skin, body.bar, detail > 0 ? 1 : 0);
  if (body.deck) {
    const [z0, z1, high] = body.deck;
    g.box(0, belt - 0.02, (z0 + z1) / 2, W - 0.1, high, z1 - z0, WHITE);
    g.box(0, belt + 0.12, (z0 + z1) / 2, W - 0.08, 0.1, z1 - z0 + 0.02, body.chime ? 0x7fa79a : 0xd8d5c8);
    if (body.chime) addCone(g, belt + high, z0 + 0.45, detail ? 5 : 4, detail ? 2 : 1);
  }
  if (body.boom) {
    const [y, z] = body.boom;
    for (const side of [-1, 1]) beam(g, [side * 0.34, belt, L / 2 - 1.95], [side * 0.05, y - 0.05, z - 0.08], 0.14, 0x24282a);
    g.box(0, belt, c.z1 + 0.19, 1.5, c.height, 0.06, 0x3f4548);
    g.box(0, top + 0.06, (c.t0 + c.t1) / 2, 1.1, 0.13, 0.2, 0xd98a24);
  }
  for (const z of [wheel.front, wheel.back]) {
    for (const side of [-1, 1]) {
      const round = new GeoBuilder();
      const sides = detail ? 14 : 8;
      round.prism(0, -0.13, 0, skin.tyre, skin.tyre, 0.26, sides, 0x191b1d);
      round.prism(0, 0.13, 0, skin.tyre * 0.64, skin.tyre * 0.6, 0.012, sides, 0x7f8587);
      round.transform(new THREE.Matrix4().makeRotationZ((-side * Math.PI) / 2).setPosition(side * (W / 2 - 0.16), hub - 0.02, z));
      g.merge(round);
    }
  }
  return g.build();
}

/** Where number plates sit: height, and how far the ends are from the middle. */
export function plateSpot(id) {
  if (BODIES[id].bike) return { y: 0.14, reach: 0.47, wide: 0.62, aft: 0.565 }; // only the one at the back is seen, the other is inside the engine
  const { sill, L } = createSkin(BODIES[id], STYLES[id], 0);
  return { y: sill + (boxy(id) ? 0.1 : 0.2), reach: L / 2 + (boxy(id) ? 0.068 : 0.014) };
}

/** The door that swings when someone gets in, cut from the skin of its car. Hinge at the origin, panel toward +z, outside +x. */
export function buildDoorGeometry(id) {
  if (BODIES[id].bike) return new GeoBuilder().box(0, 0, 0, 0.01, 0.01, 0.01, WHITE).build(); // it has none, and nobody opens it
  const skin = createSkin(BODIES[id], STYLES[id]);
  const { W, H, c, belt, sill } = skin;
  const g = new GeoBuilder();
  const { L } = DOOR;
  const h = 0.5;
  const at = (z, y) => {
    const [x, , back] = skin.side(c.z0 + DOOR.hinge + z, y);
    return [x - W / 2 - 0.012 + 0.008, y - H * DOOR_LIFT, back - c.z0 - DOOR.hinge];
  };
  const heights = skin.profile({ x: W / 2, z: 0, nx: 1, nz: 0 }).map(([y]) => y).slice(2);
  const long = 4;
  for (let i = 0; i < long; i++) {
    const [z0, z1] = [(i / long) * L, ((i + 1) / long) * L];
    for (let k = 0; k + 1 < heights.length; k++) g.quad(at(z1, heights[k]), at(z0, heights[k]), at(z0, heights[k + 1]), at(z1, heights[k + 1]), WHITE);
  }
  g.smooth(40);
  const inside = Math.min(...[0, L].map((z) => at(z, belt - 0.02)[0])) - 0.05;
  g.box(inside, sill + 0.13 - H * DOOR_LIFT, L / 2, 0.04, belt - sill - 0.15, L * 0.98, 0x3a3630, { bottom: true });
  g.box(DOOR.handle[0] - 0.016, DOOR.handle[1] - 0.014, DOOR.handle[2], 0.012, 0.056, 0.16, BLACK, { bottom: true });
  g.box(DOOR.handle[0], DOOR.handle[1], DOOR.handle[2], 0.022, 0.028, 0.18, boxy(id) ? BLACK : WHITE, { bottom: true });
  g.box(DOOR.pull[0], DOOR.pull[1], DOOR.pull[2], 0.05, 0.04, 0.24, 0x1d1f20, { bottom: true });
  g.box(-0.08, -0.02, L * 0.45, 0.05, 0.05, L * 0.5, 0x2b2e30, { bottom: true }); // armrest
  return g.build();
}
/** L: length. swing: radians when open. handle and pull: outside and inside, from the hinge. */
export const DOOR = { L: 1.02, swing: 1.15, hinge: 0.14, handle: [0.006, 0.09, 0.85], pull: [-0.095, 0.05, 0.72] };

/**
 * A point of an open front door in the car's frame.
 * @param {THREE.Vector3} out @param {number} side -1 left, 1 right @param {number} open 0..1 @param {'handle' | 'pull'} what
 */
export function doorPoint(out, id, side, open, what) {
  const { width, cabin, hull } = BODIES[id];
  const [x, y, z] = DOOR[what];
  const angle = open * DOOR.swing;
  const across = x * Math.cos(angle) + z * Math.sin(angle);
  return out.set(side * (width / 2 + 0.012 + across), hull * DOOR_LIFT + y + 0.015, cabin.z0 + DOOR.hinge - x * Math.sin(angle) + z * Math.cos(angle));
}

const WHEEL = { tilt: 1.12, radius: 0.183, up: 0.06, ahead: 0.44 };
/** A point on the rim of the steering wheel in the car's frame. @param {number} angle 0 on the right, below for positive */
export function wheelPoint(out, id, angle) {
  const { eye } = BODIES[id];
  const down = Math.sin(angle) * WHEEL.radius;
  return out.set(eye[0] + Math.cos(angle) * WHEEL.radius, (BODIES[id].hull / 2) + WHEEL.up - down * Math.sin(WHEEL.tilt), eye[2] - WHEEL.ahead + down * Math.cos(WHEEL.tilt));
}

/** Height of the ankles of whoever sits in front, in the car's frame. */
export const cabinFloor = (id) => -BODIES[id].hull / 2 + 0.12 + 0.085;

/** The middle of a grip of a motorbike, in its own frame. @param {number} k 0 left, 1 right @param {number} steer radians the front wheel is turned, above 0 to the left */
export const barPoint = (out, id, k, steer) => gripPoint(out, BODIES[id], k, steer);
