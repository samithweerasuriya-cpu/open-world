import * as THREE from 'three';
import { DAMAGE } from '../config.js';
import { BODIES } from './car-models.js';
import { HANDLING, HARM } from './handling.js';

const SIDES = ['front', 'back', 'left', 'right'];
const LAMPS = [['front', 0], ['front', 1], ['back', 0], ['back', 1]];

/** What is wrong with a car, small enough for the save; `restore` makes the same of it again, but for the exact places. */
export const wearOf = (damage) => (damage ? {
  dents: SIDES.map((side) => damage.bruise[side]), lamps: LAMPS.map(([end, i]) => Number(damage.lamps[end][i])), ...damage.harm,
} : null);

export const PANES = ['front', 'back', 'left', 'right'];

/** A car without a scratch. bruise: how hard each side was hit in all; panes: 0 whole, 1 cracked, 2 gone; lamps: true while they work, left and right. harm: what standard driving feels, see `harmOf`. */
export const soundCar = () => ({
  bruise: { front: 0, back: 0, left: 0, right: 0 },
  panes: { front: 0, back: 0, left: 0, right: 0 },
  lamps: { front: [true, true], back: [true, true] },
  harm: { power: 1, pull: 0, burst: -1 },
});

/**
 * What a hard hit does to driving. A knock changes nothing.
 * @param {{ power: number, pull: number, burst: number }} harm changed in place. power: share of the engine that is left; pull: degrees it steers by itself, above 0 to the right; burst: the wheel without air, or -1
 * @param {string} side of the car that was hit @param {{ x: number, z: number }} at in the car's own frame
 * @param {number} strength of this part of the crash, 0 to 1 @param {number} lost m/s the car lost in it
 * @returns {string} what is new, for a message: 'tyre', 'engine', or ''
 */
export function harmOf(harm, side, at, strength, lost) {
  if (lost < HARM.from) return '';
  const { power, burst } = harm;
  if (side === 'front') harm.power = Math.max(HARM.least, harm.power - HARM.power * strength);
  if (at.z < 0 && side !== 'back') harm.pull = Math.max(-HARM.pullMost, Math.min(HARM.pullMost, harm.pull + Math.sign(at.x) * HARM.pull * strength));
  if (lost >= HARM.burst && burst < 0) harm.burst = (at.z < 0 ? 0 : 2) + (at.x < 0 ? 0 : 1);
  if (harm.burst !== burst) return 'tyre';
  return power === 1 && harm.power < 1 ? 'engine' : '';
}

/** @param {number} lost speed in m/s that the car lost in the hit @returns {number} 0 to 1 */
export const hitStrength = (lost) => Math.min(1, Math.max(0, (lost - DAMAGE.from) / (DAMAGE.to - DAMAGE.from)));

/** What a side hit so hard in all does to its pane. */
function paneAt(side, sum) {
  const { cracks, breaks } = DAMAGE.glass[side === 'front' || side === 'back' ? 'ends' : 'sides'];
  return sum >= breaks ? 2 : sum >= cracks ? 1 : 0;
}

/**
 * What one hit does. It only changes how the car looks, see `harmOf` for the rest.
 * @param {ReturnType<typeof soundCar>} state changed in place
 * @param {string} id car type @param {{ x: number, y: number, z: number }} at in the car's own frame
 * @param {number} strength 0 to 1 @param {number} crash the strength of the whole crash so far, which decides about the lamps
 * @returns {{ side: string, glass: string | null }} glass: the pane that broke out with this hit
 */
export function takeHit(state, id, at, strength, crash = strength) {
  const { width, length } = BODIES[id];
  const across = at.x / (width / 2);
  const along = at.z / (length / 2);
  const side = Math.abs(along) >= Math.abs(across) ? (along < 0 ? 'front' : 'back') : across < 0 ? 'left' : 'right';
  state.bruise[side] = Math.min(2, state.bruise[side] + strength);
  const before = state.panes[side];
  const sum = state.bruise[side];
  state.panes[side] = Math.max(before, paneAt(side, sum));
  const lamps = state.lamps[side];
  if (lamps && crash >= DAMAGE.lamp.one) {
    // A light hit breaks the lamp it met; the second one goes only when it was hard.
    const near = across < 0 ? 0 : 1;
    const hard = crash >= DAMAGE.lamp.both;
    if (hard || lamps[1 - near]) lamps[near] = false;
    if (hard && Math.abs(across) < 0.35) lamps[1 - near] = false;
  }
  return { side, glass: before < 2 && state.panes[side] === 2 ? side : null };
}

