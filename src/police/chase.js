import { POLICE } from '../config.js';
import { damp } from '../core/transform.js';
import { createRoadblock } from './roadblock.js';
import { createRng } from '../core/rng.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { createEngine } from '../vehicles/engine.js';
import { HANDLING } from '../vehicles/handling.js';

const { chase: C, care: N } = POLICE;
const DEG = Math.PI / 180;
const clamp = (v, least, most) => Math.max(least, Math.min(most, v));

const WAYS = [0, 0.2, -0.2, 0.42, -0.42, 0.7, -0.7, 1.05, -1.05]; // radians beside the straight way, tried in this order
/** Where each car of the chase wants to be, seen from the car it follows: metres ahead of it and to its right. */
const PLACES = [[-7.2, 0], [3.4, -2.9], [3.4, 2.9], [-7.5, -3.2], [-7.5, 3.2]];

/**
 * The police cars that are after the player. Far off they drive along the streets like the traffic, only faster and through red lights; close by they
 * follow what they see, or the trail of where they last saw it. They never ask where the player is: all of it comes from `police.lastSeen`.
 * @param {{ traffic: object, police: object, patrols: object, freeView: Function }} parts
 */
export function createChase(ctx, { traffic, police, patrols, freeView }) {
  const { plan, vehicles, entities } = ctx;
  const hunters = [];
  const trail = []; // where the player was seen, on a street, oldest first
  const road = {};
  let time = 0;
  let turn = 0; // whose eyes and whose route are due
  let calls = 0; // seconds until cars are called in again
  let wanted = 0;
  let fresh = 0; // seconds until the next one may be called in
  let reached = false; // somebody has been at the last known place, and nobody was there: from then on they look round it
  const guess = { x: 0, z: 0 };

  let walking = []; // officers who have got out: they see as well

  const place = (car) => car.transform.current.position;
  const onStreet = (x, z, slack = C.kerb) => nearestRoad(plan.network, x, z, road).beyond < slack;
  /** The most cars that may chase at once. */
  const most = () => Math.min(ctx.quality.police, C.cars[police.level]);

  /** What an officer sees now. The only place where the police look at the player. */
  const watch = (car) => {
    const at = ctx.focus.position;
    const from = place(car);
    const far = Math.hypot(at.x - from.x, at.z - from.z);
    const { drivenId } = vehicles;
    const { car: known } = police.lastSeen ?? {};
    const driven = drivenId === null ? null : entities.get(drivenId, 'vehicle');
    const color = driven?.slot.color?.getHex() ?? 0;
    // Somebody in another car, one of another colour or on foot, is only known from close by, unless they saw the change.
    const same = (driven ? known?.id === drivenId && known.color === color : known === null) || police.lastSeen?.seconds < C.change;
    const own = traffic.others.find((body) => (driven ? body.id === drivenId : body.person === ctx.player));
    const hides = police.phase !== 'chase' && Math.abs(own?.speed ?? 0) < 0.5;
    if (far > C.sight * (hides ? C.still : 1)) return;
    if (!same && far > (driven ? C.face.car : C.face.foot)) return;
    if (!freeView(from.x, from.y + 0.9, from.z, at.x, at.y + 0.6, at.z)) return;
    police.see({
      x: at.x, z: at.z, dirX: own?.dirX ?? 0, dirZ: own?.dirZ ?? 0, speed: own?.speed ?? 0,
      car: driven ? { id: drivenId, type: driven.type, color } : null,
    });
    reached = false;
    const last = trail.at(-1);
    if (onStreet(at.x, at.z) && (!last || Math.hypot(at.x - last.x, at.z - last.z) > C.crumb)) {
      trail.push({ x: at.x, z: at.z });
      if (trail.length > C.crumbs) trail.shift();
    }
  };

  /** Where the player may be now, going on as they were last seen: what an officer would reckon too. */
  const guessed = () => {
    const { x, z, dirX, dirZ, speed, seconds } = police.lastSeen;
    const far = speed * Math.min(C.reckon, seconds + 1.5);
    guess.x = x + dirX * far;
    guess.z = z + dirZ * far;
    return guess;
  };
  const send = (car) => {
    const to = guessed();
    Object.assign(car.hunt, { routed: time, sentX: to.x, sentZ: to.z, looks: reached });
    traffic.setUrgent(car, to, reached ? police.area?.r ?? 60 : 0);
  };
  const join = (car) => {
    hunters.push(car);
    car.vehicle.siren = true;
    Object.assign(car, { hunt: { stuck: 0, back: 0, tries: 0, blind: 0, crumb: -1, next: 0, aimX: 0, aimZ: 0, angle: 0, steps: 0, idle: 0, held: false, engine: createEngine(car.vehicle.type) } });
    send(car);
  };
  const leave = (car) => {
    if (hunters.includes(car)) hunters.splice(hunters.indexOf(car), 1);
    car.vehicle.siren = false;
    car.hunt = null;
    if (car.state === 'hunt' && !car.halt) traffic.rejoin(car);
    traffic.setUrgent(car, null);
  };
  const far = (car) => Math.hypot(place(car).x - guess.x, place(car).z - guess.z);
  const isAble = (car) => (car.state === 'drive' || car.state === 'parked' || car.state === 'hunt') && !car.outFor;

  /** Close enough, and with a way to it that needs no street map. */
  const canFollow = (car) => {
    const { lastSeen } = police;
    const from = place(car);
    if (!car.body || reached || Math.hypot(lastSeen.x - from.x, lastSeen.z - from.z) > C.near) return false;
    return aimOf(car) !== null;
  };
  /** What to steer at: the player as last seen, or the furthest place on the trail that can be reached straight. Off the street nobody follows. */
  const aim = { x: 0, z: 0, sees: false };
  const aimOf = (car) => {
    const { lastSeen } = police;
    const from = place(car);
    // On the street all the way there, never over a corner where people walk.
    const clear = (x, z) => {
      const parts = Math.max(1, Math.floor(Math.hypot(x - from.x, z - from.z) / 7));
      for (let i = 1; i < parts; i++) if (!onStreet(from.x + ((x - from.x) * i) / parts, from.z + ((z - from.z) * i) / parts)) return false;
      return freeView(from.x, from.y + 0.25, from.z, x, from.y + 0.25, z);
    };
    if (onStreet(lastSeen.x, lastSeen.z)) {
      if (clear(lastSeen.x, lastSeen.z)) return Object.assign(aim, { x: lastSeen.x, z: lastSeen.z, sees: true });
    } else if (road.beyond < C.beside) {
      // Beside the street: to the kerb next to it.
      const part = Math.max(0, road.segment.half - 1.6) / road.distance;
      const [x, z] = [road.x + (lastSeen.x - road.x) * part, road.z + (lastSeen.z - road.z) * part];
      if (clear(x, z)) return Object.assign(aim, { x, z, sees: true });
    }
    for (let i = trail.length - 1; i >= 0; i -= 1) {
      if (Math.hypot(trail[i].x - from.x, trail[i].z - from.z) < C.near && clear(trail[i].x, trail[i].z)) return Object.assign(aim, { x: trail[i].x, z: trail[i].z, sees: false });
    }
    return null;
  };

  /**
   * The most m/s with which a police car may go on past the people ahead of it, wherever they walk: other drivers look out only for those on the street.
   * Along the way it goes now and the one it turns to.
   */
  const STEP = 2.5; // metres between the points of the lane looked at
  const ahead = Array.from({ length: Math.ceil(N.reach / STEP) + 2 }, () => ({ x: 0, z: 0, dirX: 0, dirZ: 0 }));
  /** Metres kept to the side of somebody: more where they may be anywhere a moment later, little where they calmly walk along the pavement. */
  const roomFor = (person) => {
    if (person.react === 'dodge' || person.react === 'flee') return N.room + N.wild;
    return ctx.walkers.isPavement(person.x, person.z) ? N.kerb : N.room;
  };
  /** The same along its lane, round every bend and corner. */
  const careInLane = (car) => {
    const { position } = car.transform.current;
    const v = Math.max(4, car.v);
    let ready = false;
    let most = Infinity;
    for (const person of ctx.walkers?.active ?? []) {
      if (Math.abs(person.x - position.x) > N.reach || Math.abs(person.z - position.z) > N.reach || person.act === 'sit') continue;
      if (!ready) for (let i = 0; i < ahead.length; i++) car.way.point((i - 1) * STEP, ahead[i]);
      ready = true;
      const wide = car.width / 2 + roomFor(person);
      const [px, pz] = [-Math.sin(person.yaw) * person.v, -Math.cos(person.yaw) * person.v];
      for (let i = 0; i < ahead.length; i++) {
        const far = Math.max(0, (i - 1) * STEP);
        const seconds = Math.min(1.5, far / v);
        const [ox, oz] = [ahead[i].x - person.x, ahead[i].z - person.z];
        if (Math.min(Math.hypot(ox, oz), Math.hypot(ox - px * seconds, oz - pz * seconds)) > wide) continue;
        most = Math.min(most, Math.sqrt(N.slow * N.slow + 2 * N.brake * Math.max(0, far - car.length / 2 - 1)));
        break;
      }
    }
    return most;
  };
  const care = (car) => {
    const { position, rotation: r } = car.transform.current;
    const v = Math.max(0, car.v);
    const [fx, fz] = [-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y))];
    // The bend it drives, as one over its radius; 0.55 rad is as far as the wheels turn.
    const bend = Math.tan((car.controls?.steer ?? 0) * 0.55 * Math.max(0.12, 1 - v / 24)) / car.base;
    let most = car.state === 'drive' ? careInLane(car) : Infinity; // both: it leaves its lane a little in bends and round others
    for (const person of ctx.walkers?.active ?? []) {
      const [ox, oz] = [person.x - position.x, person.z - position.z];
      if (Math.abs(ox) > N.reach || Math.abs(oz) > N.reach || person.act === 'sit') continue;
      const along = ox * fx + oz * fz;
      if (along < -car.length / 2 || along > N.reach) continue;
      const across = oz * fx - ox * fz;
      const seconds = Math.min(1.5, Math.max(0, along) / Math.max(4, v));
      const drift = person.v * (-Math.cos(person.yaw) * fx + Math.sin(person.yaw) * fz) * seconds;
      const curve = (bend * along * along) / 2;
      // Whoever runs or jumps may be anywhere a moment later.
      const wide = car.width / 2 + roomFor(person);
      const left = Math.max(0, along - car.length / 2 - 1);
      // Straight on, or round the bend: whichever comes nearer to them, now or by the time it is there.
      const [a, b] = [Math.min(0, curve), Math.max(0, curve)];
      if (Math.max(across, across + drift) < a - wide || Math.min(across, across + drift) > b + wide) {
        // Not in its way, but a car that follows by eye may turn to them: then it must still be able to brake.
        if (car.state === 'hunt' && Math.abs(across) < wide + (N.turn * seconds * seconds) / 2) most = Math.min(most, Math.sqrt(N.may * N.may + 2 * N.brake * left));
        continue;
      }
      most = Math.min(most, Math.sqrt(N.slow * N.slow + 2 * N.brake * left));
    }
    return most;
  };

  /** Metres a car can go straight in one direction before it meets somebody; what it meets is in `met`. */
  const met = { body: null, person: false, speed: 0 };
  const freeWay = (car, dx, dz, most, gentle) => {
    const { position } = car.transform.current;
    const target = police.lastSeen.car?.id;
    let free = most;
    Object.assign(met, { body: null, person: false, speed: 0 });
    for (const body of traffic.others) {
      if (body.id === car.id || (body.id === target && !gentle)) continue;
      const [ox, oz] = [body.x - position.x, body.z - position.z];
      const along = ox * dx + oz * dz;
      if (along < 0 || along > most + 8) continue;
      const person = Boolean(body.person);
      const c = Math.abs(body.dirX * dx + body.dirZ * dz);
      const s = Math.sqrt(Math.max(0, 1 - c * c));
      const [long, wide] = person ? [0.4, 0.4] : [c * body.half + s * body.wide, s * body.half + c * body.wide];
      const speed = body.speed * (body.dirX * dx + body.dirZ * dz);
      // Where it will be to the side when this car gets there.
      const seconds = Math.min(1.2, along / Math.max(3, car.v));
      const across = oz * dx - ox * dz + body.speed * (body.dirZ * dx - body.dirX * dz) * seconds;
      if (Math.min(Math.abs(across), Math.abs(oz * dx - ox * dz)) > car.width / 2 + wide + (person ? C.room.person : C.room.car)) continue;
      let gap = Math.max(0, along - car.length / 2 - long - (person ? 2.2 : 0.6));
      if (speed < -1) gap *= Math.max(2, car.v) / (Math.max(2, car.v) - speed); // it comes towards this car
      if (gap < free) {
        free = gap;
        Object.assign(met, { body, person, speed: Math.max(0, speed) });
      }
    }
    return free;
  };
  const chooseWay = (car, dx, dz, away, gentle) => {
    const { position } = car.transform.current;
    const { hunt } = car;
    const reach = Math.max(3, Math.min(away, 8 + Math.max(0, car.v) * 1.6));
    let best = -Infinity;
    let angle = 0;
    for (const a of WAYS) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const [wx, wz] = [dx * c - dz * s, dx * s + dz * c];
      const free = freeWay(car, wx, wz, reach, gentle);
      const ahead = Math.min(8, reach);
      const off = !onStreet(position.x + wx * ahead, position.z + wz * ahead, 0.3);
      const score = (free / reach) * 10 - Math.abs(a) * 4 - Math.abs(a - hunt.angle) * 1.5 - (off ? 9 : 0);
      if (score > best) [best, angle] = [score, a];
      if (a === 0 && !off && free >= reach && !hunt.angle) break; // nothing in the way
    }
    hunt.angle = angle;
  };
  /** The speed at which it can still stop, or fall in, behind what is on the way to a point. */
  const brakeFor = (car, x, z, gentle, people = false) => {
    const { position } = car.transform.current;
    const [dx, dz] = [x - position.x, z - position.z];
    const far = Math.hypot(dx, dz) || 1;
    const reach = 9 + Math.max(0, car.v) * 1.8;
    const free = freeWay(car, dx / far, dz / far, reach, gentle);
    if (people) return met.person ? Math.sqrt(2 * 5.5 * free) : Infinity;
    car.hunt.met = met.body ? `${met.person ? 'person' : met.body.car?.state ?? 'other'} ${free.toFixed(1)}` : '';
    car.hunt.held = free < 1.5 && !met.person;
    return free < reach ? Math.sqrt(met.speed * met.speed + 2 * 5.5 * free) : Infinity;
  };

  /** Somebody gets out, or is out: it stays where it is, also when the chase is over meanwhile. */
  const stand = (car) => {
    const { controls } = car;
    car.v = car.vehicle.speed;
    Object.assign(controls, { throttle: 0, steer: controls.steer * 0.9, slow: 6, wet: ctx.weather?.wet ?? 0, offRoad: false, standard: false, engine: null, harm: null });
    car.push = -1;
    vehicles.setDriver(car.id, controls);
  };
  /** One step of a car that follows by eye. */
  const follow = (car, dt) => {
    if (car.halt) return stand(car);
    if (!police.lastSeen || !car.hunt) return leave(car); // it was over in the middle of this step
    const { hunt, controls, vehicle } = car;
    const { lastSeen } = police;
    const { position, rotation: r } = car.transform.current;
    car.v = vehicle.speed;
    const [fx, fz] = [-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y))];
    if (1 - 2 * (r.x * r.x + r.z * r.z) < 0.5) return dropOut(car, 'on its side');
    hunt.next -= dt;
    if (hunt.next <= 0) {
      hunt.next = C.look;
      const found = aimOf(car);
      hunt.blind = found ? 0 : hunt.blind + C.look;
      if (found) [hunt.aimX, hunt.aimZ, hunt.sees] = [found.x, found.z, found.sees];
    }
    const far = Math.hypot(lastSeen.x - position.x, lastSeen.z - position.z);
    if (hunt.blind > C.blind || far > C.near * 1.4 || reached) {
      hunt.blind = 0;
      if (traffic.rejoin(car)) return undefined;
    }

    // Where to, and how fast.
    let { aimX: x, aimZ: z } = hunt;
    let top = HANDLING[vehicle.type].topSpeed / 3.6;
    const gentle = police.level < 2 || !lastSeen.car;
    const old = lastSeen.seconds > 1; // out of sight by now: to where it was, quickly
    if (hunt.sees && old) {
      const left = Math.hypot(x - position.x, z - position.z);
      if (left < C.there) reached = true;
      top = Math.min(top, Math.sqrt(C.enter * C.enter + 2 * 5 * left));
    } else if (hunt.sees) {
      const { dirX, dirZ, speed } = lastSeen;
      let [ahead, side] = PLACES[gentle ? 0 : hunters.indexOf(car) % PLACES.length];
      if (gentle) ahead = -C.keep;
      // In the box only at speeds at which nobody gets hurt.
      if (ahead > 0 && speed > C.boxed) [ahead, side] = [-8.5, side * 1.1];
      if (Math.abs(speed) < 1 && gentle) {
        const left = Math.hypot(x - position.x, z - position.z);
        if (left < C.keep) top = 0;
        else top = Math.min(top, Math.sqrt(2 * 4 * (left - C.keep)));
      } else {
        [x, z] = [x + dirX * ahead - dirZ * side, z + dirZ * ahead + dirX * side];
        const left = (x - position.x) * fx + (z - position.z) * fz;
        // Behind it: it turns round.
        if ((lastSeen.x - position.x) * fx + (lastSeen.z - position.z) * fz > 0) top = Math.min(top, Math.max(0, speed * (dirX * fx + dirZ * fz) + left * C.eager));
      }
    } else if (Math.hypot(x - position.x, z - position.z) < 5) top = 6;
    if (!onStreet(position.x, position.z, 0.6)) top = Math.min(top, C.pavement);
    if (car.officerOut) top = 0; // somebody has got out

    let careful = false;
    // Nobody is run over, and other cars are passed or waited for: the freest way of a few, never far from the straight one.
    const [ax, az] = [x - position.x, z - position.z];
    const away = Math.hypot(ax, az);
    hunt.steps -= 1;
    if (hunt.steps <= 0) {
      hunt.steps = 6;
      chooseWay(car, ax / (away || 1), az / (away || 1), away, gentle);
    }
    if (hunt.angle) {
      const [c, s] = [Math.cos(hunt.angle), Math.sin(hunt.angle)];
      const reach = Math.min(away, 12);
      [x, z] = [position.x + ((ax * c - az * s) / away) * reach, position.z + ((ax * s + az * c) / away) * reach];
    }
    top = Math.min(top, brakeFor(car, x, z, gentle));
    const slow = care(car);
    if (slow < top) [top, careful] = [slow, true];
    if (car.v > 0.2) {
      // Also for whoever is where the car is heading now, or turning to, and slowly wherever that is not the street: people walk there.
      const turned = controls.steer * 0.55;
      const [c, s] = [Math.cos(turned), Math.sin(turned)];
      const people = Math.min(brakeFor(car, position.x + fx * 10, position.z + fz * 10, gentle, true), brakeFor(car, position.x + (fx * c - fz * s) * 10, position.z + (fx * s + fz * c) * 10, gentle, true));
      top = Math.min(top, people);
      careful ||= people < Infinity;
      const soon = car.v * 0.7;
      if (!onStreet(position.x + fx * soon, position.z + fz * soon, 0.6)) top = Math.min(top, C.pavement);
    }

    // Steering as in the traffic: at a point ahead, seen from the rear axle.
    const [rx, rz] = [position.x - (fx * car.base) / 2, position.z - (fz * car.base) / 2];
    const [tx, tz] = [x - rx, z - rz];
    const reach = Math.max(2.5, Math.hypot(tx, tz));
    const right = (tz * fx - tx * fz) / reach;
    const front = (tx * fx + tz * fz) / reach;
    const h = HANDLING[vehicle.type];
    let steer = Math.atan((2 * car.base * right) / Math.min(reach, 14));
    if (front < 0) steer = Math.sign(right || 1) * h.steerLow * DEG; // it is behind: as tight as it goes
    top = Math.min(top, Math.sqrt((C.grip * reach) / (2 * Math.max(0.02, Math.abs(right)))));
    if (front < 0) top = Math.min(top, 6);

    // Up against something: back, the other way round, and on.
    if (hunt.back > 0) hunt.back = freeWay(car, -fx, -fz, 6, false) < 1.5 ? 0 : hunt.back - dt;
    else if ((top > 3 || (hunt.held && away > 3)) && Math.abs(car.v) < 0.5) {
      hunt.stuck += hunt.held ? dt / 2 : dt;
      if (hunt.stuck > C.stuck) {
        hunt.stuck = 0;
        hunt.back = 1.3;
        hunt.tries += 1;
        if (hunt.tries > C.tries) return dropOut(car, 'stuck');
      }
    } else hunt.stuck = 0;
    if (Math.abs(car.v) > 6) hunt.tries = 0;

    const fast = h.topSpeed / 3.6;
    const lock = h.steerHigh + (h.steerLow - h.steerHigh) * (1 - clamp(Math.abs(car.v) / (fast * 0.75), 0, 1)) ** 2;
    hunt.top = top;
    const wanted = clamp(steer / (lock * DEG), -1, 1);
    controls.steer = hunt.back > 0 ? -Math.sign(wanted || 1) : controls.steer + (wanted - controls.steer) * damp(14, dt);
    controls.wet = ctx.weather?.wet ?? 0;
    controls.offRoad = !plan.terrain.isPaved(position.x, position.z);
    controls.standard = hunt.engine.standard = true;
    controls.engine = hunt.engine;
    controls.harm = vehicle.damage?.harm ?? null;
    if (hunt.back > 0) {
      controls.throttle = -0.7;
      controls.slow = 0;
      car.push = 0;
    } else {
      const want = top - car.v;
      controls.throttle = want > 0.3 ? clamp(want * 0.5, 0.15, 1) : 0;
      controls.slow = want < -0.5 ? careful ? h.brake : clamp(-want * 2.4, 1, h.brake) : top < 0.5 ? 5 : 0;
      car.push = want < -0.5 ? -want : want;
    }
    vehicles.setDriver(car.id, controls);
    return undefined;
  };
  /** It has crashed, or cannot get on: it stays behind. */
  const dropOut = (car, why) => {
    car.outWhy = why;
    car.outFor = C.out;
    leave(car);
    traffic.stun(car, C.out);
  };

  traffic.setHunter(follow, care);
  const roadblock = createRoadblock(ctx, {
    traffic, police, rng: createRng(plan.seed, 'roadblock'),
    take(car) {
      const at = hunters.indexOf(car);
      if (at >= 0) hunters.splice(at, 1);
      Object.assign(car, { hunt: null, urgent: null });
    },
    /** From across the street straight after the player, or off once nobody looks. */
    release(car) {
      traffic.stun(car, 1.5);
      if (!police.hunting || !car.body || far(car) > C.near || hunters.length >= most()) return;
      join(car);
      traffic.pursue(car);
    },
  });
  return {
    hunters, trail, roadblock,
    /** @param {object[]} officers who are out of their cars */
    setWalking(officers) {
      walking = officers;
    },
    /** Police cars that should be on the street now, and where they are needed. */
    get wanted() {
      return police.hunting ? wanted : 0;
    },
    guess,
    fixedUpdate(dt) {
      time += dt;
      const { out } = patrols;
      for (const car of patrols.cars) if (car.outFor) car.outFor = Math.max(0, car.outFor - dt);
      const { area } = police;
      police.leaves(Boolean(area) && Math.hypot(ctx.focus.position.x - area.x, ctx.focus.position.z - area.z) > area.r);
      const eyes = out.length + walking.length;
      if (eyes && police.level) {
        const one = Math.floor(time * 60) % eyes;
        const who = one < out.length ? out[one] : walking[one - out.length];
        if (who.transform && (one < out.length || who.car)) watch(who);
      }
      if (!police.hunting || !police.lastSeen) {
        while (hunters.length) leave(hunters[0]);
        roadblock.end();
        reached = false;
        if (!police.level) trail.length = 0;
        return;
      }
      for (const car of [...hunters]) if (far(car) > C.lose || car.state === 'taken' || car.state === 'away' || car.state === 'stunned' || car.state === 'block') leave(car);
      guessed();
      // Those of the roadblock are taken from the number for this level, and one always stays behind the player.
      const spare = most() - 1 >= 2 ? patrols.cars.filter((car) => car.state === 'away' || (isAble(car) && far(car) > 60 && hunters.length > 1 && car !== hunters[0])) : [];
      roadblock.fixedUpdate(dt, spare);
      fresh -= dt;
      if (fresh <= 0) {
        // One more than there are, until there are enough. Those that have crashed do not count.
        const sound = out.filter((car) => !car.outFor).length;
        wanted = Math.min(most() + out.length - sound, out.length + 1);
        if (sound < most()) fresh = C.fresh;
      }
      calls -= dt;
      if (calls <= 0) {
        calls = 0.5;
        const limit = most() - (roadblock.now ? 2 : 0);
        while (hunters.length > limit) leave(hunters.at(-1));
        const free = out.filter((car) => isAble(car) && !hunters.includes(car) && far(car) < C.lose).sort((a, b) => far(a) - far(b));
        while (hunters.length < limit && free.length) join(free.shift());
      }
      if (!hunters.length) return;
      // One of them in each step: whether it can follow by eye now, else a new route.
      const car = hunters[turn++ % hunters.length];
      if (car.halt) return;
      if (car.state === 'drive') {
        car.hunt.idle = Math.abs(car.v) < 0.5 ? car.hunt.idle + hunters.length * dt : 0;
        if (car.hunt.idle > C.idle) {
          // It gets nowhere: another one comes.
          car.outFor = C.out;
          leave(car);
        } else if (canFollow(car)) traffic.pursue(car);
        else {
          const { x, z } = guessed();
          const { hunt } = car;
          if (far(car) < C.there || Math.hypot(place(car).x - police.lastSeen.x, place(car).z - police.lastSeen.z) < C.there) reached = true;
          if (time - hunt.routed > C.route && (hunt.looks !== reached || Math.hypot(x - hunt.sentX, z - hunt.sentZ) > C.moved)) send(car);
        }
      } else if (car.state === 'parked') car.wait = 0;
    },
  };
}
