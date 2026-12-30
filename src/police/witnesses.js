import { POLICE, REACT } from '../config.js';
import { COLLISION } from '../core/physics.js';

const { witness: W } = POLICE;

/** Whether somebody is able to call the police now. */
export const canCall = (person) => person.active && person.act !== 'down' && !['flee', 'dodge', 'help', 'down', 'hurry'].includes(person.react);

/**
 * What the player does that the police would want to know, and who tells them. A police car that sees it knows at once. Somebody in the street
 * has to be near, have a free view and be able to act; they take out their phone, and only when the call is through do the police know.
 * @param {{ walkers: object, reactions: object, police: object, patrols?: () => { x: number, z: number, id: number }[] }} parts patrols: police cars that are out
 */
export function createWitnesses(ctx, { walkers, reactions, police, patrols = () => [] }) {
  const { events, entities, physics } = ctx;
  const seen = []; // crimes somebody saw, before anybody has taken out a phone
  const calls = [];
  const known = new Map(); // `what:whom` -> time: one crash is one crime
  let time = 0;
  const from = { x: 0, y: 0, z: 0 };
  const to = { x: 0, y: 0, z: 0 };
  const ray = new physics.RAPIER.Ray(from, to);

  /** Is there nothing of the city between two places? */
  const freeView = (ax, ay, az, bx, by, bz) => {
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const far = Math.hypot(dx, dy, dz);
    if (far < 0.5) return true;
    Object.assign(ray.origin, { x: ax, y: ay, z: az });
    Object.assign(ray.dir, { x: dx / far, y: dy / far, z: dz / far });
    return !physics.world.castRay(ray, far - 0.4, true, undefined, COLLISION.castGround);
  };

  /** What somebody who sees the player can tell: which way they go, and in which car. */
  const look = () => {
    const { drivenId } = ctx.vehicles;
    const body = ctx.traffic.others.find((other) => other.id === drivenId);
    if (!body || drivenId === null) return { car: null };
    const { type, slot } = entities.get(drivenId, 'vehicle');
    return { dirX: body.dirX, dirZ: body.dirZ, speed: body.speed, car: { id: drivenId, type, color: slot?.color.getHex() ?? 0 } };
  };

  /** @param {string} crime @param {string | number} whom @param {{ x: number, z: number }} at @param {number | null} victim */
  const placeOf = (car) => car.transform?.current.position ?? car;
  const happened = (crime, whom, at, victim = null) => {
    if (!police.enabled || ctx.vitals?.down || ctx.arrest?.active) return; // whoever is out does nothing any more
    const key = `${crime}:${whom}`;
    const last = known.get(key) ?? -99;
    known.set(key, time);
    if (time - last < W.same) return;
    events.emit('crime_committed', { crime, position: { x: at.x, y: at.y ?? 0, z: at.z } });
    const report = { crime, x: at.x, z: at.z, at: police.now, ...look() };
    const cars = patrols();
    if (cars.map(placeOf).some((from) => Math.hypot(from.x - at.x, from.z - at.z) < W.patrol && freeView(from.x, 1.6, from.z, at.x, 1.2, at.z))) {
      police.hear(report, true);
      return;
    }
    const people = [];
    for (const person of walkers.active) {
      if (person.id === victim) continue;
      const far = Math.hypot(person.x - at.x, person.z - at.z);
      if (far < W.reach) people.push({ person, life: person.life, far });
    }
    people.sort((a, b) => a.far - b.far);
    const able = people.slice(0, W.asked).filter(({ person }) => freeView(person.x, person.y + 1.6, person.z, at.x, 1.2, at.z));
    if (able.length) seen.push({ report, people: able, at: time + W.notice });
  };

  /** Speed of a car toward a place, from before the blow. */
  const toward = (body, x, z) => {
    const far = Math.hypot(x - body.x, z - body.z) || 1;
    return (body.speed * (body.dirX * (x - body.x) + body.dirZ * (z - body.z))) / far;
  };
  const stops = [
    events.on('pedestrian_hit', ({ pedestrianId, vehicleId, impulse, position }) => {
      if (vehicleId === ctx.vehicles.drivenId && impulse >= W.blow) happened('person', pedestrianId, position, pedestrianId);
    }),
    events.on('vehicle_collided', ({ vehicleId, otherId, impulse, position }) => {
      const { drivenId } = ctx.vehicles;
      if (drivenId === null || otherId === null || impulse < REACT.crash || (vehicleId !== drivenId && otherId !== drivenId)) return;
      const other = vehicleId === drivenId ? otherId : vehicleId;
      if (!entities.get(other, 'vehicle')) return;
      const [mine, theirs] = [drivenId, other].map((id) => ctx.traffic.others.find((body) => body.id === id));
      if (!mine || !theirs) return;
      const own = toward(mine, theirs.x, theirs.z);
      if (own < W.ram || own < toward(theirs, mine.x, mine.z)) return; // the other drove into the player
      happened(entities.get(other, 'vehicle').type === 'patrol' ? 'police' : 'ramming', other, position);
    }),
    events.on('driver_pulled_out', ({ vehicleId, position }) => happened('theft', vehicleId, position)),
    events.on('vehicle_stolen', ({ vehicleId, position }) => happened('theft', vehicleId, position)),
  ];

  /** What people saw is forgotten, and whoever is on the phone puts it away. The last crimes stay known, so that none of them counts twice. */
  const clear = () => {
    for (const { person, life } of calls) if (person.life === life && person.react === 'call') person.reactUntil = 0;
    seen.length = calls.length = 0;
  };
  police.whenEnded(clear);

  return {
    calls,
    freeView,
    fixedUpdate(dt) {
      time += dt;
      for (let i = seen.length - 1; i >= 0; i--) {
        if (time < seen[i].at) continue;
        const [{ report, people }] = seen.splice(i, 1);
        // Whoever has run away by now, or was hit too, does not call.
        const who = people.find(({ person, life }) => person.life === life && canCall(person) && !walkers.onRoad(person) && !calls.some((call) => call.person === person));
        if (!who) continue;
        reactions.act(who.person, 'call', report.x, report.z);
        if (who.person.react === 'call') calls.push({ report, person: who.person, life: who.life, at: time + W.phone[0] + (W.phone[1] - W.phone[0]) * who.person.temper.patient });
      }
      for (let i = calls.length - 1; i >= 0; i--) {
        const { person, life, report, at } = calls[i];
        if (!person.active || person.life !== life || person.react !== 'call') calls.splice(i, 1);
        else if (time >= at) {
          calls.splice(i, 1);
          person.reactUntil = 0;
          police.hear(report);
        }
      }
      police.calls(calls.length);
      if (known.size > 40) for (const [key, last] of known) if (time - last > W.same) known.delete(key);
    },
    dispose() {
      for (const stop of stops) stop();
    },
  };
}