/** Dents, broken glass and lamps of every car, and what flies off when it happens. */
export function createDamage(ctx) {
  const { entities, events, vehicles } = ctx;
  const { particles } = ctx.world;
  const local = new THREE.Vector3();
  const back = new THREE.Quaternion();
  const point = new THREE.Vector3();
  const spread = () => (Math.random() - 0.5) * 2;
  const worst = { id: null, strength: 0, time: -Infinity };
  const smoking = []; // ids of cars with a hot engine
  let time = 0;
  let due = 0;
  // Dents still to be made, one in each drawn frame: one takes 3 to 5 ms, and a late frame has up to five steps.
  const waiting = [];

  const mend = (id) => {
    const vehicle = entities.get(id, 'vehicle');
    if (!vehicle.damage) return;
    const flat = vehicle.damage.harm.burst >= 0;
    vehicle.damage = null;
    if (flat) vehicles.raise(id);
    vehicle.stale = true;
    vehicles.visuals.mend(vehicle.slot);
    const at = smoking.indexOf(id);
    if (at >= 0) smoking.splice(at, 1);
  };

  /** Engine, steering and tyres as new; dents, glass and lamps stay. */
  const makeDrivable = (id) => {
    const { damage } = entities.get(id, 'vehicle');
    if (!damage) return;
    const flat = damage.harm.burst >= 0;
    Object.assign(damage.harm, soundCar().harm);
    if (flat) vehicles.raise(id);
  };

  const dent = (id, at, strength) => {
    const vehicle = entities.get(id, 'vehicle');
    const lost = vehicles.visuals.dent(vehicle.slot, at, strength, vehicle.damage);
    if (lost) for (const [other, { slot }] of entities.all('vehicle')) if (slot === lost) entities.get(other, 'vehicle').owned ? vehicles.visuals.mend(slot) : mend(other); // the player's own is repaired for money only
    vehicle.stale = true;
  };

  const hurt = (id, at, strength, crash, lost) => {
    const vehicle = entities.get(id, 'vehicle');
    const { position, rotation } = entities.get(id, 'transform').current;
    const { width, length, hull } = BODIES[vehicle.type];
    local.copy(at).sub(position).applyQuaternion(back.copy(rotation).invert());
    // Onto the skin: contacts can lie inside it.
    const [w, l] = [width / 2, length / 2];
    if (Math.abs(local.z) / l >= Math.abs(local.x) / w) local.z = Math.sign(local.z) * l;
    else local.x = Math.sign(local.x) * w;
    local.x = Math.max(-w, Math.min(w, local.x));
    local.z = Math.max(-l, Math.min(l, local.z));
    local.y = Math.max(-hull * 0.35, Math.min(hull * 0.5, local.y));
    vehicle.damage ??= soundCar();
    const { side, glass } = takeHit(vehicle.damage, vehicle.type, local, strength, crash);
    const news = ctx.driving?.canHarm(id) ? harmOf(vehicle.damage.harm, side, local, strength, lost) : '';
    if (news) ctx.hud?.help(`${news === 'tyre' ? 'A tyre has burst' : 'The engine is damaged'}. Press ${ctx.input.label('reset')} twice to ${ctx.entities.get(id, 'vehicle').owned ? 'drive on' : 'repair'}`);
    waiting.push({ id, damage: vehicle.damage, at: local.clone(), strength });
    if (side === 'front' && vehicle.damage.bruise.front >= DAMAGE.smoke.from && !smoking.includes(id)) smoking.push(id);
    if (glass) shatter(vehicle, position, rotation, glass);
  };

  const shatter = ({ type, car }, position, rotation, pane) => {
    const { cabin, width, hull } = BODIES[type];
    const v = car?.rigid.linvel();
    for (let i = 0; i < DAMAGE.shards; i++) {
      const u = spread() * 0.5;
      const h = hull / 2 + Math.random() * cabin.height * 0.8;
      if (pane === 'front') point.set(u * width * 0.8, h, cabin.z0 + 0.2);
      else if (pane === 'back') point.set(u * width * 0.8, h, cabin.z1 - 0.1);
      else point.set((pane === 'left' ? -1 : 1) * width * 0.44, h, u * (cabin.z1 - cabin.z0) + (cabin.z0 + cabin.z1) / 2);
      point.applyQuaternion(rotation).add(position);
      particles.emit('glass', point.x, point.y, point.z, (v?.x ?? 0) * 0.5 + spread() * 2, 1 + Math.random() * 2, (v?.z ?? 0) * 0.5 + spread() * 2,
        1, 0.7 + Math.random() * 0.8, position.y - hull / 2 - BODIES[type].clearance);
    }
  };

  const stops = [
    events.on('vehicle_collided', ({ vehicleId, otherId, impulse, position, point: at }) => {
      const { type, car } = entities.get(vehicleId, 'vehicle');
      const lost = impulse / HANDLING[type].mass;
      const where = at ?? position;
      const v = car?.rigid.linvel();
      const pace = v ? Math.hypot(v.x, v.z) : 0;
      if (at && pace > DAMAGE.sparks.pace && lost > DAMAGE.sparks.lost) {
        const many = Math.min(DAMAGE.sparks.most, 1 + Math.round(lost * DAMAGE.sparks.each));
        for (let i = 0; i < many; i++) {
          particles.emit('spark', where.x, where.y, where.z, v.x * 0.6 + spread() * 3, 0.5 + Math.random() * 3.5, v.z * 0.6 + spread() * 3, 1, 0.6 + Math.random() * 0.8, position.y - 0.5);
        }
      }
      const strength = hitStrength(lost);
      // The force lasts several steps: only a harder one than the last counts within one crash.
      if (strength <= 0 || (worst.id === vehicleId && time - worst.time < DAMAGE.apart && strength <= worst.strength)) return;
      const more = worst.id === vehicleId && time - worst.time < DAMAGE.apart ? strength - worst.strength : strength;
      Object.assign(worst, { id: vehicleId, strength, time });
      hurt(vehicleId, where, more, strength, lost);
      if (otherId !== null) hurt(otherId, where, more, strength, lost);
      for (let i = 0; i < Math.round(strength * DAMAGE.dust); i++) {
        particles.emit('dust', where.x + spread() * 0.4, where.y, where.z + spread() * 0.4, spread() * 1.5, 0.6 + Math.random(), spread() * 1.5, 0.5 * strength, 0.6, position.y - 0.5);
      }
    }),
  ];

  return {
    /** As new. Nothing about the car itself changes, only its looks. */
    mend,
    makeDrivable,
    /** Give a car the condition the save knows. @param {ReturnType<typeof wearOf>} wear */
    restore(id, wear) {
      mend(id);
      if (!wear) return;
      const vehicle = entities.get(id, 'vehicle');
      const state = (vehicle.damage = soundCar());
      const { width, length } = BODIES[vehicle.type];
      LAMPS.forEach(([end, i], n) => (state.lamps[end][i] = Boolean(wear.lamps[n])));
      Object.assign(state.harm, { power: wear.power, pull: wear.pull, burst: wear.burst });
      SIDES.forEach((side, n) => {
        const sum = (state.bruise[side] = wear.dents[n]);
        state.panes[side] = paneAt(side, sum);
        const at = n < 2 ? new THREE.Vector3(0.12 * width, 0, (n ? 0.5 : -0.5) * length) : new THREE.Vector3((n === 2 ? -0.5 : 0.5) * width, 0, -0.1 * length);
        if (sum) waiting.push({ id, damage: state, at, strength: Math.min(1, sum) });
      });
      if (state.bruise.front >= DAMAGE.smoke.from) smoking.push(id);
    },
    /** Once in each drawn frame, not while paused: bends the bodywork of one car. All else about a hit is done at once. */
    update() {
      while (waiting.length) {
        const { id, damage, at, strength } = waiting.shift();
        if (entities.get(id, 'vehicle')?.damage !== damage) continue; // repaired in between
        dent(id, at, strength);
        return;
      }
    },
    /** Smoke from under the bonnet. Only near the camera, and few cars ever get there. */
    fixedUpdate(dt) {
      time += dt;
      if (smoking.length === 0 || (due += dt) < DAMAGE.smoke.every) return;
      due = 0;
      for (const id of smoking) {
        const { type, damage } = entities.get(id, 'vehicle');
        const { position, rotation } = entities.get(id, 'transform').current;
        if (position.distanceToSquared(ctx.camera.position) > DAMAGE.smoke.seen ** 2) continue;
        const { hull, length } = BODIES[type];
        point.set(spread() * 0.4, hull * 0.42, -length * 0.36).applyQuaternion(rotation).add(position);
        const much = Math.min(1, (damage.bruise.front - DAMAGE.smoke.from) / 0.8);
        particles.emit(much > 0.6 ? 'soot' : 'smoke', point.x, point.y, point.z, spread() * 0.3, 0.9 + Math.random() * 0.6, spread() * 0.3, 0.4 + 0.6 * much, 0.5 + 0.5 * much, position.y - 0.5);
      }
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
}

/** How bright a lamp is: a broken one is dim, but nobody drives in the dark. */
export const lampLeft = (damage, end, lamp) => (damage?.lamps[end][lamp] ?? true ? 1 : DAMAGE.lamp.left);
/** How much of the headlamps' light is left on the road. Never less than half: damage is only for looks. */
export const beamLeft = (damage) => (!damage || damage.lamps.front.every(Boolean) ? 1 : 0.5);
