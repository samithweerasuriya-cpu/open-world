import * as THREE from 'three';
import { SEA_LEVEL } from '../config.js';
import { COLLISION, IDENTITY_ROTATION } from '../core/physics.js';
import { createRng } from '../core/rng.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform } from '../core/transform.js';
import { waveHeight } from '../world/sea-waves.js';
import { buildBoat, buildOutboard } from './boat-shape.js';
import { BOAT_WEAR, MOTORBOAT } from './boat-spec.js';
import { createBayRun } from './bay-run.js';
import { readBoat } from './boat-save.js';
import { createOtherBoats } from './other-boats.js';
import { createWake } from './wake.js';
import { formatMoney, formatPrice } from '../owning/earning.js';
import { createHull } from './hull.js';
import { planBerths } from './berths.js';
import { FUEL_BERTH } from '../island/places.js';

const OVER = 4; // seconds on its back, on a beach say, after which it is helped up as with R

const { length, width, hull: DEEP, mass, inertia, seat, eye, reach, swim } = MOTORBOAT;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The player's motorboat. Not a car: for everything that asks for a vehicle the player is on foot. One in every city, at one of three
 * berths, or where it was left. Its body sleeps while nobody is near.
 * state: `aboard`, `swimming` (seconds left in the water beside it), and what the hull does.
 */
