import { FIXED_DT, GRAVITY } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { balance } from './bike-balance.js';
import { BODIES } from './car-models.js';
import { AIR, HANDLING, HARM, LOAD, SPRINGS } from './handling.js';
import { WORLD } from '../worlds/world.js';

const KMH = 1 / 3.6;
const DEG = Math.PI / 180;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Spring length once a parked car has settled. */
export const settledLength = (id) => {
  const s = HANDLING[id].suspension;
  return s.restLength - GRAVITY / (4 * s.stiffness);
};

/** Height of the body origin above flat ground when parked. */
export const rideHeight = (id) => BODIES[id].clearance + BODIES[id].hull / 2;
export const wheelConnection = (id, index) => {
  const w = BODIES[id].wheel;
  return { x: index % 2 ? w.track : -w.track, y: w.radius + settledLength(id) - rideHeight(id), z: index < 2 ? w.front : w.back };
};

/** Disabled rigid body with colliders and a wheel controller, ready for pooling. */
export function createCarBody(physics, id) {
  const { RAPIER, world } = physics;
  const body = BODIES[id];
  const h = HANDLING[id];
  const { width: W, length: L, hull: H, solid: cabin = body.cabin, skid = 0 } = body;
  const inertia = {
    x: (h.mass / 12) * (H * H + L * L) * 1.1,
    y: (h.mass / 12) * (W * W + L * L),
    z: (h.mass / 12) * (W * W + H * H) * 1.8,
  };
  const rigid = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setAdditionalMassProperties(h.mass, { x: 0, y: h.centreOfMass, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setAngularDamping(0.6)
      .setCcdEnabled(true)
      .setEnabled(false),
  );
  const shape = (desc) => world.createCollider(
    desc.setDensity(0).setFriction(0.25).setRestitution(0.1).setCollisionGroups(COLLISION.vehicle)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(h.mass * GRAVITY * 2),
    rigid,
  );
  const colliders = [
    shape(RAPIER.ColliderDesc.roundCuboid(W / 2 - 0.08, (H - skid) / 2 - 0.08, L / 2 - 0.08, 0.08).setTranslation(0, skid / 2, 0)),
    shape(RAPIER.ColliderDesc.cuboid(cabin.topWidth / 2, cabin.height / 2, (cabin.t1 - cabin.t0) / 2 + 0.1)
      .setTranslation(0, H / 2 + cabin.height / 2, (cabin.t0 + cabin.t1) / 2)),
  ];
  // Otherwise it has no mass until the next step, and driving it before that makes Rapier switch it off.
  rigid.recomputeMassPropertiesFromColliders();

  const controller = world.createVehicleController(rigid);
  controller.indexUpAxis = 1;
  controller.setIndexForwardAxis = 2;
  for (let i = 0; i < 4; i++) {
    const s = h.suspension;
    controller.addWheel(wheelConnection(id, i), { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, s.restLength, body.wheel.radius);
    controller.setWheelSuspensionStiffness(i, s.stiffness);
    controller.setWheelSuspensionCompression(i, s.compression);
    controller.setWheelSuspensionRelaxation(i, s.relaxation);
    controller.setWheelMaxSuspensionTravel(i, s.travel);
    controller.setWheelMaxSuspensionForce(i, h.mass * GRAVITY * 3);
  }
  return {
    id, rigid, colliders, controller, steer: 0,
    // Only for standard driving, see driving-mode.js.
    standard: false, // the springs are set for it
    load: [1, 1, 1, 1], // weight on each wheel, against that of the parked car
    flat: -1, // the wheel without air
    sunk: 0, // metres it has sunk so far
    tail: 0, // what the back wheels gain (above 0) or lose with the throttle, see `tail` in handling.js
    lean: h.lean ?? null, // of a motorbike, see bike-balance.js
    leaning: 0, // radians it leans to the right
    wheelie: 0, // 0..1, how far its front wheel is meant to be up
    flap: 0, // how far the flap at its back stands up, 0..1, see `flap` in handling.js
    drop: [0, 0, 0, 0], // length of each spring in the last step, 0 in the air; only for a car that scrapes
    scraped: 0, // m/s it lost to an edge in this step
    lift: 0, // metres its springs hold it above or below its usual height, see `ride` in handling.js
    // What the last step of driving was like, for sound; nothing here acts on the car.
    grounded: 0, // wheels on the ground
    throttle: 0, // -1..1 as held, 0 for an engine under water
    slip: 0, // degrees between where it points and where it goes
    pace: 0, // m/s over the ground, in any direction
    locked: false, // the handbrake holds the rear wheels
    loose: false, // on dirt, grass or gravel
  };
}

/** Put a body back as `createCarBody` made it, so that nothing of the car that had it is left. Place and speed are set by who takes it. */
export function restoreCarBody(car) {
  const { controller } = car;
  const { compression, relaxation } = HANDLING[car.id].suspension;
  for (let i = 0; i < 4; i++) {
    controller.setWheelRadius(i, BODIES[car.id].wheel.radius);
    controller.setWheelSuspensionCompression(i, compression);
    controller.setWheelSuspensionRelaxation(i, relaxation);
    if (car.lift) controller.setWheelSuspensionRestLength(i, HANDLING[car.id].suspension.restLength);
    controller.setWheelSteering(i, 0);
    controller.setWheelEngineForce(i, 0);
    controller.setWheelBrake(i, 0);
  }
  car.load.fill(1);
  car.drop.fill(0);
  Object.assign(car, { scraped: 0, steer: 0, standard: false, flat: -1, sunk: 0, tail: 0, flap: 0, lift: 0, leaning: 0, wheelie: 0, grounded: 0, throttle: 0, slip: 0, pace: 0, locked: false, loose: false });
}

const scratch = { velocity: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };

/** A burst tyre goes down, and one that is whole again comes up, neither at once, or the car would hop. */
function sink(car, burst) {
  const { controller } = car;
  if (car.sunk === 0) car.flat = burst;
  if (car.flat < 0) return;
  const step = HARM.sinks * FIXED_DT * 2;
  const sunk = car.flat === burst ? Math.min(HARM.sinks, car.sunk + step) : Math.max(0, car.sunk - step);
  if (sunk === car.sunk) return;
  car.sunk = sunk;
  controller.setWheelRadius(car.flat, BODIES[car.id].wheel.radius - sunk);
}

/** A floor this low touches every edge: a wheel that jumps up one costs speed. */
function scrape(car, { step, loss }, speed, v) {
  let hits = 0;
  for (let i = 0; i < 4; i++) {
    const drop = car.controller.wheelIsInContact(i) ? car.controller.wheelSuspensionLength(i) : 0;
    if (car.drop[i] > 0 && drop > 0 && car.drop[i] - drop > step) hits += 1;
    car.drop[i] = drop;
  }
  car.scraped = Math.abs(speed) > 1 ? Math.abs(speed) * loss * hits : 0;
  if (car.scraped === 0) return;
  const held = -HANDLING[car.id].mass * loss * hits;
  car.rigid.applyImpulse({ x: v.x * held, y: 0, z: v.z * held }, true);
}

/** Longer or shorter springs. @param {number} ride -1 low, 0, 1 high @param {number} [most] metres it may change by now */
export function setRide(car, ride, most = Infinity) {
  const { ride: steps, suspension } = HANDLING[car.id];
  if (!steps) return;
  const wish = ride > 0 ? steps.high.by : ride < 0 ? steps.low.by : 0;
  if (wish === car.lift) return;
  car.lift += Math.max(-most, Math.min(most, wish - car.lift));
  for (let i = 0; i < 4; i++) car.controller.setWheelSuspensionRestLength(i, suspension.restLength + car.lift);
}
/** What its height does to a car now: 1 as it was built. @param {'grip' | 'lean' | 'drag'} what */
function rideOf(car, h, what) {
  if (!car.lift) return 1;
  const step = car.lift > 0 ? h.ride.high : h.ride.low;
  return 1 + (step[what] - 1) * (car.lift / step.by);
}

/** Moving weight: sets the springs of a wheel for it. @returns {number} its share of the grip */
function weigh(car, h, i, harm) {
  const { controller } = car;
  const { restLength, travel, compression, relaxation } = h.suspension;
  // Grip follows the load, a little less than evenly, so weight that moves to one end or side takes grip from the other.
  const load = car.load[i] += (Math.min(LOAD.most, (controller.wheelSuspensionForce(i) ?? 0) / (h.mass * GRAVITY / 4)) - car.load[i]) * LOAD.answer;
  // Springs that give at first and hold firmly near the end, and that do not throw back what they took.
  const pressed = clamp01((restLength - (controller.wheelSuspensionLength(i) ?? restLength)) / travel);
  const deep = clamp01((pressed - SPRINGS.from) / (1 - SPRINGS.from));
  controller.setWheelSuspensionCompression(i, compression * (1 + SPRINGS.catch * deep));
  controller.setWheelSuspensionRelaxation(i, relaxation * (1 + SPRINGS.hold * deep));
  return (LOAD.grip - LOAD.loss * (load - 1)) * (harm?.burst === i ? HARM.flatGrip : 1);
}

/** Turns a car in the air level, unless it is far over already. */
function level(rigid, q) {
  if (1 - 2 * (q.x * q.x + q.z * q.z) <= AIR.within) return;
  // The body's own up, seen from above, says which way it leans.
  const upX = 2 * (q.x * q.y - q.w * q.z);
  const upZ = 2 * (q.y * q.z + q.w * q.x);
  const w = rigid.angvel(scratch.spin);
  const calm = 1 - AIR.calm * FIXED_DT;
  w.x = w.x * calm - upZ * AIR.level * FIXED_DT;
  w.z = w.z * calm + upX * AIR.level * FIXED_DT;
  rigid.setAngvel(w, true);
}

/**
 * Apply one step of driving.
 * @param {{ throttle: number, steer: number, handbrake: boolean, offRoad: boolean, flooded: boolean, wet?: number, ride?: number, slow?: number, standard?: boolean, engine?: object, harm?: object }} controls
 *   throttle and steer are -1..1; steer > 0 is right. Pass null for a parked car.
 *   ride: -1 low, 1 high, for a car whose height can be set
 *   slow: only from traffic, how hard to slow down in m/s², in place of the brake pedal's all or nothing
 *   standard: standard driving counts, not classic, see driving-mode.js. engine: only the player's car, see engine.js, stepped here. harm: with standard driving, what hard hits have done to the car, see `harmOf` in damage.js
 * @returns {number} forward speed in m/s
 */
export function driveCar(car, controls) {
  const { rigid, controller } = car;
  const h = HANDLING[car.id];
  const v = rigid.linvel(scratch.velocity);
  const q = rigid.rotation(scratch.rotation);
  // Forward is the body's -z axis.
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fy = -2 * (q.y * q.z - q.w * q.x);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  const speed = v.x * fx + v.y * fy + v.z * fz;
  const top = h.topSpeed * KMH;
  const parked = !controls;
  const { throttle = 0, steer = 0, handbrake = false, offRoad = false, flooded = false, wet = 0, standard = false, engine: motor = null } = controls ?? {};
  const harm = standard ? controls.harm : null;
  if (motor) motor.update(FIXED_DT, speed, flooded ? 0 : throttle, car.grounded > 0);
  const give = standard ? motor.force * (harm ? harm.power : 1) : 1;

  let engine = 0;
  let brake = 0;
  if (parked) brake = h.brake;
  else if (flooded) brake = h.engineBraking * 3;
  else if (controls.slow !== undefined && throttle >= 0) {
    brake = Math.min(h.brake, controls.slow);
    engine = h.acceleration * throttle * give * clamp01(1 - (speed / top) ** 2);
  }
  else if (throttle > 0) {
    if (speed < -0.5) brake = h.brake;
    else engine = h.acceleration * throttle * give * clamp01(1 - (speed / top) ** 2);
  } else if (throttle < 0) {
    if (speed > 0.8) brake = h.brake;
    else engine = h.acceleration * 0.7 * throttle * give * clamp01(1 + speed / (h.reverseSpeed * KMH));
  } else brake = standard ? h.engineBraking * motor.drag : h.engineBraking;
  // Low gears: hold back part of the hill so a slope does not stall the car.
  if (engine !== 0 && Math.sign(fy) === Math.sign(engine)) engine += GRAVITY * fy * h.hillAssist;
  if (offRoad && Math.abs(speed) > 1) {
    const drag = h.looseDrag * rideOf(car, h, 'drag') * clamp01(Math.abs(speed) / 14);
    if (engine !== 0) engine -= Math.sign(speed) * drag;
    else brake += drag;
  }

  const lock = h.steerHigh + (h.steerLow - h.steerHigh) * (1 - clamp01(Math.abs(speed) / (top * 0.75))) ** 2;
  // A bent car wants to one side, more the faster it goes.
  const target = harm ? -(steer * lock + harm.pull * clamp01(Math.abs(speed) / HARM.pullFrom)) * DEG : -steer * lock * DEG;
  const change = h.steerSpeed * FIXED_DT * h.steerLow * DEG * (steer === 0 ? 1.6 : 1);
  car.steer += Math.max(-change, Math.min(change, target - car.steer));

  // Slide control: past slideLimit the rear bites again, so the car recovers instead of spinning.
  const across = v.x * -fz + v.z * fx;
  const slip = Math.hypot(v.x, v.z) < 2 ? 0 : Math.abs(Math.atan2(across, Math.abs(speed))) / DEG;
  const catching = h.slideLimit === null ? 0 : clamp01((slip - h.slideLimit * 0.5) / (h.slideLimit * 0.5));

  if (!parked) setRide(car, controls.ride ?? 0, (h.ride?.pace ?? 0) * FIXED_DT);
  const surface = rideOf(car, h, 'grip') * (offRoad ? h.looseGrip : 1 - (1 - h.wetGrip) * wet) * WORLD.grip;
  if (h.tail && !parked) {
    // Braking counts as lifting off, but less: the brakes hold the car straight.
    const wish = throttle > 0 ? h.tail.pull * throttle : -h.tail.lift * (throttle < 0 ? 0.5 : 1) * clamp01((speed / KMH - h.tail.from[0]) / (h.tail.from[1] - h.tail.from[0]));
    car.tail += (wish - car.tail) * Math.min(1, FIXED_DT / h.tail.answer);
  }
  const wind = h.wing ? clamp01((Math.abs(speed) / KMH - h.wing.pace[0]) / (h.wing.pace[1] - h.wing.pace[0])) : 0;
  const pressed = h.wing ? 1 + h.wing.grip * wind : 1;
  const nerve = h.wing ? 1 - h.wing.nerve * Math.max(0, throttle) * (1 - clamp01((Math.abs(speed) / KMH - h.wing.calm[0]) / (h.wing.calm[1] - h.wing.calm[0]))) : 1;
  if (h.flap) car.flap += ((!parked && throttle < 0 && speed > h.flap.from * KMH * (car.flap > 0.1 ? 0.6 : 1) ? 1 : 0) - car.flap) * Math.min(1, FIXED_DT / h.flap.answer);
  const drivenWheels = h.drive === 'all' ? 4 : 2;
  if (!parked) sink(car, harm ? harm.burst : -1);
  const resets = car.standard && !standard; // back to classic driving: the springs as they were
  if (standard && !car.standard) car.load.fill(1);
  car.standard = standard;
  let grounded = 0;
  for (let i = 0; i < 4; i++) {
    const isFront = i < 2;
    const driven = h.drive === 'all' || (h.drive === 'front') === isFront;
    const rearBrake = handbrake && !isFront;
    // The controller treats +z as forward, so engine force is negated.
    controller.setWheelEngineForce(i, driven && !rearBrake ? (-engine * h.mass) / drivenWheels : 0);
    controller.setWheelBrake(i, ((brake / 4 + (rearBrake ? (h.handbrake / 2) * (1 - catching) : 0) + (harm?.burst === i ? HARM.flatDrag : 0)) * h.mass) * FIXED_DT);
    controller.setWheelSteering(i, isFront ? car.steer : -car.steer * (h.rearSteer ?? 0));
    const rearGrip = rearBrake ? h.handbrakeGrip + (h.rearGrip * 1.2 - h.handbrakeGrip) * catching : h.rearGrip;
    controller.setWheelFrictionSlip(i, (isFront ? h.frontGrip : h.tail ? rearGrip * (1 + car.tail) : rearGrip * nerve) * pressed * surface * (standard ? weigh(car, h, i, harm) : 1));
    if (resets) {
      controller.setWheelSuspensionCompression(i, h.suspension.compression);
      controller.setWheelSuspensionRelaxation(i, h.suspension.relaxation);
    }
    controller.setWheelSideFrictionStiffness(i, 1);
    if (controller.wheelIsInContact(i)) grounded += 1;
  }
  // Rapier only wakes a sleeping car for positive engine force, and ours is negative.
  if (!parked) rigid.wakeUp();
  controller.updateVehicle(FIXED_DT, undefined, COLLISION.castSolid);

  if (standard && grounded === 0) level(rigid, q);
  if (car.lean) balance(car, q, speed, controls, grounded > 0);
  if (!parked && grounded > 0) {
    // Rapier applies tyre side forces near the centre of mass, which hides body roll.
    let side = 0;
    let along = 0;
    for (let i = 0; i < 4; i++) {
      side += controller.wheelSideImpulse(i) ?? 0;
      along += controller.wheelForwardImpulse(i) ?? 0;
    }
    const lever = rideHeight(car.id) + h.centreOfMass;
    const lean = side * lever * (standard ? h.standard.bodyRoll : h.bodyRoll) * rideOf(car, h, 'lean'); // along the car's forward axis
    // Stop the yaw that would carry a caught slide round into a spin.
    const w = rigid.angvel(scratch.spin);
    const inertia = (h.mass / 12) * (BODIES[car.id].width ** 2 + BODIES[car.id].length ** 2);
    const steady = -w.y * inertia * catching * 5 * FIXED_DT;
    const nod = -along * lever * (standard ? h.standard.bodyPitch : h.bodyPitch); // about the car's right-hand axis
    const rx = 1 - 2 * (q.y * q.y + q.z * q.z);
    const ry = 2 * (q.x * q.y + q.w * q.z);
    const rz = 2 * (q.x * q.z - q.w * q.y);
    rigid.applyTorqueImpulse({ x: fx * lean + rx * nod, y: fy * lean + ry * nod + steady, z: fz * lean + rz * nod }, true);

    const push = h.mass * GRAVITY * h.downforce * clamp01(Math.abs(speed) / top) * FIXED_DT;
    rigid.applyImpulse({ x: 0, y: -push, z: 0 }, false);
    if (car.flap > 0.01) {
      const held = -h.mass * h.flap.slow * car.flap * clamp01(speed / top) ** 2 * FIXED_DT;
      rigid.applyImpulse({ x: fx * held, y: 0, z: fz * held }, false);
    }
  }
  if (h.scrape) scrape(car, h.scrape, speed, v);
  car.grounded = grounded;
  car.throttle = flooded ? 0 : throttle;
  car.slip = slip;
  car.pace = Math.hypot(v.x, v.z);
  car.locked = handbrake;
  car.loose = offRoad;
  return speed;
}
