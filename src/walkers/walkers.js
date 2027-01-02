import * as THREE from 'three';
import { CROWD, DECK_HEIGHT, POLICE } from '../config.js';
import { createRng } from '../core/rng.js';
import { closestOn, pointAlong } from '../roads/polyline.js';
import { blockAt } from '../world/block-shapes.js';
import { createPavements } from './pavements.js';
import { createPlaces } from './places.js';

const HERE = 0.55; // metres at which a point counts as reached
const EDGE = 1.25; // metres from the middle of the pavement at which people wait to cross; the kerb is at 2
const SIDES = [-1.35, -1, -0.65, -0.3, 0, 0.3, 0.65, 1, 1.35]; // metres across the pavement somebody may walk at
const ROOM = [-3.6, -2.9, -2.3, -1.8, -1.4, -1, -0.5, 0, 0.5, 1, 1.4, 1.8, 2.3, 2.9, 3.6]; // on a crossing, where a car may stand on the stripes
const AHEAD = 4.5; // metres looked ahead for something in the way
const clamp = (v, least, most) => Math.max(least, Math.min(most, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** What each kind of place is good for, by hour, rain and night. @returns {number} 0 for never */
export function wishFor(type, hour, rain) {
  const open = hour >= 7.5 && hour < 21.5;
  if (type === 'window') return open ? 1 : 0.15;
  if (type === 'bench') return rain > 0.1 ? 0 : hour > 7 && hour < 22 ? 0.9 : 0.15;
  if (type === 'table') return rain > 0.1 ? 0 : open ? 1.6 : 0;
  if (type === 'stall') return hour >= 8 && hour < 19 && rain < 0.4 ? 1.4 : 0;
  if (type === 'stop') return hour >= 5 && hour < 24 ? (rain > 0.1 ? 1.6 : 0.7) : 0.1;
  return 0;
}

/** Share of the people out at a time of day. @param {number} minutes after midnight */
export function outAt(minutes, rain = 0) {
  const hour = (minutes / 60) % 24;
  const from = Math.floor(hour);
  const [a, b] = [CROWD.busy[from], CROWD.busy[(from + 1) % 24]];
  return (a + (b - a) * (hour - from)) * (1 - (1 - CROWD.rain) * Math.min(1, rain));
}

/**
 * People with somewhere to go. Each picks a real place that suits the hour and the weather, walks there along the pavements and over the
 * crossings, does what one does there, and goes on. They step round what stands in the way and round each other. Only data: walkers/look.js draws them.
 */
export function createWalkers(ctx, { sight, signals, traffic }) {
  const { plan } = ctx;
  const pavements = createPavements(plan);
  const places = [];
  const byChunk = new Map();
  let cellX, cellZ;
  function nearbyPlaces() {
    const x = Math.floor(ctx.focus.position.x / 128);
    const z = Math.floor(ctx.focus.position.z / 128);
    if (x === cellX && z === cellZ) return;
    cellX = x;
    cellZ = z;
    for (const [chunk, list] of byChunk) {
      if (Math.max(Math.abs(chunk.cx - x), Math.abs(chunk.cz - z)) > 2 && !list.some((p) => p.taken)) byChunk.delete(chunk);
    }
    places.length = 0;
    for (let a = x - 2; a <= x + 2; a++) for (let b = z - 2; b <= z + 2; b++) {
      const chunk = plan.chunks.get(a + ',' + b);
      if (!chunk) continue;
      if (!byChunk.has(chunk)) byChunk.set(chunk, createPlaces({ chunks: [chunk] }, pavements));
      places.push(...byChunk.get(chunk));
    }
  }
  nearbyPlaces();
  const rng = createRng(plan.seed, 'walkers');
  const isOpen = (crossing) => !traffic?.isClosed(crossing.segment);

  const roles = Object.keys(CROWD.roles);
  let mind = null; // reactions.js, which answers to what happens
  const people = Array.from({ length: CROWD.most + CROWD.spare }, (_, i) => {
    const role = rng.pick(roles);
    const person = {
      id: i, role, active: false, act: 'walk', until: 0, place: null, friend: null, leads: true,
      x: 0, z: 0, y: 0, yaw: 0, before: { x: 0, z: 0, y: 0, yaw: 0 }, position: new THREE.Vector3(), heading: 0,
      v: 0, pushX: 0, pushZ: 0, pace: rng.range(...CROWD.pace) * CROWD.roles[role].pace, wish: 0, side: rng.range(-0.9, 0.9), across: 0, want: 0,
      legs: [], leg: null, line: null, s: 0, cleared: false, waited: 0, blocked: 0, squeeze: 0, face: null, seated: 0,
      temper: { brave: rng.next(), patient: rng.next(), curious: rng.next() },
      why: '', react: null, hurry: 1, wary: 0, falls: 0, life: 0, body: { x: 0, z: 0, dirX: 0, dirZ: 1, speed: 0, half: 0.35, wide: 0.35, person: null, car: null, moved: 0, listed: false },
      hasUmbrella: rng.chance(CROWD.umbrella), scale: rng.range(...CROWD.height), look: i % 8, tint: rng.int(0, 1e6), trips: 0,
      describe: () => describe(person),
    };
    person.body.person = person;
    return person;
  });
  const active = [];
  const near = [];
  const beside = [];
  const boards = plan.decks?.find((deck) => deck.boardwalk);
  const onBoards = (x, z) => Boolean(boards) && x > boards.x0 && x < boards.x1 && z > boards.z0 && z < boards.z1;
  const levelAt = (x, z) => (onBoards(x, z) ? DECK_HEIGHT : 0.15);
  const p = {};
  const q = {};
  const stats = { spawned: 0, recycled: 0, arrived: 0, crossed: 0, stoodMost: 0, ms: 0 };
  let amount = 0;
  let share = null;
  let started = false;
  let step = 0;
  let time = 0;
  let due = 0;
  // Drivers brake for the player on foot too.
  const own = { x: 0, z: 0, dirX: 0, dirZ: 1, speed: 0, half: 0.4, wide: 0.4, person: ctx.player, car: null, moved: 0, listed: false };

  const describe = (person) => {
    const place = person.place ? `${person.place.type} ${Math.hypot(person.place.x - person.x, person.place.z - person.z).toFixed(0)} m` : 'no place';
    return `person ${person.id} ${person.role} ${person.act}${person.react ? ` ${person.react}` : ''}: ${person.why || 'walks'}\ngoes to ${place}${person.friend ? `, with ${person.friend.id}` : ''}\n${person.v.toFixed(1)} m/s`;
  };

  // ---- where to ----

  const now = () => ({ hour: (ctx.clock.minutes / 60) % 24, rain: ctx.weather?.now.rain ?? 0 });
  const setLine = (person, line, kind) => {
    person.line = line;
    person.s = 0;
    person.kind = kind;
    person.cleared = kind !== 'cross';
    person.waited = 0;
  };
  const nextLeg = (person) => {
    for (;;) {
      const leg = person.legs.shift();
      person.leg = leg ?? null;
      if (!leg) return false;
      if (leg.kind === 'walk') {
        const line = pavements.cut(leg.walk, leg.from, leg.length, leg.back);
        if (!line) continue;
        setLine(person, line, 'walk');
      } else if (leg.kind === 'cross') {
        const { points, lengths, length } = leg.crossing.line;
        setLine(person, leg.back ? { points: [points[1], points[0]], lengths, length } : { points, lengths, length }, 'cross');
      } else {
        const from = { x: person.x, z: person.z };
        const { x, z } = leg.place;
        const length = Math.hypot(x - from.x, z - from.z);
        if (length < 0.15) continue;
        setLine(person, { points: [from, { x, z }], lengths: [0, length], length }, 'step');
      }
      return true;
    }
  };
  const leavePlace = (person) => {
    if (person.place?.taken === person) person.place.taken = null;
    person.last = person.place ?? person.last;
    person.place = null;
  };
  /** Pick a place by what suits the hour, how far it is, and whether it leads past the player. */
  const choosePlace = (person) => {
    const { hour, rain } = now();
    const { x: cx, z: cz } = ctx.focus.position;
    let best = null;
    for (let i = 0; i < 14; i++) {
      if (!places.length) break;
      const place = rng.pick(places);
      if (place.taken || place === person.last || (place.prop && ctx.world.props?.isKnockedOver(place.prop))) continue;
      const away = Math.hypot(place.x - person.x, place.z - person.z);
      if (away < 18 || Math.hypot(place.x - cx, place.z - cz) > CROWD.reach * 1.5) continue;
      if (person.friend && (place.type === 'window' || place.type === 'stall' || place.type === 'stop' ? false : !place.partner || place.partner.taken)) continue;
      const wish = wishFor(place.type, hour, rain) * (CROWD.roles[person.role][place.type] ?? 1);
      if (!wish) continue;
      const score = wish * rng.range(0.4, 1) - away / 220;
      if (!best || score > best.score) best = { place, score };
    }
    const start = pavements.nearest(person.x, person.z, 16);
    if (!start) return false;
    leavePlace(person);
    if (!best) {
      // Nothing suits: on to a corner further away, and think again there.
      const walk = rng.pick(pavements.walks);
      const legs = pavements.route(start, { walk, s: rng.range(0, walk.length) }, isOpen);
      if (!legs) return false;
      person.legs = legs;
    } else {
      const legs = pavements.route(start, best.place, isOpen);
      if (!legs) return false;
      person.legs = [...legs, { kind: 'step', place: best.place }];
      person.place = best.place;
      best.place.taken = person;
    }
    person.act = 'walk';
    person.face = null;
    if (!nextLeg(person)) return false;
    // Back onto the pavement first, from a bench or a shop window.
    pointAlong(person.line, 0, 0, p);
    person.across = person.kind === 'walk' ? (person.z - p.z) * p.dirX - (person.x - p.x) * p.dirZ : 0;
    return true;
  };

  // ---- crossing ----

  /** Is anything coming that would be here before somebody is across? */
  const roadIsClear = (person, crossing, seconds, lit) => {
    if (!traffic) return true;
    const [a, b] = crossing.line.points;
    const [mx, mz] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
    for (const other of traffic.others) {
      if (other.person || Math.abs(other.speed) < 1) continue;
      const [dx, dz] = [mx - other.x, mz - other.z];
      if (other.vehicle?.siren && dx * dx + dz * dz < POLICE.care.hear ** 2) return false; // it may go anywhere
      const [vx, vz] = [other.dirX * Math.sign(other.speed), other.dirZ * Math.sign(other.speed)];
      const along = dx * vx + dz * vz;
      if (along < -other.half - 1.2 || along > 70) continue;
      if (Math.abs(dz * vx - dx * vz) > crossing.half + 1) continue;
      const arrives = (along - other.half - 1.5) / Math.abs(other.speed);
      if (lit ? arrives < 2 && Math.abs(other.speed) > 5 && along > 0 : arrives < seconds + 0.6 - Math.min(1.8, person.waited * 0.08)) return false;
    }
    return true;
  };
  const mayCross = (person) => {
    const { crossing } = person.leg;
    if (!isOpen(crossing)) {
      person.why = 'waits, the street is closed';
      return false;
    }
    const seconds = (crossing.half * 2 + 1) / person.pace;
    const lit = traffic?.rules.lit[crossing.junction];
    if (lit && traffic.rules.walkSeconds(crossing.junction, crossing.arm, signals.time) < seconds + 0.5) {
      person.why = 'waits for the light';
      return false;
    }
    if (roadIsClear(person, crossing, seconds, lit)) return true;
    person.why = 'lets a car pass';
    return false;
  };

  /** Would the next steps lead into the side of a car that is driving past? Whoever is in front of a car walks on: its driver has seen them. */
  const besideCar = (person) => {
    if (!traffic) return false;
    const [vx, vz] = [-Math.sin(person.yaw), -Math.cos(person.yaw)];
    // Until the next decision, and then to a stop.
    const reach = CROWD.stop.room + (person.v * CROWD.think) / 60 + (person.v * person.v) / (2 * CROWD.stop.brake);
    for (const car of traffic.others) {
      if (car.person || Math.abs(car.speed) < 0.5) continue;
      const [dx, dz] = [person.x - car.x, person.z - car.z];
      const along = (dx * car.dirX + dz * car.dirZ) * Math.sign(car.speed);
      if (along > car.half || along < -car.half - 0.3) continue;
      const side = dz * car.dirX - dx * car.dirZ;
      const closing = -(vz * car.dirX - vx * car.dirZ) * Math.sign(side);
      if (closing > 0.1 && Math.abs(side) - car.wide < reach) return true;
    }
    return false;
  };

  // ---- walking ----

  /** Which side of the pavement to keep to, and how fast, for what is ahead. */
  const look = (person) => {
    const { line, kind } = person;
    pointAlong(line, person.s, 0, p);
    pavements.obstaclesNear(person.x, person.z, near);
    const least = person.squeeze > 0 ? 0.1 : CROWD.keep;
    let best = 0;
    let lowest = Infinity;
    let ahead = Infinity;
    const wants = person.friend && !person.leads ? person.want : person.side;
    for (const side of kind === 'step' ? [0] : kind === 'cross' ? ROOM : SIDES) {
      let cost = Math.abs(side - wants) * 0.6 + Math.abs(side - person.across) * 0.5;
      let first = Infinity;
      const weigh = (x, z, r, heavy) => {
        const [dx, dz] = [x - person.x, z - person.z];
        const along = dx * p.dirX + dz * p.dirZ;
        if (along < -0.2 || along > AHEAD) return;
        const across = dz * p.dirX - dx * p.dirZ + person.across;
        const room = Math.abs(across - side) - r - least;
        if (room >= 0) return;
        cost += (heavy * (AHEAD + 1 - along)) * Math.min(1, -room / 0.25);
        if (Math.abs(across - person.across) < r + 0.22) first = Math.min(first, along - r);
      };
      if (kind === 'walk') for (const item of near) {
        if (item.prop !== person.last?.prop && item.prop !== person.place?.prop) weigh(item.x, item.z, item.r, 3); // the table somebody gets up from
      }
      for (const other of active) {
        if (other === person || other === person.friend || (person.place && other.place === person.place)) continue;
        const [dx, dz] = [other.x - person.x, other.z - person.z];
        if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
        // Where the two would meet.
        const closing = person.v - (other.v * (Math.cos(other.yaw) * -p.dirZ - Math.sin(other.yaw) * p.dirX));
        const t = closing > 0.2 ? clamp((dx * p.dirX + dz * p.dirZ) / closing, 0, 2) : 0;
        weigh(other.x - Math.sin(other.yaw) * other.v * t * 0.6, other.z - Math.cos(other.yaw) * other.v * t * 0.6, 0.24, person.squeeze > 0 ? 0.3 : 1.6);
      }
      if (own.listed) weigh(own.x, own.z, 0.3, 2.5);
      if (traffic) for (const car of traffic.others) {
        if (car.person || (kind === 'cross' && Math.abs(car.speed) > 1.5) || Math.abs(car.x - person.x) > 8 || Math.abs(car.z - person.z) > 8) continue;
        for (const k of [-1, 0, 1]) weigh(car.x + car.dirX * k * car.half * 0.62, car.z + car.dirZ * k * car.half * 0.62, car.wide + (k ? 0.28 : 0.1), 3);
      }
      if (cost < lowest) {
        lowest = cost;
        best = side;
        ahead = first;
      }
    }
    person.want = best;
    person.room = ahead;
  };

  /** Out of each other's way, and out of what stands about, for those who stand too close. */
  const makeRoom = (person) => {
    person.pushX = person.pushZ = 0;
    if (person.act === 'sit' || person.seated > 0 || person.kind === 'step' || (person.place && !person.line)) return;
    const from = (x, z, room) => {
      const [dx, dz] = [person.x - x, person.z - z];
      const far = Math.hypot(dx, dz);
      if (far >= room) return;
      // Two on the very same spot part by their number.
      const [ux, uz] = far > 0.02 ? [dx / far, dz / far] : [Math.cos(person.id), Math.sin(person.id)];
      const force = Math.min(1, ((room - far) / room) * 3) * 0.55;
      person.pushX += ux * force;
      person.pushZ += uz * force;
    };
    for (const other of active) if (other !== person) from(other.x, other.z, 0.5);
    if (person.v < 0.4) for (const item of pavements.obstaclesNear(person.x, person.z, near)) from(item.x, item.z, item.r + 0.24);
  };

  /** Along the side of a car that stands there, not through it. */
  const slideOff = (person) => {
    if (traffic) for (const car of traffic.others) {
      if (car.person || Math.abs(car.speed) > 1.5) continue;
      const [dx, dz] = [person.x - car.x, person.z - car.z];
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      const along = dx * car.dirX + dz * car.dirZ;
      const across = dz * car.dirX - dx * car.dirZ;
      const [a, b] = [car.half + 0.28 - Math.abs(along), car.wide + 0.28 - Math.abs(across)];
      if (a <= 0 || b <= 0) continue;
      if (a < b) {
        person.x += car.dirX * a * Math.sign(along);
        person.z += car.dirZ * a * Math.sign(along);
      } else {
        person.x -= car.dirZ * b * Math.sign(across);
        person.z += car.dirX * b * Math.sign(across);
      }
    }
  };

  const arrive = (person) => {
    stats.arrived += 1;
    person.trips += 1;
    person.last = person.place;
    const { place } = person;
    if (!place) {
      begin(person, person.react === 'flee' ? 'walk' : person.friend ? 'talk' : rng.chance(0.4) ? 'phone' : 'walk');
      return;
    }
    begin(person, place.type === 'bench' || place.type === 'table' ? 'sit' : place.type);
  };
  /** Start doing something on the spot. */
  const begin = (person, act) => {
    const stay = CROWD.stay[person.place && act === 'sit' ? person.place.type : act];
    person.act = act;
    person.why = '';
    person.until = time + (stay ? rng.range(...stay) : 0);
    person.line = null;
    if (act === 'walk') {
      if (!choosePlace(person)) person.until = time + 3;
      return;
    }
    if (person.place && act !== 'talk' && act !== 'phone') {
      person.face = Math.atan2(-person.place.dirX, -person.place.dirZ);
      person.why = { sit: 'sits', window: 'looks at a shop window', stall: 'looks at the stall', stop: 'waits for the bus' }[act];
    } else person.why = act === 'talk' ? 'talks' : 'looks at the phone';
  };
  const together = (person) => person.friend?.active;

  const think = (person) => {
    makeRoom(person);
    // Drivers must see everybody who stands in the road, not only on a crossing.
    person.astray = !isPavement(person.x, person.z);
    if (person.react && person.react !== 'flee' && person.react !== 'hurry') return undefined;
    const seconds = CROWD.think / 60;
    const { friend } = person;
    if (person.act !== 'walk' || !person.line) {
      if (together(person) && !person.leads) return follow(person);
      if (time < person.until) return undefined;
      if (person.act !== 'talk' && together(person) && person.act !== 'walk' && rng.chance(0.5)) {
        begin(person, 'talk');
        return undefined;
      }
      if (!choosePlace(person)) person.until = time + 2;
      else if (together(person)) person.friend.until = 0;
      return undefined;
    }
    if (together(person) && !person.leads) return follow(person);
    person.why = '';
    person.halts = false;
    if (!person.friend && person.kind === 'walk' && rng.chance((seconds * CROWD.roles[person.role].phone) / 60)) {
      leavePlace(person);
      begin(person, 'phone');
      return undefined;
    }
    look(person);
    let wish = person.pace * (person.hurry ?? 1);
    if (ctx.weather?.now.rain > 0.3) wish *= CROWD.hurry;
    if (person.kind === 'cross' && !person.cleared) {
      person.waited += person.v < 0.2 ? seconds : 0;
      if (person.waited > 6 && !isOpen(person.leg.crossing) && choosePlace(person)) return undefined;
      if (mayCross(person)) {
        person.cleared = true;
        stats.crossed += 1;
      } else wish = person.s > EDGE - 0.3 ? 0 : Math.min(wish, (EDGE - person.s) * 1.6);
    }
    if (person.kind === 'cross' && person.cleared) wish *= 1.08;
    if (person.astray || (person.kind === 'cross' && person.cleared)) {
      person.halts = besideCar(person);
      if (person.halts) {
        wish = 0;
        person.why = 'lets a car pass';
      }
    }
    if (person.room < 1.1) wish = Math.min(wish, Math.max(0, (person.room - 0.45) * 1.6));
    if (person.kind === 'step') wish = Math.min(wish, 0.35 + (person.line.length - person.s) * 1.3);
    // Two who walk together wait for each other.
    if (together(person)) {
      const apart = Math.hypot(friend.x - person.x, friend.z - person.z);
      if (apart > 2.2) wish *= clamp(1.6 - apart * 0.28, 0.25, 1);
    }
    person.wish = wish;
    const held = person.v < 0.15 && !person.why && !(person.seated > 0);
    person.blocked = held ? person.blocked + seconds : 0;
    if (held) person.why = 'somebody is in the way';
    stats.stoodMost = Math.max(stats.stoodMost, person.blocked);
    if (person.blocked > 2.5) person.squeeze = 2;
    if (person.blocked > 9) {
      person.blocked = 0;
      choosePlace(person);
    }
    person.squeeze = Math.max(0, person.squeeze - seconds);
    return undefined;
  };

  /** The second of a pair: beside the first, behind where it is narrow, and at a place opposite. */
  const follow = (person) => {
    const lead = person.friend;
    if (lead.act !== 'walk' || !lead.line) {
      person.act = lead.act === 'walk' ? 'talk' : lead.act;
      person.until = time + 1;
      const free = lead.act === 'sit' ? lead.place?.partner : null;
      const seat = free && (!free.taken || free.taken === person) ? free : null;
      const [fx, fz] = [-Math.sin(lead.yaw), -Math.cos(lead.yaw)];
      const spot = seat ?? (lead.act === 'talk' ? { x: lead.x + fx * 0.95, z: lead.z + fz * 0.95 } : { x: lead.x - fz * 0.75, z: lead.z + fx * 0.75 });
      if (seat) {
        seat.taken = person;
        person.place = seat;
      }
      const away = Math.hypot(spot.x - person.x, spot.z - person.z);
      if (away > (person.near ? 0.35 : 0.12)) {
        if (person.act === 'sit') person.act = 'walk';
        person.near = false;
        person.line = { points: [{ x: person.x, z: person.z }, { x: spot.x, z: spot.z }], lengths: [0, away], length: away };
        person.kind = 'step';
        person.s = 0;
        person.across = person.want = 0;
        person.wish = clamp(away * 1.3, 0.35, person.pace * 1.2);
        person.why = `goes to ${lead.id}`;
        return undefined;
      }
      person.near = true;
      person.line = null;
      person.wish = 0;
      person.face = seat ? Math.atan2(-seat.dirX, -seat.dirZ) : Math.atan2(-(lead.x - person.x), -(lead.z - person.z));
      if (!seat && lead.act !== 'talk') person.face = lead.yaw;
      person.why = `is with ${lead.id}`;
      return undefined;
    }
    person.near = false;
    person.act = 'walk';
    if (person.place) leavePlace(person);
    // Along the same line, a step to the side.
    person.line = lead.line;
    person.kind = lead.kind;
    closestOn(lead.line, person.x, person.z, q);
    person.s = q.along;
    person.across = q.across;
    // On the side it is on already, unless there is no room for two there.
    const other = person.across >= lead.across ? 1 : -1;
    const beside = lead.across + (Math.abs(lead.across + other * 0.8) > 1.4 ? -other : other) * 0.8;
    person.want = beside;
    look(person);
    if (Math.abs(person.want - beside) < 0.3) person.want = beside;
    // Where it is narrow, one behind the other.
    const file = Math.abs(person.want - lead.across) < 0.55 || Math.abs(person.across - lead.across) < 0.45;
    const behind = lead.s - person.s - (file ? 0.9 : 0);
    const catching = q.distance > 6 ? 1.3 : clamp(1 + behind * 0.5, 0.35, 1.5);
    person.wish = lead.kind === 'cross' && !lead.cleared ? (person.s > EDGE - 0.3 ? 0 : Math.min(lead.pace, (EDGE - person.s) * 1.6)) : lead.pace * catching;
    if (lead.v < 0.2 && file) person.wish = Math.min(person.wish, Math.max(0, behind * 1.3));
    if (person.room < 0.9) person.wish = Math.min(person.wish, Math.max(0.15, (person.room - 0.4) * 1.6));
    person.why = `with ${lead.id}`;
    return undefined;
  };

  const move = (person, dt) => {
    const { before } = person;
    before.x = person.x;
    before.z = person.z;
    before.y = person.y;
    before.yaw = person.yaw;
    if (person.act !== 'down') {
      person.x += person.pushX * dt;
      person.z += person.pushZ * dt;
    }
    if (person.react && mind.move(person, dt)) return;
    if (!person.line) {
      person.v += (0 - person.v) * Math.min(1, dt * 8);
      const { place } = person;
      const sits = person.act === 'sit' && place;
      person.seated = clamp(person.seated + (sits ? dt : -dt) / 0.7, 0, 1);
      if (place && person.act !== 'talk') {
        const k = Math.min(1, dt * 4);
        person.x += (place.x - person.x) * k;
        person.z += (place.z - person.z) * k;
        person.y += (place.y - person.y) * k;
      }
      if (person.friend?.active && person.act === 'talk' && person.leads) person.face = Math.atan2(-(person.friend.x - person.x), -(person.friend.z - person.z));
      if (person.face !== null) person.yaw = wrap(person.yaw + clamp(wrap(person.face - person.yaw), -CROWD.turn * 0.6 * dt, CROWD.turn * 0.6 * dt));
      return;
    }
    if (person.seated > 0) { // up first
      person.seated = Math.max(0, person.seated - dt / 0.6);
      person.v = 0;
      return;
    }
    const { line } = person;
    const rate = person.wish > person.v ? 2.6 : person.halts ? CROWD.stop.brake : 5;
    person.v += clamp(person.wish - person.v, -rate * dt, rate * dt);
    // A point a step ahead on the line, and to its side.
    const reach = clamp(person.v * 0.9, 0.55, 1.6);
    pointAlong(line, Math.min(line.length + 0.4, person.s + reach), person.want, p);
    const wanted = Math.atan2(-(p.x - person.x), -(p.z - person.z));
    const off = wrap(wanted - person.yaw);
    if (person.v > 0.05 || person.wish > 0.1) person.yaw = wrap(person.yaw + clamp(off, -CROWD.turn * dt, CROWD.turn * dt));
    const speed = person.v * clamp(1.25 - Math.abs(off) * 0.9, 0.12, 1);
    person.x -= Math.sin(person.yaw) * speed * dt;
    person.z -= Math.cos(person.yaw) * speed * dt;
    person.moving = speed;
    if (person.astray || person.kind === 'cross') slideOff(person);
    closestOn(line, person.x, person.z, q);
    person.s = Math.max(person.s, q.along);
    // On the inside of a corner the nearest point can stay behind although the point walked to is reached.
    if (Math.hypot(p.x - person.x, p.z - person.z) < reach * 0.6) person.s = Math.min(line.length, person.s + speed * dt);
    person.across = q.across;
    // Down the kerb and up again.
    let ground = levelAt(person.x, person.z);
    if (person.kind === 'cross' && person.s > 2 && person.s < line.length - 2) ground = 0.02;
    else if (person.kind === 'step' && person.place) ground += (person.place.y - ground) * clamp(person.s / Math.max(0.1, line.length), 0, 1);
    person.y += (ground - person.y) * Math.min(1, dt * 12);
    if (person.friend && !person.leads) return;
    if (person.s < line.length - HERE * (person.kind === 'step' ? 0.35 : 1)) return;
    if (!nextLeg(person)) arrive(person);
  };

  // ---- coming and going ----

  const onRoad = (person) => person.kind === 'cross' && person.line && person.s > 1.6 && person.s < person.line.length - 1.6;
  const list = (body, on) => {
    if (body.listed === on || !traffic) return;
    body.listed = on;
    if (on) traffic.addOther(body);
    else traffic.removeOther(body);
  };
  /** Two who walked together go their own ways. */
  const part = (person) => {
    const { friend } = person;
    if (!friend) return;
    person.friend = friend.friend = null;
    for (const one of [person, friend]) {
      if (!one.leads) Object.assign(one, { line: null, leg: null, legs: [], until: 0 }); // it was on the other's way
      one.leads = true;
    }
  };
  const vanish = (person) => {
    list(person.body, false);
    leavePlace(person);
    person.active = false;
    part(person);
    mind?.forget(person);
    person.leads = true;
    active.splice(active.indexOf(person), 1);
    stats.recycled += 1;
  };
  /** Somebody who looks unlike everybody near the place. */
  const cast = (x, z) => {
    let best = null;
    let most = -1;
    for (const person of people) {
      if (person.active) continue;
      let apart = 200;
      for (const other of active) if (other.look === person.look) apart = Math.min(apart, Math.hypot(other.x - x, other.z - z));
      const score = apart + ((person.id * 7 + stats.spawned) % 11);
      if (score > most) {
        most = score;
        best = person;
      }
    }
    return best;
  };
  const enter = (person, x, z, yaw) => {
    Object.assign(person, {
      x, z, y: levelAt(x, z), yaw, act: 'walk', line: null, legs: [], leg: null, v: 0, wish: 0, across: 0, want: 0, waited: 0, blocked: 0, squeeze: 0, seated: 0, until: 0, react: null,
      face: null, friend: null, leads: true, near: false, active: true, wary: 0, hurry: 1, falls: 0, astray: false, life: person.life + 1, last: null, place: null, why: '',
    });
    Object.assign(person.before, { x, z, y: person.y, yaw });
    active.push(person);
    stats.spawned += 1;
  };
  const trails = plan.region ? pavements.walks.filter((walk) => walk.points[0].x > 420) : [];
  const yards = plan.island ? pavements.walks.filter((walk) => walk.points[0].x < -560) : [];
  const pathsAt = (x) => x > 470 && trails.length ? trails : x < -560 && yards.length ? yards : null;
  const spawn = (anywhere) => {
    const centre = ctx.focus.position;
    const { hour, rain } = now();
    for (let i = 0; i < (anywhere ? 30 : 10); i++) {
      if (anywhere && places.length && rng.chance(0.4)) {
        // Somebody who is already where they wanted to be.
        const place = rng.pick(places);
        const far = Math.hypot(place.x - centre.x, place.z - centre.z);
        if (place.taken || far > reachNow() || far < 5 || !rng.chance(wishFor(place.type, hour, rain))) continue;
        const person = cast(place.x, place.z);
        if (!person) return false;
        enter(person, place.x, place.z, Math.atan2(-place.dirX, -place.dirZ));
        person.place = place;
        place.taken = person;
        person.y = person.before.y = place.y;
        begin(person, place.type === 'bench' || place.type === 'table' ? 'sit' : place.type);
        person.seated = person.act === 'sit' ? 1 : 0;
        return true;
      }
      // Many of them in the street the player is in, where they are seen, the others round about.
      const here = beside.length && rng.chance(CROWD.beside.share) ? rng.pick(beside) : null;
      const walk = here?.walk ?? rng.pick(pathsAt(centre.x) ?? pavements.walks);
      const along = here ? here.s + rng.range(-1, 1) * reachNow() : rng.range(0, walk.length);
      if (!walk.closed && (along < 0 || along > walk.length)) continue;
      const s = ((along % walk.length) + walk.length) % walk.length;
      const side = rng.range(-0.8, 0.8);
      pointAlong(walk, s, side, p);
      const { x, z, dirX, dirZ } = p;
      const far = Math.hypot(x - centre.x, z - centre.z);
      if (far > reachNow() || far < (anywhere ? 6 : CROWD.close)) continue;
      if (!anywhere && !sight.hidden(x, z, 0.5, CROWD.close, CROWD.seen)) continue;
      if (active.some((other) => Math.hypot(other.x - x, other.z - z) < 1.5)) continue;
      if (pavements.obstaclesNear(x, z, near).some((item) => Math.hypot(item.x - x, item.z - z) < item.r + 0.4)) continue;
      const person = cast(x, z);
      if (!person) return false;
      enter(person, x, z, Math.atan2(-dirX, -dirZ));
      if (rng.chance(CROWD.pairs) && active.length < wanted()) {
        const friend = cast(x, z);
        if (friend) {
          enter(friend, x - dirZ * 0.8 * (side > 0 ? -1 : 1), z + dirX * 0.8 * (side > 0 ? -1 : 1), person.yaw);
          person.friend = friend;
          friend.friend = person;
          friend.leads = false;
        }
      }
      if (!choosePlace(person)) {
        vanish(person);
        continue;
      }
      person.v = person.wish = person.pace;
      return true;
    }
    return false;
  };
  const reachNow = () => Math.min(CROWD.reach, (ctx.quality?.viewDistance ?? 400) * 0.6);
  const wanted = () => Math.round(amount * (pathsAt(ctx.focus.position.x) ? 0.18 : 1) * (share ?? outAt(ctx.clock.minutes, ctx.weather?.now.rain ?? 0)));
  const population = () => {
    sight.aim(ctx.camera, ctx.quality.viewDistance);
    const { x, z } = ctx.focus.position;
    let extra = active.length - wanted();
    if (extra < 0) lookAround();
    for (let i = active.length - 1; i >= 0; i--) {
      const person = active[i];
      if (!person) continue;
      const far = Math.hypot(person.x - x, person.z - z);
      if (!(far > reachNow() + 18 || extra > 0) || !sight.hidden(person.x, person.z, 0.5, CROWD.close, CROWD.seen)) continue;
      vanish(person);
      extra -= 1;
    }
    for (let i = 0; i < 2 && extra < 0; i++, extra++) spawn(false);
  };

  /** The pavements beside the player, for those who appear there. */
  const lookAround = () => {
    const { x, z } = ctx.focus.position;
    beside.length = 0;
    for (const walk of pavements.walks) if (closestOn(walk, x, z, q).distance < CROWD.beside.reach) beside.push({ walk, s: q.along });
  };

  const seePlayer = (dt) => {
    const at = ctx.player.transform?.current.position;
    const on = Boolean(at) && ctx.player.state.vehicleId === null;
    list(own, on);
    if (!on) return;
    const [dx, dz] = [at.x - own.x, at.z - own.z];
    const moved = Math.hypot(dx, dz);
    own.speed = Math.min(8, moved / dt);
    if (own.speed > 0.3) {
      own.dirX = dx / moved;
      own.dirZ = dz / moved;
      own.moved = traffic?.time ?? 0;
    }
    own.x = at.x;
    own.z = at.z;
  };

  const run = (dt) => {
    const began = performance.now();
    step += 1;
    time += dt;
    seePlayer(dt);
    mind?.fixedUpdate(dt);
    due -= dt;
    if (due <= 0) {
      due = 0.2;
      nearbyPlaces();
      population();
    }
    for (let i = active.length - 1; i >= 0; i--) {
      const person = active[i];
      if (!person) continue;
      if ((step + person.id) % CROWD.think === 0) think(person);
      move(person, dt);
      list(person.body, Boolean(onRoad(person)) || person.act === 'down' || person.astray);
      const { body } = person;
      if (!body.listed) continue;
      // Drivers see where somebody will be in a moment.
      [body.dirX, body.dirZ] = [-Math.sin(person.yaw), -Math.cos(person.yaw)];
      body.speed = person.v;
      if (person.v > 0.3) body.moved = traffic.time;
      body.half = 0.35 + person.v * 0.45;
      body.x = person.x + body.dirX * person.v * 0.45;
      body.z = person.z + body.dirZ * person.v * 0.45;
    }
    stats.ms += (performance.now() - began - stats.ms) * 0.02;
  };
  let owed = 0;
  /** Is there pavement or a yard under a point, not the road? */
  const isPavement = (x, z) => blockAt(plan.network, x, z) !== null || onBoards(x, z);
  return {
    /** @param {ReturnType<typeof import('./reactions.js').createReactions>} reactions */
    setMind(reactions) {
      mind = reactions;
    },
    onRoad: (person) => Boolean(onRoad(person)),
    isPavement, part,
    /** Up from a seat, away from a place. */
    leave(person) {
      leavePlace(person);
      person.line = null;
      person.legs = [];
      if (person.act !== 'down') person.act = 'walk';
    },
    /** After an interruption: along the same way, or a new one. */
    goOn(person) {
      if (person.line && person.act === 'walk') return;
      if (person.act !== 'walk' && person.place && time < person.until) return;
      person.line = null;
      person.until = 0;
      person.act = 'walk';
      if (!choosePlace(person)) person.until = time + 1;
    },
    /** Along the pavement, away from a point. */
    runFrom(person, x, z) {
      part(person);
      leavePlace(person);
      person.act = 'walk';
      person.face = null;
      if (onRoad(person)) return; // to the other side first
      const start = pavements.nearest(person.x, person.z, 16);
      if (!start) return;
      pointAlong(start.walk, start.s, 0, p);
      const back = (x - person.x) * p.dirX + (z - person.z) * p.dirZ > 0;
      const line = pavements.cut(start.walk, start.s, 45, back);
      if (!line) return;
      person.legs = [];
      person.leg = { kind: 'walk', walk: start.walk, from: start.s, length: 45, back };
      setLine(person, line, 'walk');
    },
    /** Somebody new at a place, from outside: a driver who is pulled out. @returns {object | null} */
    enterAt(x, z, yaw) {
      const person = cast(x, z);
      if (!person) return null;
      enter(person, x, z, yaw);
      return person;
    },
    pavements, places, people, active, stats,
    player: own,
    get time() {
      return time;
    },
    /** @param {number} most people of this level, 0 for none */
    setAmount(most) {
      amount = Math.min(CROWD.most, most);
      if (!amount) this.clear();
      else if (!started) this.fill();
    },
    /** All of them at once, whatever the hour: for measuring. null: by the clock again. */
    setShare(value) {
      share = value;
      this.fill();
    },
    fill() {
      if (!amount) return;
      nearbyPlaces();
      started = true;
      lookAround();
      for (let i = 0; i < 80 && active.length < wanted(); i++) spawn(true);
    },
    clear() {
      for (const person of [...active]) vanish(person);
      started = false;
    },
    fixedUpdate: run,
    /** In the start menu nothing else moves. */
    idle(dt) {
      owed = Math.min(owed + dt, 0.05);
      while (owed >= 1 / 60) {
        owed -= 1 / 60;
        run(1 / 60);
      }
    },
  };
}