export function createBoats(ctx) {
  const { physics, scene, player, input, events, plan } = ctx;
  const { RAPIER, world } = physics;
  const { sea } = ctx.world.atmosphere;
  const city = planBerths(plan);
  const home = city[createRng(plan.seed, 'motorboat').int(0, city.length - 1)];
  const berths = plan.island ? [...city, FUEL_BERTH] : city;
  const transform = createTransform();
  const hull = createHull();
  const surface = (x, z) => SEA_LEVEL + waveHeight(x, z, sea.time, sea.power, sea.shoreX);
  const bed = (x, z) => plan.terrain.height(x, z);

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setEnabled(false)
    .setAdditionalMassProperties(mass, { x: 0, y: -0.12, z: 0.15 }, { x: inertia.pitch, y: inertia.yaw, z: inertia.roll }, { x: 0, y: 0, z: 0, w: 1 }));
  const points = [];
  for (const s of [-1, 1]) points.push(s * 0.85, -0.3, 2.6, s * 1.02, 0.35, 2.7, s * 0.85, -0.3, -0.4, s * 1.02, 0.42, -0.4, s * 0.1, 0.25, -2.8, s * 0.1, 0.68, -2.85);
  const collider = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(points)).setDensity(0).setFriction(0.1).setRestitution(0.25).setCollisionGroups(COLLISION.vehicle), body);

  const model = new THREE.Group();
  const shell = new THREE.Mesh(buildBoat(0x35566b, 0x6a2f28).build(), ctx.world.materials.plain);
  const outboard = new THREE.Mesh(buildOutboard().build(), ctx.world.materials.plain);
  outboard.position.set(0, 0.3, 2.72);
  for (const m of [shell, outboard]) m.castShadow = m.receiveShadow = true;
  model.add(shell, outboard);
  scene.add(model);

  const state = { get aboard() { return player.state.aboard; }, swimming: 0, berth: home, placements: 0, hull: hull.state, name: 'motorboat' };
  const wish = { throttle: 0, steer: 0 };
  const spot = new THREE.Vector3();
  const right = new THREE.Vector3();
  const room = new RAPIER.Ball(3.2);
  let awake = false;
  let spray = 0;

  const place = (x, z, yaw) => {
    transform.current.position.set(x, surface(x, z) + DEEP / 2 - MOTORBOAT.draught, z);
    transform.current.rotation.setFromAxisAngle(UP, yaw);
    snapTransform(transform);
    body.setTranslation(transform.current.position, true);
    body.setRotation(transform.current.rotation, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    hull.reset();
    state.placements += 1;
  };
  const seatAt = (pose, out) => out.set(...seat).applyQuaternion(pose.rotation).add(pose.position);

  const PAPERS = 'deed:0:motorboat';
  const owned = () => ctx.ledger?.paid.first[PAPERS] === 1;
  /** On the maps, where it was left. */
  const mark = { id: 'motorboat', type: 'boat', name: 'Motorboat', x: home.x, z: home.z };
  ctx.locations.push(mark);
  let over = 0; // seconds upside down
  let wear = 0;
  let busy = false;
  const others = createOtherBoats(ctx, sea, surface);
  const wakeOf = createWake(scene, sea);
  const before = new THREE.Vector3();
  let hard = 0; // m/s lost in the last bump
  const stops = [];

  /** Kept only once it is the player's: a borrowed one lies at its berth again on the next visit. */
  const keep = () => {
    [mark.x, mark.z] = [transform.current.position.x, transform.current.position.z];
    if (!owned()) return;
    const { position, rotation } = transform.current;
    const a = spot.set(0, 0, -1).applyQuaternion(rotation);
    const kept = readBoat(ctx.save.get('boat', null));
    ctx.save.set('boat', { wear: Math.round(wear * 100) / 100, at: { ...kept.at, [plan.seed]: [position.x, position.z, Math.atan2(-a.x, -a.z)].map((v) => Math.round(v * 100) / 100) } });
  };

  const board = () => {
    state.swimming = 0;
    player.board();
    ctx.cameraRig.face(yawNow());
    events.emit('boat_boarded', { position: transform.current.position.clone() });
  };
  const yawNow = () => {
    spot.set(0, 0, -1).applyQuaternion(transform.current.rotation);
    return Math.atan2(-spot.x, -spot.z);
  };
  /** Solid ground or a jetty beside the boat, or the shallows, else null. */
  const landing = (least = SEA_LEVEL + 0.1) => {
    const { position, rotation } = transform.current;
    for (const out of [1.9, 2.7, 3.4]) for (const [sx, sz] of [[-1, 0], [1, 0], [-1, -1.6], [1, -1.6], [0, -2.4], [-1, 1.6], [1, 1.6]]) {
      spot.set(sx * out, 0, sz * out * 0.9).applyQuaternion(rotation).add(position);
      const ground = physics.groundBelow(spot.x, position.y + 2.4, spot.z, 4);
      if (ground === null || ground < least) continue;
      return { x: spot.x, y: ground + 0.06, z: spot.z };
    }
    return null;
  };
  const leave = () => {
    const ground = landing() ?? landing(SEA_LEVEL - 0.55);
    if (!ground && Math.abs(hull.state.speed) > 3) return void ctx.hud.help('Slow down to get out');
    const { position, rotation } = transform.current;
    const to = ground ?? spot.set(-1.9, 0, 0.3).applyQuaternion(rotation).add(position);
    player.teleport(to.x, ground ? ground.y : surface(to.x, to.z) - swim.deep, to.z);
    if (!ground) state.swimming = swim.seconds;
    keep();
    events.emit('boat_left', { position: position.clone(), ashore: Boolean(ground) });
  };
  const nearby = () => !state.aboard && player.state.vehicleId === null && player.transform.current.position.distanceTo(transform.current.position) < (state.swimming > 0 ? reach + 1 : reach);

  const kept = readBoat(ctx.save.get('boat', null));
  const saved = owned() ? kept.at[plan.seed] : null;
  if (owned()) wear = kept.wear;
  if (saved && bed(saved[0], saved[1]) < SEA_LEVEL - 0.2) place(...saved);
  else place(home.x, home.z, home.yaw);
  [mark.x, mark.z] = [transform.current.position.x, transform.current.position.z];

  const system = {
    state, transform, body, collider, berths, place, board, leave, surface,
    /** Where it is, for the next visit: also when the page is closed at sea. */
    remember: keep,
    /** For the camera, the focus and the sharp part of ultra's blur: what the player sits in, or null. */
    get ride() {
      return state.aboard ? system : null;
    },
    width, length,
    eye,
    prompt() {
      if (!nearby()) return '';
      const key = input.source === 'touch' ? '' : `${input.label('interact')}  `;
      const offer = offered();
      return `${key}${state.swimming > 0 ? 'Climb into' : 'Board'} ${owned() ? 'your' : 'the'} motorboat${offer ? `   ${input.label('start_race')}  ${offer.say}` : ''}`;
    },
    get speed() {
      return hull.state.speed;
    },
    get nearby() {
      return nearby();
    },
    topSpeed: MOTORBOAT.topSpeed,
    limbs: null,
    /** Height of the feet of somebody who floats there, or null: on land, or where one can stand. */
    afloat(x, z) {
      if (state.swimming <= 0) return null;
      const feet = surface(x, z) - swim.deep;
      if (x < sea.shoreX && bed(x, z) < feet) return feet;
      state.swimming = 0;
      return null;
    },
    /** Steps the boat and, when aboard, takes the player along. @returns {boolean} whether it used the key */
    interact() {
      if (state.aboard) leave();
      else if (nearby()) board();
      else return false;
      return true;
    },
    fixedUpdate(dt) {
      sea.step(ctx.weather.now, dt);
      shiftTransform(transform);
      const { position, rotation } = transform.current;
      const far = Math.hypot(position.x - ctx.focus.position.x, position.z - ctx.focus.position.z);
      const wanted = state.aboard || far < 260;
      if (wanted !== awake) {
        awake = wanted;
        body.setEnabled(awake);
      }
      if (state.swimming > 0) state.swimming = Math.max(0, state.swimming - dt);
      others.fixedUpdate(dt, waitFor());
      bay.fixedUpdate(dt);
      if (!awake) return;
      if (!state.aboard && input.wasPressed('start_race') && nearby()) void offered()?.act();
      wish.throttle = state.aboard ? input.axis('back', 'forward') * (1 - BOAT_WEAR.slower * wear) : 0;
      wish.steer = state.aboard ? input.axis('right', 'left') : 0;
      over = isOver() ? over + dt : 0;
      if (over > OVER || (state.aboard && input.wasPressed('reset'))) {
        place(...free());
        over = 0;
        keep();
      }
      hull.step(body, wish, surface, bed, dt);
      if (!state.aboard) { // the motor is off: it soon lies still, and stays where it was left
        const v = body.linvel();
        body.setLinvel({ x: v.x * 0.97, y: v.y, z: v.z * 0.97 }, true);
      }
      if (hull.state.slap > 1.4) events.emit('boat_slapped', { strength: hull.state.slap, position: position.clone() });
      before.copy(body.linvel());
    },
    /** After the physics step. */
    afterStep() {
      if (!awake) return;
      transform.current.position.copy(body.translation());
      transform.current.rotation.copy(body.rotation());
      bump();
      if (!state.aboard) return;
      seatAt(transform.current, player.transform.current.position);
      player.state.velocity.copy(body.linvel());
    },
    update(dt, alpha) {
      sea.show(alpha);
      interpolateTransform(transform, alpha);
      const { position, rotation } = transform.render;
      model.position.copy(position);
      model.quaternion.copy(rotation);
      outboard.rotation.y = -hull.state.rudder * 0.5;
      model.visible = position.distanceToSquared(ctx.camera.position) < 420 ** 2;
      model.updateMatrixWorld();
      sea.setHull(model.matrixWorld);
      wake(dt);
      others.update(alpha, ctx.camera.position);
      bay.update(alpha);
    },
    get owned() {
      return owned();
    },
    get wear() {
      return wear;
    },
    /** What the motor and the water do, for the sound, or null. */
    get heard() {
      return state.aboard ? hull.state : null;
    },
    others,
    get bay() {
      return bay;
    },
    offered,
    dispose: () => [...stops, bay.dispose].forEach((stop) => stop()),
  };
  const bay = createBayRun(ctx, sea, surface, system);
  const waiting = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  /** The boat, and whoever swims. */
  function waitFor() {
    waiting[0] = transform.current.position;
    waiting[1] = state.swimming > 0 ? player.transform.current.position : waiting[0];
    return waiting;
  }

  /** Speed that is gone within one step was lost to something hard. */
  function bump() {
    const v = body.linvel();
    hard = Math.hypot(v.x - before.x, v.z - before.z) - 0.25;
    if (hard < BOAT_WEAR.from) return;
    wear = Math.min(1, wear + (hard - BOAT_WEAR.from) * BOAT_WEAR.each);
    const { x, y, z } = transform.current.position;
    events.emit('boat_bumped', { strength: hard, position: { x, y, z } });
    if (state.aboard && hard > BOAT_WEAR.hurt) ctx.vitals.health.damage((hard - BOAT_WEAR.hurt) * BOAT_WEAR.health, 'crash');
  }

  /** Papers and repairs, at the berths and from the land only. */
  function offered() {
    const { position } = transform.current;
    if (!ctx.ledger || state.swimming > 0 || busy || !berths.some((b) => Math.hypot(b.x - position.x, b.z - position.z) < BOAT_WEAR.near)) return null;
    const free = Boolean(ctx.settings.values.freeGarage);
    if (!owned()) {
      const price = free ? 0 : BOAT_WEAR.price;
      return { say: `Its papers, ${formatPrice(price)}`, act: () => pay(price, () => ctx.ledger.claim(PAPERS, price), 'The motorboat is yours. It lies here, and at a berth in every other city', 'papers') };
    }
    if (wear < 0.03) return null;
    const price = free ? 0 : Math.max(BOAT_WEAR.least, Math.round((BOAT_WEAR.price * BOAT_WEAR.repair * wear) / 5) * 5);
    return { say: `Repair it, ${formatPrice(price)}`, act: () => pay(price, () => ctx.ledger.spend(price), 'The motorboat is as new', 'repair', () => (wear = 0)) };
  }
  async function pay(price, deal, done, reason, then = () => {}) {
    if (ctx.ledger.money < price) return void ctx.hud.help(`That costs ${formatMoney(price)}. You have ${formatMoney(ctx.ledger.money)}`);
    busy = true;
    const paid = await deal().finally(() => (busy = false));
    if (!paid) return void ctx.hud.toast('That did not work. Try again');
    then();
    keep();
    if (price) events.emit('money_changed', { sum: -price, money: ctx.ledger.money, reason });
    ctx.hud.toast(done, 5);
    return undefined;
  }

  function isOver() {
    const { x, z } = transform.current.rotation;
    return 1 - 2 * (x * x + z * z) < 0.2;
  }

  /** R: afloat and upright again, a little away from whatever holds it. */
  function free() {
    const { x, z } = transform.current.position;
    for (let r = 0; r <= 60; r += 4) for (let i = 0; i < 8; i++) {
      const [px, pz] = [x + Math.cos(i * 0.785) * r - r * 0.5, z + Math.sin(i * 0.785) * r];
      if (bed(px, pz) > SEA_LEVEL - 0.9) continue;
      if (!world.intersectionWithShape({ x: px, y: SEA_LEVEL + 0.5, z: pz }, IDENTITY_ROTATION, room, undefined, COLLISION.castSolid, undefined, body)) return [px, pz, yawNow()];
    }
    return [home.x, home.z, home.yaw];
  }

  function wake(dt) {
    const { speed, wet, plane, slap } = hull.state;
    const { position: p, rotation: r } = transform.render;
    spot.set(0, 0, -1).applyQuaternion(r);
    const flat = Math.hypot(spot.x, spot.z) || 1;
    wakeOf.update(sea.time, p.x - (spot.x / flat) * 2.5, p.z - (spot.z / flat) * 2.5, spot.x / flat, spot.z / flat, wet > 0.2 ? Math.min(1, Math.max(0, Math.abs(speed) - 1) / 7) : 0);
    if (!awake || wet === 0 || Math.abs(speed) < 2.5) return;
    spray += dt * Math.min(40, 8 + Math.abs(speed) * 2);
    const { position, rotation } = transform.render;
    while (spray > 1) {
      spray -= 1;
      const s = Math.random() < 0.5 ? -1 : 1;
      spot.set(s * (0.5 + Math.random() * 0.5), -0.25, plane > 0.3 ? -0.2 + Math.random() * 1.4 : -1.8 + Math.random()).applyQuaternion(rotation).add(position);
      const out = (1.2 + Math.abs(speed) * 0.16) * s;
      right.set(1, 0, 0).applyQuaternion(rotation);
      ctx.world.particles.emit('spray', spot.x, spot.y, spot.z, right.x * out, 0.8 + Math.abs(speed) * 0.09 + slap * 0.3, right.z * out, 0.9, 0.9);
    }
  }
  return system;
}
