import { POLICE, REACT } from '../config.js';
import { createRng } from '../core/rng.js';
import { BODIES } from '../vehicles/car-models.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (person, x, z) => Math.atan2(-(x - person.x), -(z - person.z));

/**
 * What somebody does about something they notice, by who they are. The same event gives different answers.
 * @param {string} kind 'horn' | 'near' | 'crash' | 'theft' | 'hit' | 'reckless'
 * @param {{ brave: number, patient: number, curious: number }} temper 0..1 each
 * @param {number} distance metres
 * @param {number} wary 0..1, how much has already happened to them lately
 * @returns {'look' | 'back' | 'shout' | 'flee' | 'film' | 'help'}
 */
export function answer(kind, temper, distance, wary = 0) {
  const brave = temper.brave - wary * 0.35;
  if (kind === 'horn') return 'look';
  if (kind === 'near') return brave < 0.22 ? 'flee' : temper.patient < 0.55 ? 'shout' : 'back';
  if (kind === 'reckless') return brave < 0.3 ? 'flee' : 'back';
  if (kind === 'hit' && temper.brave > 0.6 && distance < 22) return 'help';
  if (brave < (distance < 9 ? 0.34 : 0.18)) return 'flee';
  if (kind === 'theft' && temper.brave > 0.78 && distance < 12) return 'shout';
  if (temper.curious > (kind === 'crash' ? 0.6 : 0.5)) return 'film';
  return 'look';
}

/**
 * How people answer to what happens in the street: horns, near misses, crashes, thefts, somebody knocked down. Everything arrives as an event with a place;
 * who is near enough and could notice answers after a moment, and remembers it for a while. Also falls: at most a few people lie at once.
 */
