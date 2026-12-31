import * as THREE from 'three';
import { GARAGE, INDOORS, OWNING, RUNS } from '../config.js';
import { snapTransform, yawOf } from '../core/transform.js';
import { CAR_NAMES } from '../names.js';
import { HUNTED } from '../police/duty.js';
import { nearestLanePoint } from '../roads/lane-graph.js';
import { WORLD } from '../worlds/world.js';
import { wearOf } from '../vehicles/damage.js';
import { formatMoney, formatPrice, MONEY_NOT_KEPT } from './earning.js';
import { canOwn, repairPrice } from './ledger.js';
import { createRoom } from './room.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * The garage behind the auto parts shop. A car that stops by its kerb is taken in, and so is somebody at the door: a short fade, and the player stands in
 * a room of its own, with the cars they own and a desk to buy the papers of the one they came with. While they are inside, only they move: the city stands still, as in the menu, and goes on when they leave.
 */
export function createGarage(ctx) {
  const { input, vehicles, player, entities, race, owned, ledger } = ctx;
  const shop = ctx.locations.find((l) => l.type === 'garage');
  const kerb = shop && nearestLanePoint(ctx.plan.network.graph, shop.x, shop.z);
  const room = shop && createRoom(ctx, shop);
  let inside = false;
  let armed = false; // it has to be left behind once before it takes the next car in
  let stood = 0;
  let dark = 0; // seconds until what `then` does
  let then = null;
  let veiled = false; // the picture is dark, or getting so
  let here = null; // 'car' or 'foot' where the player could go in
  let shown = false; // the room is what the camera sees
  let busy = false; // the desk is at work, and the picture stays dark
  let spot = null; // what the player stands at in the room: { say, does, act }
  const back = { x: 0, y: 0, z: 0, yaw: 0, guest: null, hooked: null, moved: [] };
  const bays = []; // { key, id, type, at }: the cars of the player that stand here now

  const typeOf = (id) => entities.get(id, 'vehicle').type;
  /** @returns {'car' | 'foot' | null} whether the player is at the door, not whether it is open */
  const atDoor = () => {
    const { x, z } = ctx.focus.position;
    const { vehicleId } = player.state;
    if (vehicleId === null) return Math.hypot(x - shop.x, z - shop.z) < GARAGE.door ? 'foot' : null;
    if (Math.hypot(x - shop.x, z - shop.z) > GARAGE.wall && Math.hypot(x - kerb.x, z - kerb.z) > GARAGE.kerb) return null;
    // The Haul Job starts at this kerb. The tow truck gets the job there, and the garage beside it or with a car on its hook.
    const { start } = ctx.runs.plans.tow;
    const forJob = typeOf(vehicleId) === WORLD.workhorse && ctx.towing.state.vehicleId === null && Math.hypot(x - start.x, z - start.z) < RUNS.startReach;
    return forJob || race.atStart ? null : 'car';
  };
  const fade = (act) => {
    dark = GARAGE.dark;
    then = act;
    veiled = true;
    snapTransform(player.transform); // it stands still from now on
    ctx.hud.fade(true);
  };
  const lift = () => {
    veiled = false;
    ctx.hud.fade(false);
  };
  /** Show a car in the room. Its body stays in the street, and it is put back there before the city goes on. */
  const bring = (id, at) => {
    const t = entities.get(id, 'transform');
    const vehicle = entities.get(id, 'vehicle');
    back.moved.push({ id, position: t.current.position.clone(), rotation: t.current.rotation.clone() });
    const { x, y, z, yaw } = room.stand(at, vehicle.type);
    t.current.position.set(x, y, z);
    t.current.rotation.setFromAxisAngle(UP, yaw);
    snapTransform(t);
    vehicle.stale = true;
  };
  /** Those cars of the player that wait here, in their bays. */
  const fill = () => {
    for (const [key, car] of owned.waiting) {
      if (bays.length === ledger.places) return;
      if (bays.some((bay) => bay.key === key)) continue;
      const at = room.bays.find((n) => !bays.some((bay) => bay.at === n));
      bays.push({ key, id: owned.show(key, room.stand(at, car.type)), type: car.type, at });
    }
  };
  const enter = () => {
    room.open();
    ctx.save.sync(); // another tab may have bought one
    room.setPlaces(ledger.places);
    const { vehicleId } = player.state;
    const { truckId, vehicleId: onHook } = ctx.towing.state;
    if (vehicleId !== null) player.exitCar();
    const { x, y, z } = player.transform.current.position;
    Object.assign(back, { x, y: y - player.feet, z, yaw: player.state.yaw });
    // What belongs to the player goes to its bay, but a truck with somebody else's car on its hook waits with it.
    back.hooked = vehicleId !== null && truckId === vehicleId ? onHook : null;
    if (back.hooked !== null && owned.keyOf(back.hooked)) {
      owned.store(back.hooked);
      back.hooked = null;
    }
    back.guest = vehicleId;
    if (vehicleId !== null && owned.keyOf(vehicleId) && back.hooked === null) {
      owned.store(vehicleId);
      back.guest = null;
    }
    if (back.guest !== null) bring(back.guest, room.guest);
    if (back.hooked !== null) bring(back.hooked, room.hooked);
    fill();
    const { start } = room;
    player.teleport(start.x, start.y + 0.05, start.z);
    player.face(start.yaw);
    ctx.cameraRig.face(start.yaw);
    ctx.focus.velocity.set(0, 0, 0);
    inside = true;
    ctx.physics.step(); // so that what stands there now is solid
  };
  /** @param {number | null} id the car that came in with the player @param {string | null} key or one of the player's own */
  const leave = (id, key = null) => {
    for (const bay of bays) owned.hide(bay.id);
    bays.length = 0;
    for (const { id: car, position, rotation } of back.moved) {
      const t = entities.get(car, 'transform');
      t.current.position.copy(position);
      t.current.rotation.copy(rotation);
      snapTransform(t);
      entities.get(car, 'vehicle').stale = true;
    }
    back.moved.length = 0;
    for (const at of [...room.bays, room.guest, room.hooked]) room.stand(at, null);
    inside = armed = false;
    spot = null;
    player.teleport(back.x, back.y, back.z);
    let { yaw } = back;
    if (key !== null) {
      id = owned.takeOut(key, kerb);
      const { x, y, z } = entities.get(id, 'transform').current.position;
      player.teleport(x, y, z);
    }
    if (id !== null) {
      const { x, y, z, w } = entities.get(id, 'transform').current.rotation;
      yaw = yawOf(-2 * (x * z + w * y), -(1 - 2 * (x * x + y * y)));
      player.enterCar(id);
    }
    player.face(yaw);
    ctx.cameraRig.face(yaw);
  };
  /** What came in and has no papers yet: a car on the hook goes before the truck, but not one that nobody can own. */
  const onOffer = () => {
    const came = [back.hooked, back.guest].filter((id) => id !== null && !owned.keyOf(id));
    return came.find((id) => canOwn(typeOf(id))) ?? came[0] ?? null;
  };
  /** With the setting on, nothing here costs money. */
  const isFree = () => Boolean(ctx.settings?.values.freeGarage);
  const priceOf = (id) => (isFree() ? 0 : Math.round(OWNING.price[typeOf(id)] * (id === back.hooked ? OWNING.towed : 1)));
  const repairCost = (car) => (isFree() ? 0 : repairPrice(car));
  const paintCost = (car) => (isFree() ? 0 : OWNING.paint[car.type]);
  const placeCost = () => (isFree() ? 0 : ledger.nextPlace);
  /** The papers: from now on it is the player's, and the city gets its own car back. */
  const buy = async (id) => {
    const type = typeOf(id);
    const price = priceOf(id);
    const { slot, damage } = entities.get(id, 'vehicle');
    busy = true;
    try {
      if (!await ledger.buy({ type, color: slot.color.getHex(), wear: wearOf(damage), ...(price ? {} : { free: 1 }) }, price)) {
        ctx.hud.toast('Another tab was quicker. Nothing was bought here', 5);
        return;
      }
    } finally {
      busy = false;
    }
    const hooked = id === back.hooked;
    if (hooked) ctx.towing.release();
    back[hooked ? 'hooked' : 'guest'] = null;
    room.stand(hooked ? room.hooked : room.guest, null);
    back.moved.splice(back.moved.findIndex((m) => m.id === id), 1);
    owned.onlyOne();
    if (!ctx.traffic.takeBack(id)) {
      entities.get(id, 'vehicle').stolen = false;
      vehicles.returnHome(id);
    }
    fill();
    ctx.physics.step();
    if (price) ctx.events.emit('money_changed', { sum: -price, money: ledger.money, reason: 'papers' });
    ctx.events.emit('car_bought', { type, towed: hooked, price });
    if (ledger.stored) ctx.hud.toast(`The ${CAR_NAMES[type]} is yours. It waits here, in every city`, 5);
    else ctx.hud.toast(MONEY_NOT_KEPT, 6);
  };
  const atClosed = () => {
    const price = placeCost();
    if (ledger.money < price) return { say: `This place costs ${formatPrice(price)}. You have ${formatMoney(ledger.money)}` };
    return { say: `One more place for a car: ${formatPrice(price)}`, does: 'Buy', act: () => void garage.addPlace(price) };
  };
  /** What is paid back for one: nothing where nothing was paid, or the free garage would be a source of money. */
  const worthOf = (car) => (car.free ? 0 : Math.round(OWNING.price[car.type] * OWNING.giveUp));
  const atBench = () => (ledger.cars.length ? { say: 'Look after your cars', does: 'Your cars', act: () => ctx.openCars() } : { say: 'Here you look after cars of your own' });
  const atDesk = () => {
    const id = onOffer();
    if (id === null) return { ...(ledger.cars.length ? atBench() : null), say: `Bring a car, and you can buy its papers here${ledger.cars.length ? '. Look after your cars' : ''}` };
    const type = typeOf(id);
    if (!canOwn(type)) return { say: `Nobody sells papers for the ${CAR_NAMES[type]}` };
    if (WORLD.specials.includes(type) && ledger.owns(type)) return { ...atBench(), say: `There is only one ${CAR_NAMES[type]}, and it is yours already. Look after your cars` };
    if (!ctx.deeds.isOpen(type)) return { ...(ledger.cars.length ? atBench() : null), say: `No papers for the ${CAR_NAMES[type]} yet: it wants a deed first. Menu, Goals knows a rumour` };
    if (ledger.cars.length >= ledger.places) {
      const next = ledger.nextPlace === null ? '' : ` or buy a place for ${formatPrice(placeCost())}`;
      return { ...atBench(), say: `All ${ledger.places} places are taken. Look after your cars${next}` };
    }
    const price = priceOf(id);
    const what = `papers for the ${CAR_NAMES[type]}${id === back.hooked ? ', towed in' : ''}: ${formatPrice(price)}`;
    return ledger.money < price ? { say: `The ${what}. You have ${formatMoney(ledger.money)}` } : { say: `Buy the ${what}`, does: 'Buy', act: () => fade(() => buy(id)) };
  };
  /** What the player stands at in the room: the nearest thing that can be used. */
  const look = () => {
    const { x, z } = player.transform.current.position;
    let best = null;
    let least = GARAGE.near;
    const offer = (far, make) => {
      if (far >= least) return;
      least = far;
      best = make;
    };
    const near = ({ x: px, z: pz }) => Math.hypot(x - px, z - pz);
    const { guest } = back;
    if (guest !== null) offer(room.apart(room.guest, typeOf(guest), x, z), () => ({ say: `Drive the ${CAR_NAMES[typeOf(guest)]} out`, does: 'Drive', act: () => fade(() => leave(guest)) }));
    for (const { key, type, at } of bays) offer(room.apart(at, type, x, z), () => ({ say: `Drive your ${CAR_NAMES[type]} out`, does: 'Drive', act: () => fade(() => leave(null, key)) }));
    for (const at of room.bays) if (at >= ledger.places) offer(near(room.barrier(at)), atClosed);
    offer(near(room.door), () => ({ say: 'Back to the street', does: 'Leave', act: () => fade(() => leave(null)) }));
    offer(near(room.desk), atDesk);
    offer(near(room.bench), atBench);
    return best?.() ?? null;
  };

  const garage = {
    get inside() {
      return inside;
    },
    room,
    repairCost,
    paintCost,
    worthOf,
    /** What may wait here although there is no bay left for it: the page about the cars leads to all of them. @returns {boolean} */
    stands: (key) => bays.some((bay) => bay.key === key),
    /** Drive one of the player's cars out, from the page about them. */
    takeOut(key) {
      if (inside && dark <= 0 && !busy && ledger.cars.some(([k]) => k === key)) fade(() => leave(null, key));
    },
    /**
     * Repair or paint a car that stands here.
     * @param {{ wear?: null, color?: number }} what @param {number} shown the price the player has agreed to @returns {Promise<boolean>}
     */
    async work(key, what, shown) {
      if (!owned.waiting.some(([k]) => k === key)) return false;
      const cost = () => {
        const car = ledger.cars.find(([k]) => k === key)?.[1];
        const now = !car ? NaN : 'wear' in what ? repairCost(car) : paintCost(car);
        return now > shown ? NaN : now; // it was damaged again in another tab
      };
      const { money } = ledger;
      if (!await ledger.work(key, what, cost)) return false;
      if (bays.some((bay) => bay.key === key)) owned.renew(key);
      if (ledger.money !== money) ctx.events.emit('money_changed', { sum: ledger.money - money, money: ledger.money, reason: 'wear' in what ? 'repair' : 'paint' });
      return true;
    },
    /** What the next place costs now, null: there is no more. */
    get placeCost() {
      return ledger.nextPlace === null ? null : placeCost();
    },
    /** @param {number} shown the price the player has agreed to @returns {Promise<boolean>} */
    async addPlace(shown) {
      if (busy || ledger.nextPlace === null) return false;
      busy = true;
      try {
        if (!await ledger.addPlace(() => (placeCost() > shown ? NaN : placeCost()))) return false;
      } finally {
        busy = false;
      }
      room.setPlaces(ledger.places);
      if (inside) fill();
      if (inside) ctx.physics.step();
      if (shown) ctx.events.emit('money_changed', { sum: -shown, money: ledger.money, reason: 'place' });
      ctx.hud.toast(`There is room for ${ledger.places} cars now`, 4);
      return true;
    },
    /** Give one up for part of its price. @returns {Promise<boolean>} */
    async giveUp(key) {
      const car = ledger.cars.find(([k]) => k === key)?.[1];
      if (!car) return false;
      const sum = worthOf(car);
      if (!await ledger.giveUp(key, sum)) return false;
      const at = bays.findIndex((bay) => bay.key === key);
      if (at >= 0) {
        const [bay] = bays.splice(at, 1);
        room.stand(bay.at, null);
        owned.hide(bay.id);
        fill();
        ctx.physics.step();
      }
      owned.note(); // if it is in the streets
      if (sum) ctx.events.emit('money_changed', { sum, money: ledger.money, reason: 'given_up' });
      return true;
    },
    /** Height of its floor, for whatever must not go below the ground. */
    floor: room?.y ?? 0,
    /** The garage has this place for itself now: no activity starts here. */
    get claims() {
      return here !== null || dark > 0;
    },
    /** What the button of touch control does here, or ''. */
    get does() {
      return inside ? spot?.does ?? '' : here === 'foot' && !ctx.police.hunting ? 'Garage' : '';
    },
    /** What the prompt says, or ''. */
    prompt() {
      const key = input.source === 'touch' ? '' : `${input.label('interact')}  `;
      if (inside) return dark <= 0 && spot ? (spot.act ? key : '') + spot.say : '';
      if (!here || dark > 0) return '';
      if (ctx.police.hunting) return HUNTED;
      return here === 'foot' ? `${key}Go into the garage` : armed ? `${shop.name}: stop here for the garage` : '';
    },
    /** The player presses the key for doors, with no car beside them. */
    act() {
      if (dark > 0) return;
      if (inside) spot?.act?.();
      else if (here === 'foot' && !ctx.police.hunting) fade(enter);
    },
    /** While the city goes on. */
    fixedUpdate(dt) {
      if (!shop) return;
      const busy = race.active || ctx.runs.active || ctx.vitals.down;
      here = busy ? null : atDoor();
      if (dark > 0) {
        if (!here || ctx.police.hunting) {
          dark = 0;
          lift();
        } else if ((dark -= dt) <= 0) then();
        return;
      }
      // Whoever has just finished something here, or got a new colour, wants to drive on.
      if (busy || ctx.police.level) armed = false;
      else if (here !== 'car' && player.state.vehicleId !== null) armed = true;
      const { drivenId } = vehicles;
      const still = here === 'car' && armed && !ctx.police.hunting && Math.abs(entities.get(drivenId, 'vehicle').speed) < GARAGE.still && !vehicles.isFlipped(drivenId);
      stood = still ? stood + dt : 0;
      if (stood < GARAGE.seconds) return;
      stood = 0;
      vehicles.holdStill(GARAGE.dark + 0.2);
      fade(enter);
    },
    /** In place of the whole city, while the player is in the room. */
    step(dt) {
      if (busy) return;
      if (dark > 0) {
        if ((dark -= dt) > 0) return;
        then();
        if (!inside && !busy) lift();
        return;
      }
      if (shown && veiled) lift();
      spot = look();
      player.fixedUpdate(dt);
      // There is no step of the physics in here, which would move the city: only the player goes to the new place.
      player.collider.parent().setTranslation(player.transform.current.position, false);
      ctx.physics.world.propagateModifiedBodyPositionsToColliders();
    },
    /** Before a frame is drawn. @param {boolean} street the start menu shows the street, wherever the player is */
    show(street) {
      if (inside && !street) player.character.root.traverse((o) => o.layers.enable(INDOORS));
      if (shown === (inside && !street)) return;
      shown = inside && !street;
      ctx.camera.layers.set(shown ? INDOORS : 0);
      vehicles.visuals.setLevel(shown ? room.y : null);
      ctx.world.setIndoors(shown ? room.y : null);
    },
  };
  return garage;
}
