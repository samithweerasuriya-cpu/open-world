import { OWNING } from '../config.js';
import { wearOf } from '../vehicles/damage.js';
import { rideHeight } from '../vehicles/car-physics.js';
import { snapTransform, yawOf } from '../core/transform.js';
import { CAR_NAMES } from '../names.js';
import { readWear } from './ledger.js';

const DEPOT = 7000; // metres to the south: where a car is that nobody sees, beyond those of the traffic

/**
 * The cars of the player as they are in this city: waiting in the garage, or out in the streets. The ledger knows what they are and in which
 * condition; here is which car of the game stands for each. Every visit begins with all of them in the garage.
 * The same car may be out in several tabs. Each writes only what happened to it there, and takes over what is newer in the ledger.
 * @param {{ now?: () => number }} [options] for tests
 */
export function createOwnedCars(ctx, { now = Date.now } = {}) {
  const { ledger, vehicles, entities, damage } = ctx;
  const ids = new Map(); // key in the ledger -> entity
  const out = new Map(); // the same, only those in the streets
  const known = new Map(); // key -> what the ledger said and what the car was like when this tab last read or wrote either
  const places = []; // for the maps
  const alone = new Map(); // key -> seconds the player has been far from it
  let due = OWNING.look;
  let feel = OWNING.notice;
  let alike = OWNING.notice;
  let awake = now(); // when this tab last went on: one that is hidden or paused does not

  const vehicleOf = (id) => entities.get(id, 'vehicle');
  const carOf = (key) => ledger.cars.find(([k]) => k === key)?.[1];
  const idOf = (key, car) => {
    if (!ids.has(key)) {
      const id = vehicles.add(car.type, car.color, DEPOT + ids.size * 10);
      vehicleOf(id).owned = key;
      ids.set(key, id);
    }
    return ids.get(key);
  };
  const PARTS = ['color', 'wear'];
  const textOf = ({ color, wear }) => ({ color: JSON.stringify(color), wear: JSON.stringify(wear ?? null) });
  const looksOf = (id) => {
    const { slot, damage: state } = vehicleOf(id);
    return { color: slot.color.getHex(), wear: readWear(wearOf(state)) };
  };
  /** From here on, the car and the ledger say the same. */
  const learn = (key, id, car) => known.set(key, { ledger: textOf(car), street: textOf(looksOf(id)), paid: car.paid ?? 0, felt: null, at: 0 });
  /** The car as the ledger knows it. */
  const put = (key, id, car) => {
    vehicles.visuals.setHidden(vehicleOf(id).slot, false, car.color);
    if (textOf(looksOf(id)).wear !== textOf(car).wear) damage.restore(id, car.wear);
    learn(key, id, car);
  };
  /** When this tab changed something, for the case that another one did so too. */
  const notice = (key, id) => {
    const last = known.get(key);
    const street = JSON.stringify(looksOf(id));
    if (last.felt !== null && last.felt !== street) last.at = now();
    last.felt = street;
  };
  /** Given up in another tab. Nobody is thrown out of it, but once it is left it is gone. */
  const gone = (key, id) => {
    if (id === vehicles.drivenId) return;
    letGo(id);
    out.delete(key);
    hide(id);
  };
  /**
   * What changed here since the last time goes into the ledger, what changed there comes onto the car. Colour and condition each by itself; where both changed
   * the newer one stays, but the work of the garage always does.
   */
  const note = (key, id) => {
    ctx.save.look();
    const car = carOf(key);
    if (!car) return void gone(key, id);
    const last = known.get(key);
    const looks = looksOf(id);
    const [street, there] = [textOf(looks), textOf(car)];
    const what = {};
    let take = false;
    for (const part of PARTS) {
      const mine = street[part] !== last.street[part];
      const theirs = there[part] !== last.ledger[part];
      if (theirs && (!mine || (car.paid ?? 0) > last.paid || car.at > (last.at || awake))) take = true;
      else if (mine) what[part] = looks[part];
    }
    if (Object.keys(what).length && !ledger.change(key, what, last.at || awake)) return;
    if (take) put(key, id, carOf(key));
    else learn(key, id, carOf(key));
  };
  /** Off the hook, before it loses its body. */
  const letGo = (id) => {
    const { truckId, vehicleId } = ctx.towing.state;
    if (id === truckId || id === vehicleId) ctx.towing.release();
    vehicles.setGuided(id, true);
  };
  const hide = (id) => {
    const vehicle = vehicleOf(id);
    damage.mend(id); // what is wrong with it is in the ledger
    vehicles.visuals.setHidden(vehicle.slot, true);
    const t = entities.get(id, 'transform');
    t.current.position.set(0, rideHeight(vehicle.type), DEPOT + id * 10);
    snapTransform(t);
    vehicle.stale = true;
  };

  /**
   * There is only one of each special: while the player owns it, the city has none. One somebody sits in goes when it is left, and it comes back with the next visit
   * at the earliest, after the player has given it up.
   */
  const onlyOne = () => {
    for (const id of vehicles.specials) {
      const vehicle = vehicleOf(id);
      if (vehicle.away || id === vehicles.drivenId || !ledger.owns(vehicle.type)) continue;
      letGo(id);
      hide(id);
      vehicle.away = true;
    }
  };

  /** Out of the depot, as the ledger knows it. */
  const fetch = (key) => {
    const car = carOf(key);
    const id = idOf(key, car);
    put(key, id, car);
    return id;
  };

  /** One that was simply left finds its way back. */
  const goHome = (key, id) => {
    const { x, z } = entities.get(id, 'transform').current.position;
    const far = id !== vehicles.drivenId && Math.hypot(x - ctx.focus.position.x, z - ctx.focus.position.z) > OWNING.left.far;
    alone.set(key, far ? (alone.get(key) ?? 0) + OWNING.look : 0);
    if (alone.get(key) < OWNING.left.seconds) return;
    ctx.hud?.toast(`Your ${CAR_NAMES[vehicleOf(id).type]} is back in the garage`, 5);
    owned.store(id);
  };

  const owned = {
    /** @returns {string | null} the car's key in the ledger, if it belongs to the player */
    keyOf: (id) => vehicleOf(id).owned,
    /** Those in the garage: [key, car], the oldest first. */
    get waiting() {
      return ledger.cars.filter(([key]) => !out.has(key));
    },
    /** Where those are that stand in the streets without the player, for the maps. */
    get places() {
      places.length = 0;
      for (const id of out.values()) if (id !== vehicles.drivenId) places.push(entities.get(id, 'transform').render.position);
      return places;
    },
    /** After the garage has worked on one that stands here. */
    renew(key) {
      if (!out.has(key) && carOf(key) && ids.has(key)) put(key, ids.get(key), carOf(key));
    },
    /** Set one down to be looked at only. @returns {number} its entity */
    show(key, { x, y, z, yaw }) {
      const id = fetch(key);
      vehicles.placeCar(id, x, y, z, yaw);
      return id;
    },
    hide,
    onlyOne,
    /** Into the streets, on the lane next to a point where there is room. */
    takeOut(key, { x, z, dirX, dirZ }) {
      for (const id of [...out.values()]) owned.store(id); // one at a time
      const id = fetch(key);
      vehicles.placeCar(id, x, rideHeight(vehicleOf(id).type), z, yawOf(dirX, dirZ));
      vehicles.returnToRoad(id);
      vehicles.setGuided(id, false);
      out.set(key, id);
      return id;
    },
    /** Back into the garage. */
    store(id) {
      const key = owned.keyOf(id);
      if (!out.has(key)) return;
      note(key, id);
      letGo(id);
      out.delete(key);
      alone.delete(key);
      hide(id);
    },
    /** What happened to those in the streets, every few seconds: the page may close at any time. */
    fixedUpdate(dt) {
      const time = now();
      if (time - awake > 2000 * OWNING.look) owned.note(); // it slept: whatever changed here did so before that
      awake = time;
      if ((alike -= dt) <= 0) {
        alike = OWNING.notice;
        onlyOne();
      }
      if (!out.size) return;
      if ((feel -= dt) <= 0) {
        feel = OWNING.notice;
        for (const [key, id] of out) notice(key, id);
      }
      if ((due -= dt) > 0) return;
      due = OWNING.look;
      for (const [key, id] of [...out]) goHome(key, id);
      owned.note();
    },
    /** Also when another tab has stored something, and when the page closes. */
    note() {
      for (const [key, id] of out) note(key, id);
    },
  };
  onlyOne();
  return owned;
}