export function createReactions(ctx, walkers, { traffic }) {
  const { events } = ctx;
  const rng = createRng(ctx.plan.seed, 'reactions');
  const stops = [];
  const waiting = []; // answers that come in a moment
  const passed = new Map(); // person -> time of the last near miss
  const touches = []; // each person in or just beside a car that touched them: one event until they are apart
  let time = 0;
  let down = 0;
  let honking = false;

  const say = (person, id, strength = 1) => events.emit('person_called', { pedestrianId: person.id, sound: id, strength, position: { x: person.x, y: person.y + 1.6, z: person.z } });
  const voice = (person, id) => `${id}-${ctx.people?.others && /dress|cardigan|linen|blazer/.test(ctx.people.others[person.look % ctx.people.others.length]) ? 'high' : 'low'}`;

  const begin = (person, kind, x, z, seconds) => {
    Object.assign(person, { react: kind, reactUntil: time + seconds, reactX: x, reactZ: z, reactAt: time });
  };
  const end = (person) => {
    person.react = null;
    person.hurry = 1;
    if (person.active && person.act !== 'sit') walkers.goOn(person);
  };
  const act = (person, kind, x, z) => {
    if (person.react === 'call' && kind !== 'flee') return; // on the phone: only fear ends that
    if (!person.active || person.act === 'down' || person.react === 'flee' || person.react === 'dodge' || person.react === 'help') return;
    const onRoad = walkers.onRoad(person);
    if (person.act === 'sit' && kind !== 'flee' && kind !== 'film' && kind !== 'help' && kind !== 'call') {
      if (kind === 'shout') say(person, voice(person, 'shout'), 0.8);
      return; // from the chair
    }
    if (kind === 'flee') {
      if (rng.chance(0.5)) say(person, voice(person, 'gasp'));
      begin(person, 'flee', x, z, rng.range(...REACT.flee.seconds));
      person.hurry = REACT.flee.speed / person.pace;
      walkers.runFrom(person, x, z);
      return;
    }
    if (onRoad) {
      person.hurry = 1.5; // off the street first
      if (kind === 'shout') say(person, voice(person, 'shout'));
      begin(person, 'hurry', x, z, 3);
      return;
    }
    if (kind === 'shout') say(person, voice(person, 'shout'));
    if (kind === 'back' && rng.chance(0.4)) say(person, voice(person, 'gasp'), 0.7);
    begin(person, kind, x, z, rng.range(...(REACT[kind]?.seconds ?? REACT.look.seconds)));
    if (kind === 'treat') walkers.leave(person);
    if (kind === 'help') {
      person.hurry = 1.7;
      walkers.leave(person);
    }
  };

  /** Something happened: everybody near enough answers, each after a moment of their own. */
  const spread = (kind, x, z, { reach = REACT.reach[kind], except = null, weight = 1 } = {}) => {
    for (const person of walkers.active) {
      if (person === except) continue;
      const far = Math.hypot(person.x - x, person.z - z);
      if (far > reach) continue;
      // Seen if it is in front; heard anyway when it is close.
      const ahead = Math.cos(wrap(toward(person, x, z) - person.yaw));
      if (ahead < -0.2 && far > reach * 0.55) continue;
      if (kind === 'horn' && !rng.chance(0.6 * weight)) continue;
      const wary = Math.max(0, Math.min(1, person.wary ?? 0));
      const what = answer(kind, person.temper, far, wary);
      person.wary = Math.min(1, wary + REACT.memory[kind]);
      waiting.push({ at: time + rng.range(...REACT.delay) + far * 0.012, person, trips: person.life, what, x, z });
    }
  };

  const touchOf = (person, car) => touches.find((touch) => touch.person === person && touch.car === car);
  /** The side of a car somebody is nearer to: 1 or -1. */
  const sideOf = (person, car) => Math.sign((person.z - car.z) * car.dirX - (person.x - car.x) * car.dirZ) || 1;
  /** As long as somebody stands inside a car's outline they are pushed out, evenly and always to the same side. */
  const keepTouches = (dt) => {
    for (let i = touches.length - 1; i >= 0; i--) {
      const { person, car, side } = touches[i];
      if (car.listed && inside(person, car, REACT.touch.room)) {
        touches[i].at = time;
        if (person.act === 'down') continue;
        person.x += -car.dirZ * side * REACT.touch.speed * dt;
        person.z += car.dirX * side * REACT.touch.speed * dt;
      } else if (time - touches[i].at > REACT.touch.apart) touches.splice(i, 1);
    }
  };
  /** A car touches somebody it did not touch a moment ago. */
  const knockDown = (person, car, speed) => {
    touches.push({ person, car, side: sideOf(person, car), at: time });
    const { dirX, dirZ } = car;
    const sign = Math.sign(car.speed) || 1;
    const push = Math.min(REACT.fall.push, speed * 0.55);
    events.emit('pedestrian_hit', { pedestrianId: person.id, vehicleId: car.id, impulse: speed * 70, position: { x: person.x, y: person.y, z: person.z } });
    if (down >= REACT.fall.most || speed < REACT.fall.least) {
      dodge(person, car); // only pushed aside
      return;
    }
    fall(person, dirX * sign * push, dirZ * sign * push, speed);
    say(person, voice(person, 'gasp'));
  };
  /** To the ground, on after a while. @param {number} hurt m/s of the blow */
  const fall = (person, vx, vz, hurt) => {
    walkers.leave(person);
    walkers.part(person);
    down += 1;
    // On the back when it comes from the front.
    const from = Math.cos(wrap(Math.atan2(-vx, -vz) - person.yaw));
    Object.assign(person, {
      act: 'down', react: 'down', line: null, legs: [], leg: null, slideX: vx, slideZ: vz, falls: 0, fallsTo: from > 0 ? -1 : 1, seated: 0, v: 0, why: 'fell',
      stage: 'falls', stageUntil: time + REACT.fall.seconds + 0.05, badly: hurt > 9 || (hurt > 6 && person.temper.brave < 0.5), kind: 'step',
    });
  };
  const dodge = (person, car) => {
    if (person.act === 'down' || person.react === 'dodge') return;
    const side = sideOf(person, car);
    walkers.leave(person);
    walkers.part(person);
    person.dodgeX = -car.dirZ * side;
    person.dodgeZ = car.dirX * side;
    person.line = null;
    person.act = 'walk';
    begin(person, 'dodge', car.x, car.z, REACT.dodge.seconds);
    if (rng.chance(0.6)) say(person, voice(person, 'gasp'));
  };

  const inside = (person, car, room) => {
    const [dx, dz] = [person.x - car.x, person.z - car.z];
    return Math.abs(dx * car.dirX + dz * car.dirZ) < car.half + room && Math.abs(dz * car.dirX - dx * car.dirZ) < car.wide + room;
  };
  /** Cars that come too close: jump aside, or not in time. */
  const watchCars = () => {
    const driven = ctx.vehicles.drivenId;
    for (const car of traffic?.others ?? []) {
      if (car.person) continue;
      const speed = Math.abs(car.speed);
      if (speed < 1.2) continue;
      const mine = car.id === driven;
      if (!mine && speed < 2.5) continue;
      const siren = !mine && Boolean(car.vehicle?.siren);
      const [vx, vz] = [car.dirX * Math.sign(car.speed), car.dirZ * Math.sign(car.speed)];
      for (const person of walkers.active) {
        const [dx, dz] = [person.x - car.x, person.z - car.z];
        if (Math.abs(dx) > 26 || Math.abs(dz) > 26 || person.act === 'down') continue;
        if (touchOf(person, car)) continue;
        if (inside(person, car, REACT.touch.room)) {
          knockDown(person, car, speed);
          continue;
        }
        if (!mine && !siren) continue; // drivers in the traffic keep to the road and brake
        const along = dx * vx + dz * vz - car.half;
        const across = Math.abs(dz * vx - dx * vz) - car.wide;
        if (along < -car.half * 2 || across > 3) continue;
        const seconds = along / speed;
        if (siren) {
          // Everybody hears it coming.
          if (across < POLICE.care.across && along > -car.half && seconds < POLICE.care.jump && speed > 3 && (person.lateFor ?? 0) < time) {
            person.lateFor = time + 1;
            dodge(person, car);
          }
          continue;
        }
        const onRoad = walkers.onRoad(person);
        const quick = 0.55 + person.temper.brave * 0.5 + (person.wary ?? 0) * 0.3;
        if (across < 0.7 && along > 0 && seconds < quick + 0.35 && speed > 3 && person.react !== 'dodge' && (person.lateFor ?? 0) < time) {
          // Not everybody sees it coming.
          person.lateFor = time + 1.5;
          if (rng.chance(speed > 16 ? 0.72 : 0.9)) dodge(person, car);
        } else if (across < (onRoad ? 1.6 : 1.4) && speed > 8 && along < 1 && time - (passed.get(person) ?? -99) > 6) {
          passed.set(person, time);
          events.emit('near_miss', { pedestrianId: person.id, vehicleId: car.id, speed, position: { x: person.x, y: person.y, z: person.z } });
        }
      }
    }
  };

  /** Traffic can hit the player on foot. */
  let spared = 0;
  const watchPlayer = () => {
    const own = walkers.player;
    if (!own.listed || time < spared) return;
    for (const car of traffic?.others ?? []) {
      if (car.person || !car.car || car.speed < REACT.player.least || !inside(own, car, 0.32)) continue;
      const [dx, dz] = [own.x - car.x, own.z - car.z];
      if ((dx * car.dirX + dz * car.dirZ) < car.half * 0.4) continue; // walked into its side
      spared = time + 1.2;
      const push = car.speed * 0.75;
      ctx.player.shove?.(car.dirX * push, Math.min(3.2, 1 + car.speed * 0.16), car.dirZ * push);
      ctx.vitals?.health.damage((car.speed - REACT.player.least) * REACT.player.each, 'car');
      events.emit('player_hit', { vehicleId: car.id, speed: car.speed, position: { x: own.x, y: 1, z: own.z } });
      spread('hit', own.x, own.z);
      return;
    }
  };

  const face = (person, x, z, dt) => {
    person.yaw = wrap(person.yaw + Math.max(-6 * dt, Math.min(6 * dt, wrap(toward(person, x, z) - person.yaw))));
  };
  const lie = (person, dt) => {
    const slow = Math.max(0, 1 - dt * 3.2);
    person.x += person.slideX * dt;
    person.z += person.slideZ * dt;
    person.slideX *= slow;
    person.slideZ *= slow;
    const next = (stage, seconds) => {
      person.stage = stage;
      person.stageUntil = time + seconds;
    };
    if (person.stage === 'falls') {
      person.falls = Math.min(1, person.falls + dt / REACT.fall.seconds);
      if (time > person.stageUntil) next('lies', rng.range(...REACT.fall.lies));
    } else if (person.stage === 'lies') {
      person.why = 'lies on the ground';
      if (time > person.stageUntil) next('sits up', 0.9);
    } else if (person.stage === 'sits up') {
      person.falls = Math.max(0, person.falls - dt / 0.9);
      person.seated = Math.min(1, person.seated + dt / 0.7);
      if (time > person.stageUntil) next('sits', person.badly ? REACT.fall.hurt : rng.range(...REACT.fall.sits));
    } else if (person.stage === 'sits') {
      person.falls = 0;
      person.why = person.badly ? 'is hurt and stays sitting' : 'sits on the ground';
      if (time > person.stageUntil || (person.badly && person.helped)) next('stands up', 1.1);
    } else {
      person.seated = Math.max(0, person.seated - dt / 1);
      if (time < person.stageUntil) return;
      down -= 1;
      person.helped = false;
      person.react = null;
      person.act = 'walk';
      person.wary = 1;
      const { brave } = person.temper;
      const car = person.robbed;
      person.robbed = null;
      if (car && brave > 0.55) {
        act(person, 'shout', car.x, car.z);
        person.reactUntil = time + 6;
      } else if (brave < 0.6) act(person, 'flee', person.x - person.slideX, person.z - person.slideZ + 0.1);
      else walkers.goOn(person);
    }
  };

  const reactions = {
    spread, act, fall, dodge,
    get down() {
      return down;
    },
    /** @returns {boolean} whether the reaction moves the person in this step */
    move(person, dt) {
      const { react } = person;
      if (person.act === 'down') {
        lie(person, dt);
        return true;
      }
      if (react === 'flee' || react === 'hurry') {
        if (time > person.reactUntil) {
          person.react = null;
          person.hurry = 1;
        }
        return false;
      }
      if (react === 'dodge') {
        const left = person.reactUntil - time;
        const speed = REACT.dodge.speed * Math.min(1, left / 0.25);
        person.x += person.dodgeX * speed * dt;
        person.z += person.dodgeZ * speed * dt;
        person.yaw = wrap(person.yaw + Math.max(-11 * dt, Math.min(11 * dt, wrap(Math.atan2(-person.dodgeX, -person.dodgeZ) - person.yaw))));
        if (left > 0) return true;
        begin(person, 'look', person.reactX, person.reactZ, 1.2);
        if (person.temper.patient < 0.6) act(person, 'shout', person.reactX, person.reactZ);
        return true;
      }
      if (person.seated > 0) {
        person.seated = Math.max(0, person.seated - dt / 0.6);
        return true;
      }
      if (time > person.reactUntil) {
        end(person);
        return true;
      }
      person.v = Math.max(0, person.v - 6 * dt);
      const far = Math.hypot(person.reactX - person.x, person.reactZ - person.z);
      if (react === 'help' && far > 1.3) {
        face(person, person.reactX, person.reactZ, dt);
        person.v = Math.min(3, far);
        person.x -= Math.sin(person.yaw) * person.v * dt;
        person.z -= Math.cos(person.yaw) * person.v * dt;
        person.why = 'comes to help';
        return true;
      }
      if (react === 'help') {
        person.why = 'helps';
        for (const other of walkers.active) if (other.act === 'down' && other.stage === 'sits' && Math.hypot(other.x - person.x, other.z - person.z) < 2.2 && time - person.reactAt > 6) other.helped = true;
      }
      if (react === 'treat' && far > 1) {
        // Over to the van, but never into the street, into it or into one another.
        const [ux, uz] = [(person.reactX - person.x) / far, (person.reactZ - person.z) / far];
        const step = Math.min(REACT.treat.speed, person.v + 6 * dt);
        const [nx, nz] = [person.x + ux * REACT.treat.room, person.z + uz * REACT.treat.room];
        let free = walkers.isPavement(nx, nz) && !person.close && !(traffic?.others ?? []).some((car) => car.listed && inside({ x: nx, z: nz }, car, 0.2));
        for (const other of free ? walkers.active : []) if (other !== person && Math.hypot(other.x - nx, other.z - nz) < 0.55) free = false;
        person.v = free ? step : 0;
        person.x += ux * person.v * dt;
        person.z += uz * person.v * dt;
      }
      if (react === 'back' && time - person.reactAt < 0.7) {
        // Two steps away from it, the eyes on it.
        const [ux, uz] = [(person.x - person.reactX) / Math.max(0.1, far), (person.z - person.reactZ) / Math.max(0.1, far)];
        if (walkers.isPavement(person.x + ux * 0.4, person.z + uz * 0.4)) {
          person.x += ux * 1.1 * dt;
          person.z += uz * 1.1 * dt;
        }
      }
      face(person, person.reactX, person.reactZ, dt);
      if (react !== 'help') person.why = { look: 'looks what happened', back: 'steps back', shout: 'shouts', film: 'films it', call: 'calls the police', treat: 'wants an ice cream' }[react] ?? react;
      return true;
    },
    /** Somebody is gone. */
    forget(person) {
      if (person.act === 'down') down -= 1;
      person.react = null;
      person.hurry = 1;
      person.robbed = null;
      person.helped = false;
      person.falls = 0;
      passed.delete(person);
      for (let i = touches.length - 1; i >= 0; i--) if (touches[i].person === person) touches.splice(i, 1);
    },
    fixedUpdate(dt) {
      time += dt;
      for (const person of walkers.active) if (person.wary > 0) person.wary = Math.max(0, person.wary - dt / REACT.forget);
      for (let i = waiting.length - 1; i >= 0; i--) {
        const one = waiting[i];
        if (one.at > time) continue;
        waiting.splice(i, 1);
        if (one.person.life === one.trips) act(one.person, one.what, one.x, one.z);
      }
      keepTouches(dt);
      watchCars();
      watchPlayer();
      const pressed = Boolean(ctx.input?.isHeld('horn')) && ctx.vehicles.drivenId !== null;
      if (pressed && !honking) {
        const { x, y, z } = ctx.entities.get(ctx.vehicles.drivenId, 'transform').current.position;
        events.emit('horn_sounded', { vehicleId: ctx.vehicles.drivenId, reason: 'player', seconds: 0.5, position: { x, y, z } });
      }
      honking = pressed;
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
  let lastCrash = -9;
  stops.push(
    events.on('horn_sounded', ({ position, reason }) => spread('horn', position.x, position.z, { weight: reason === 'player' ? 1.4 : 0.6 })),
    events.on('near_miss', ({ pedestrianId, position, vehicleId }) => {
      const person = walkers.people[pedestrianId];
      const car = traffic?.others.find((other) => other.id === vehicleId) ?? position;
      waiting.push({ at: time + rng.range(...REACT.delay), person, trips: person.life, what: answer('near', person.temper, 1, person.wary ?? 0), x: car.x, z: car.z });
      person.wary = Math.min(1, (person.wary ?? 0) + REACT.memory.near);
      spread('reckless', position.x, position.z, { except: person });
    }),
    events.on('vehicle_collided', ({ impulse, position }) => {
      if (impulse < REACT.crash || time - lastCrash < 1.5) return;
      lastCrash = time;
      spread('crash', position.x, position.z);
    }),
    events.on('driver_pulled_out', ({ vehicleId, position, passenger }) => {
      const { type } = ctx.entities.get(vehicleId, 'vehicle');
      const { rotation: r } = ctx.entities.get(vehicleId, 'transform').current;
      const [fx, fz] = [-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y))];
      const { width, eye } = BODIES[type];
      const out = [];
      for (const side of passenger ? [-1, 1] : [-1]) {
        // The driver sits on the left; a passenger leaves by the other door.
        const across = side * (width / 2 + 0.55);
        const [x, z] = [position.x - fz * across - fx * eye[2], position.z + fx * across - fz * eye[2]];
        const person = walkers.enterAt(x, z, Math.atan2(fz * side, -fx * side));
        if (!person) continue;
        out.push(person);
        person.y = person.before.y = walkers.isPavement(x, z) ? 0.15 : 0.02;
        if (side < 0) {
          fall(person, -fz * side * 3.4, fx * side * 3.4, 3);
          person.robbed = { x: position.x, z: position.z, vehicleId };
          say(person, voice(person, 'shout'));
        } else act(person, 'flee', position.x, position.z);
      }
      spread('theft', position.x, position.z, { except: out[0] ?? null });
    }),
    events.on('pedestrian_hit', ({ pedestrianId, position }) => spread('hit', position.x, position.z, { except: walkers.people[pedestrianId] })),
  );
  return reactions;
}
