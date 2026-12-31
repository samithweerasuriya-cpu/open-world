import * as THREE from 'three';
import { PLAYER, POLICE } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createTransform, interpolateTransform, shiftTransform, snapTransform, yawOf } from '../core/transform.js';
import { createWalker } from '../player/walker.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { BODIES } from '../vehicles/car-models.js';
import { createFigure } from './figure.js';

const { foot: F, arrest: A } = POLICE;
const CENTRE = PLAYER.halfHeight + PLAYER.radius;
const EYE = 0.7; // where `place` of a car is above the ground, so that an officer looks from the same height
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Officers who leave their car and walk up to somebody the cars cannot get to: beside the street, in plain sight. They are slower than a sprint, never fight
 * and carry nothing. They go to where the player was last seen, along the way the player took, and back to the car when it is over.
 * Whoever stands still beside one is caught as beside a police car, see arrest.js.
 */
export function createFoot(ctx, { traffic, police, chase, freeView }) {
  const { plan, physics, vehicles } = ctx;
  const officers = [];
  const path = []; // where the player was seen beside the street, oldest first
  const road = {};
  const wish = new THREE.Vector3();
  let apart = 0; // seconds that no car could get to the player

  /** Made when the first one is needed: until then the physics of the city is as if there were none. */
  const make = () => {
    const { RAPIER, world } = physics;
    for (let i = 0; i < F.most; i++) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      const collider = world.createCollider(RAPIER.ColliderDesc.capsule(PLAYER.halfHeight, PLAYER.radius).setCollisionGroups(COLLISION.person), body);
      body.setEnabled(false);
      const officer = {
        car: null, returns: false, seconds: 0, idle: 0, stuck: 0, turn: 0, side: 1, yaw: 0, steps: [],
        transform: createTransform(), motion: { velocity: new THREE.Vector3(), grounded: true }, body, walker: createWalker(physics, collider, COLLISION.castSolid), figure: createFigure(ctx),
        seen: { x: 0, z: 0, dirX: 0, dirZ: 1, speed: 0, half: 0.4, wide: 0.4, person: null, car: null, moved: 0 },
      };
      officer.seen.person = officer;
      officers.push(officer);
    }
  };
  const placeOf = (car) => car.transform.current.position;
  const doorOf = (car, out) => {
    const { position, rotation } = car.transform.current;
    const { width, eye } = BODIES[car.vehicle.type];
    return out.set(-width / 2 - 0.55, 0, eye[2]).applyQuaternion(rotation).add(position);
  };
  /** The car may go on. */
  const free = (car) => {
    car.halt = car.officerOut = false;
    if (!car.hunt && car.state === 'hunt') traffic.rejoin(car);
  };
  const away = (officer) => {
    const { car } = officer;
    officer.car = null;
    officer.figure.hide();
    officer.body.setEnabled(false);
    traffic.removeOther(officer.seen);
    if (car) free(car);
  };
  const send = (car) => {
    if (!officers.length) make();
    const officer = officers.find((one) => !one.car);
    if (!officer) return void free(car); // both are still on the way back
    const at = doorOf(car, wish);
    const y = physics.groundBelow(at.x, placeOf(car).y + 1, at.z, 5) ?? 0;
    Object.assign(officer, { car, returns: false, seconds: 0, idle: 0, stuck: 0, turn: 0 });
    officer.steps.length = 0;
    officer.transform.current.position.set(at.x, y + EYE, at.z);
    snapTransform(officer.transform);
    officer.motion.velocity.set(0, 0, 0);
    officer.motion.grounded = true;
    officer.body.setEnabled(true);
    officer.body.setTranslation({ x: at.x, y: y + CENTRE, z: at.z }, false);
    officer.seen.moved = traffic.time ?? 0;
    traffic.addOther(officer.seen);
    car.officerOut = true;
    return undefined;
  };

  /** Is there a straight way, over nothing higher than a step? */
  const clear = (from, x, z) => freeView(from.x, from.y - EYE + 0.55, from.z, x, from.y - EYE + 0.55, z);
  /** The furthest place of a trail that can be reached straight, or the goal itself. */
  const next = (from, goal, trail) => {
    if (clear(from, goal.x, goal.z)) return goal;
    for (let i = trail.length - 1; i >= 0; i--) {
      const far = Math.hypot(trail[i].x - from.x, trail[i].z - from.z);
      if (far > 0.8 && far < 60 && clear(from, trail[i].x, trail[i].z)) return trail[i];
    }
    return goal;
  };
  const goal = { x: 0, z: 0 };
  const speedTo = { x: 0, z: 0 };
  const move = (officer, dt) => {
    const { transform, motion, car } = officer;
    const { position } = transform.current;
    const { lastSeen } = police;
    shiftTransform(transform);
    officer.seconds += dt;
    const lost = car.state === 'away' || car.state === 'taken';
    // Back: when they got away, went off in a car, or are not to be found where they were seen last.
    if (!police.hunting || !lastSeen || lost || officer.seconds > F.longest || (lastSeen.car && lastSeen.speed > 2) || Math.hypot(position.x - placeOf(car).x, position.z - placeOf(car).z) > F.leash) officer.returns = true;
    if (officer.returns) Object.assign(goal, { x: doorOf(car, wish).x, z: wish.z });
    else Object.assign(goal, { x: lastSeen.x, z: lastSeen.z });
    const left = Math.hypot(goal.x - position.x, goal.z - position.z);
    if (officer.returns && (left < 0.7 || lost || officer.stuck > F.stuck) && (left < 0.7 || ctx.sight.hidden(position.x, position.z))) return void away(officer);
    if (!officer.returns && lastSeen.seconds > 1 && left < 3) {
      officer.idle += dt; // looks round
      if (officer.idle > F.looks) officer.returns = true;
    } else officer.idle = 0;
    const reach = officer.returns ? 0.3 : lastSeen.car ? F.reach.car : F.reach.foot;
    const pace = lost || left < reach ? 0 : !officer.returns && left < F.near ? F.walk : F.jog;
    const to = pace ? next(position, goal, officer.returns ? officer.steps : path) : goal;
    let [dx, dz] = [to.x - position.x, to.z - position.z];
    const far = Math.hypot(dx, dz) || 1;
    [dx, dz] = [dx / far, dz / far];
    if (officer.turn > 0) {
      // Along whatever is in the way, for a moment.
      officer.turn -= dt;
      [dx, dz] = [-dz * officer.side, dx * officer.side];
    }
    let quick = pace;
    for (const body of traffic.others) {
      if (body.person || Math.abs(body.speed) < 3) continue;
      const [ox, oz] = [position.x - body.x, position.z - body.z];
      const way = Math.sign(body.speed);
      const along = (ox * body.dirX + oz * body.dirZ) * way;
      const across = oz * body.dirX - ox * body.dirZ;
      if (along < 0 || along - body.half > Math.abs(body.speed) * 1.1 || Math.abs(across) > body.wide + 0.9) continue;
      const side = Math.sign(across || 1);
      [dx, dz] = [-body.dirZ * side, body.dirX * side]; // aside, for a car that comes
      quick = F.aside;
    }
    // Not into the water.
    const [ax, az] = [position.x + dx * 0.8, position.z + dz * 0.8];
    if (plan.terrain.waterDepth(ax, plan.terrain.height(ax, az), az) > 0.5) quick = 0;
    wish.set(dx * quick, 0, dz * quick);
    position.y += CENTRE - EYE;
    const [x, z] = [position.x, position.z];
    officer.walker.step(motion, position, wish, false, dt);
    officer.body.setTranslation(position, false);
    position.y -= CENTRE - EYE;
    const went = Math.hypot(position.x - x, position.z - z) / dt;
    if (quick > 0 && went < quick * 0.3) {
      officer.stuck += dt;
      if (officer.turn <= 0 && officer.stuck % 1 > 0.4) [officer.turn, officer.side] = [1.1, -officer.side];
    } else if (officer.turn <= 0) officer.stuck = Math.max(0, officer.stuck - dt);
    if (officer.stuck > F.stuck) officer.returns = true;
    if (position.y < -20) return void away(officer);
    const last = officer.steps.at(-1);
    if (!officer.returns && (!last || Math.hypot(last.x - position.x, last.z - position.z) > 2) && officer.steps.length < 80) officer.steps.push({ x: position.x, z: position.z });
    speedTo.x = went > 0.3 ? position.x - x : goal.x - position.x;
    speedTo.z = went > 0.3 ? position.z - z : goal.z - position.z;
    const turn = yawOf(speedTo.x, speedTo.z) - officer.yaw;
    officer.yaw += Math.max(-9 * dt, Math.min(9 * dt, Math.atan2(Math.sin(turn), Math.cos(turn))));
    transform.current.rotation.setFromAxisAngle(UP, officer.yaw);
    const { seen } = officer;
    Object.assign(seen, { x: position.x, z: position.z, dirX: -Math.sin(officer.yaw), dirZ: -Math.cos(officer.yaw), speed: went });
    if (went > 0.3) seen.moved = traffic.time ?? 0;
    return undefined;
  };

  /** Whether the player is where no car gets to, as far as the police know. */
  const beyond = () => {
    const { lastSeen, phase } = police;
    if (phase !== 'chase' || lastSeen.seconds > 1 || (lastSeen.car && lastSeen.speed > 0.6)) return false;
    if (nearestRoad(plan.network, lastSeen.x, lastSeen.z, road).beyond < F.beside) return false;
    return !chase.hunters.some((car) => Math.hypot(placeOf(car).x - lastSeen.x, placeOf(car).z - lastSeen.z) < A.near - 2);
  };
  const clearAll = () => {
    apart = path.length = 0;
    for (const officer of officers) if (officer.car) away(officer);
    for (const car of traffic.cars) if (car.halt) free(car);
  };
  police.whenEnded(clearAll);

  const foot = {
    /** Those who are out now. */
    get out() {
      return officers.filter((officer) => officer.car);
    },
    officers,
    fixedUpdate(dt) {
      const { lastSeen } = police;
      if (!police.level) path.length = 0;
      else if (lastSeen && lastSeen.seconds < 0.1) {
        const last = path.at(-1);
        if (!last || Math.hypot(last.x - lastSeen.x, last.z - lastSeen.z) > 2) {
          path.push({ x: lastSeen.x, z: lastSeen.z });
          if (path.length > 40) path.shift();
        }
      }
      for (const officer of officers) if (officer.car) move(officer, dt);
      apart = police.hunting && beyond() ? apart + dt : 0;
      for (const car of traffic.cars) {
        if (!car.halt || car.officerOut) continue;
        if (!police.hunting || car.state !== 'hunt' || !lastSeen || lastSeen.seconds > 3) free(car);
        else if (Math.abs(car.vehicle.speed) < 0.4) send(car);
      }
      if (apart < F.after || (officers.length && officers.every((one) => one.car))) return;
      // The nearest cars stop where they are, one after the other.
      const most = police.level >= 3 ? F.most : 1;
      let [busy, best, least] = [0, null, apart < F.after * 2 ? F.call : F.leash * 0.8];
      for (const car of chase.hunters) {
        if (car.halt) {
          busy += 1;
          continue;
        }
        const far = Math.hypot(placeOf(car).x - lastSeen.x, placeOf(car).z - lastSeen.z);
        if (!car.body || car.outFor || far > least || (car.state !== 'drive' && car.state !== 'hunt')) continue;
        [best, least] = [car, far];
      }
      if (busy >= most || !best) return;
      apart = F.after / 2; // the second one a moment later
      if (best.state === 'drive') traffic.pursue(best);
      best.halt = true;
    },
    update(dt, alpha) {
      for (const officer of officers) {
        if (!officer.car) continue;
        const { transform, figure, motion } = officer;
        interpolateTransform(transform, alpha);
        const { position } = transform.render;
        figure.show(dt, position, position.y - EYE, officer.yaw, Math.hypot(motion.velocity.x, motion.velocity.z));
      }
    },
  };
  return foot;
}
