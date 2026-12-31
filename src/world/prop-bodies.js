import { Matrix4, Quaternion, Vector3 } from 'three';
import { FIXED_DT, PLAYER } from '../config.js';
import { COLLISION } from '../core/physics.js';
import { createPool } from '../core/pool.js';
import { BODIES } from '../vehicles/car-models.js';
import { HANDLING } from '../vehicles/handling.js';
import { BREAK_SPEED, footprint, LIGHT, MAX_AWAKE, PROP_BEHAVIOUR, PUSH_SPEED, REFERENCE_MASS } from './prop-behaviour.js';

const CELL = 12;
const cellOf = (v) => Math.floor(v / CELL) + 512;
const cellKey = (ix, iz) => ix * 1024 + iz;
const LOOK_AHEAD = 2 * FIXED_DT; // a prop must be free before the car reaches it
const TOUCH = 0.04; // metres that count as contact
const SPREAD_SPEED = 0.5;
const STILL = 0.35; // m/s
const STILL_SPIN = 1.2; // radians per second
const STILL_STEPS = 30;
const HURRY = 1; // m/s; below this, props over the limit are brought to rest sooner
const FALLING = 15; // m/s down before looking for the ground
const LEAVE = 1.25; // times the speed it was hit at, plus LEAVE_EXTRA, is the fastest a prop can go
const LEAVE_EXTRA = 3;
const REACH = 5; // metres from a car's centre, on top of what it travels
const UPRIGHT = 0.5; // how far up a pole's axis points, from 1 standing to 0 flat
const TOPPLE = 0.9; // radians per second a broken-off pole starts to fall with
const LANDING = { speed: 1, steps: 12 }; // m/s of fall that end at once; steps until the next one counts
const MAX_NUDGES = 3; // then it is leaning on something, and may stay
const CLEAR_OF_ARM = 0.5; // cosine of the least angle between its fall and its own arm
const CLEAR = 0.4; // metres between a prop that is put back and whoever stands there
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3();

/**
 * Props that can move. Standing ones are fixed colliders built with their chunk. Just before a
 * car touches one, its fixed collider is switched off and a pooled body takes its place. It
 * stays where it falls until its chunk unloads.
 *
 * @param {{ physics: any, entities: any, events: any }} ctx
 * @param {{ move: (prop: object, matrix: Matrix4) => void, restore: (prop: object) => void }} visuals
 * @param {(x: number, z: number) => boolean} isSolidAt
 */
export function createPropBodies({ physics, entities, events }, visuals, isSolidAt) {
  const { RAPIER, world } = physics;
  const chunks = new Map(); // chunk key -> entries
  const cells = new Map(); // cell key -> standing entries
  const byCollider = new Map(); // collider handle -> entry
  const fallen = []; // every entry with a body
  const awake = []; // those still to be drawn moving
  const pools = new Map();
  const vehicles = entities.all('vehicle');
  const matrix = new Matrix4();
  const position = new Vector3();
  const rotation = new Quaternion();
  const v = { x: 0, y: 0, z: 0 };
  const w = { x: 0, y: 0, z: 0 };
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0, w: 1 };
  const impulse = { x: 0, y: 0, z: 0 };
  const point = { x: 0, y: 0, z: 0 };

  const createBody = ({ shapes, low }) => {
    const rigid = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.4).setAngularDamping(2).setEnabled(false));
    const colliders = shapes.map(({ box, cylinder, mass }) => world.createCollider(
      (box ? RAPIER.ColliderDesc.cuboid(...box) : RAPIER.ColliderDesc.cylinder(...cylinder))
        .setMass(mass).setFriction(0.6).setRestitution(0.15).setCollisionGroups(low ? COLLISION.looseLow : COLLISION.loose), rigid));
    return { rigid, colliders };
  };
  const poolFor = (type) => {
    const behaviour = PROP_BEHAVIOUR[type];
    if (!pools.has(behaviour)) pools.set(behaviour, createPool(() => createBody(behaviour), ({ rigid }) => rigid.setEnabled(false)));
    return pools.get(behaviour);
  };

  const leaveCell = (entry) => {
    const list = cells.get(entry.cell);
    const at = list.indexOf(entry);
    if (at >= 0) list.splice(at, 1);
  };

  /** Swap the fixed collider for a moving body, standing exactly where the prop stood. */
  const loosen = (entry, limit) => {
    const { prop, behaviour } = entry;
    leaveCell(entry);
    for (const collider of entry.fixed) {
      byCollider.delete(collider.handle);
      collider.setEnabled(false);
    }
    const body = poolFor(prop.type).acquire();
    entry.body = body;
    fallen.push(entry);
    behaviour.shapes.forEach(({ box, cylinder, at }, i) => {
      const collider = body.colliders[i];
      const s = prop.scale;
      if (box) collider.setHalfExtents({ x: box[0] * s, y: box[1] * s, z: box[2] * s });
      else {
        collider.setHalfHeight(cylinder[0] * s);
        collider.setRadius(cylinder[1] * s);
      }
      collider.setTranslationWrtParent({ x: at[0] * s, y: at[1] * s, z: at[2] * s });
      byCollider.set(collider.handle, entry);
    });
    const { rigid } = body;
    entry.position.set(prop.x, prop.y + 0.01, prop.z);
    entry.rotation.setFromAxisAngle(UP, prop.yaw);
    entry.lastPosition.copy(entry.position);
    entry.lastRotation.copy(entry.rotation);
    entry.resting = false;
    entry.pace = 0;
    entry.limit = limit;
    entry.still = 0;
    entry.nudges = 0;
    entry.sinking = 0;
    entry.landed = 0;
    rigid.setEnabled(true);
    rigid.setTranslation(entry.position, true);
    rigid.setRotation(entry.rotation, true);
    rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
    rigid.setAngvel({ x: 0, y: 0, z: 0 }, true);
    // Things standing in one another, such as a heap of bags, come loose together.
    const near = cells.get(entry.cell);
    for (let i = near.length - 1; i >= 0; i--) {
      const other = near[i];
      if (!other || other.behaviour.kind !== 'loose') continue;
      if (Math.hypot(other.prop.x - prop.x, other.prop.z - prop.z) < (other.circles[0].r + entry.circles[0].r) * 0.98) loosen(other, limit);
    }
  };

  const isFree = ({ x, z, r }) => {
    for (const [id, { current }] of entities.all('transform')) {
      const vehicle = entities.get(id, 'vehicle');
      const room = r + CLEAR + (vehicle ? BODIES[vehicle.type].length / 2 : PLAYER.radius);
      if (Math.hypot(current.position.x - x, current.position.z - z) < room) return false;
    }
    return true;
  };

  /** Its body goes back to the pool, and it is drawn where the plan has it. */
  const putAway = (entry) => {
    for (const collider of entry.body.colliders) byCollider.delete(collider.handle);
    setGhost(entry, false);
    poolFor(entry.prop.type).release(entry.body);
    entry.body = null;
    fallen.splice(fallen.indexOf(entry), 1);
    const at = awake.indexOf(entry);
    if (at >= 0) awake.splice(at, 1);
    for (const prop of entry.parts) visuals.restore(prop);
  };

  const report = (entry, vehicleId, strength) => {
    const { type, x, y, z } = entry.prop;
    events.emit('prop_hit', { type, vehicleId, strength, position: { x, y, z } });
  };

  /** Says once that a falling prop met something: `v` is how it moves now, `sinking` how it fell a step ago. */
  const listenForLanding = (entry) => {
    entry.landed -= 1;
    const stopped = v.y - entry.sinking;
    if (entry.sinking < -LANDING.speed && stopped > LANDING.speed && entry.landed <= 0) {
      entry.landed = LANDING.steps;
      entry.body.rigid.worldCom(point);
      const { x, y, z } = point;
      events.emit('prop_landed', { type: entry.prop.type, strength: stopped, position: { x, y, z } });
    }
    entry.sinking = v.y;
  };

  /**
   * How fast the car closes on a prop it is about to touch, or -1. Works in the car's own frame:
   * the car stands still and the prop comes toward it.
   */
  const closing = (entry, car, body, fx, fz, seconds) => {
    if ((!entry.behaviour.low && p.y - body.hull / 2 > entry.top + 0.1) || p.y + body.hull / 2 + body.cabin.height < entry.prop.y) return -1;
    for (const c of entry.circles) {
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const px = v.x + w.y * dz; // speed of the bodywork at the prop
      const pz = v.z - w.y * dx;
      const along = dx * fx + dz * fz;
      const across = dx * -fz + dz * fx;
      const goAlong = px * fx + pz * fz;
      const goAcross = px * -fz + pz * fx;
      const steps = Math.ceil((Math.hypot(px, pz) * seconds) / 0.25) || 1;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * seconds;
        const outAlong = Math.max(0, Math.abs(along - goAlong * t) - body.length / 2);
        const outAcross = Math.max(0, Math.abs(across - goAcross * t) - body.width / 2);
        if (Math.hypot(outAlong, outAcross) < c.r + TOUCH) return Math.hypot(px, pz);
      }
    }
    return -1;
  };

  /**
   * Slow a body down so that it falls asleep by itself. Never call sleep() on it: next to something
   * awake, Rapier then keeps adding gravity but skips the ground, and it sinks.
   */
  const calm = (rigid, keep) => {
    rigid.linvel(v);
    rigid.angvel(w);
    v.x *= keep;
    v.y = Math.min(v.y, 0); // still falls
    v.z *= keep;
    w.x *= keep;
    w.y *= keep;
    w.z *= keep;
    rigid.setLinvel(v, false);
    rigid.setAngvel(w, false);
  };
  /** Calming a pole on its way down would hold it upright. */
  const upright = ({ behaviour, rotation: { x, z } }) => behaviour.pole && 1 - 2 * (x * x + z * z) > UPRIGHT;
  const setGhost = (entry, on) => {
    if (entry.ghost === on) return;
    entry.ghost = on;
    const solid = entry.behaviour.low ? COLLISION.looseLow : COLLISION.loose;
    for (const collider of entry.body.colliders) collider.setCollisionGroups(on ? COLLISION.looseUnder : solid);
  };
  /** Something under the bodywork must not jack the car up: cars pass over it until it is clear. */
  const passOver = (body, fx, fz) => {
    for (const entry of fallen) {
      const { x, y, z } = entry.position;
      const dx = x - p.x;
      const dz = z - p.z;
      if (Math.abs(dx) > REACH || Math.abs(dz) > REACH) continue;
      entry.body.rigid.worldCom(point);
      const along = Math.abs((point.x - p.x) * fx + (point.z - p.z) * fz);
      const across = Math.abs((point.x - p.x) * -fz + (point.z - p.z) * fx);
      if (along > body.length / 2 + entry.size || across > body.width / 2 + entry.size) continue;
      entry.limit = Math.max(entry.limit, Math.hypot(v.x, v.z) * LEAVE + LEAVE_EXTRA);
      if (entry.ghost) entry.under = true;
      else if (along < body.length / 2 && across < body.width / 2 && Math.min(y, point.y) < p.y) {
        setGhost(entry, true);
        entry.under = true;
      }
    }
  };

  /** Start a pole falling about its foot, in a level direction of length 1. */
  const topple = ({ prop, behaviour, body }, dx, dz) => {
    const height = behaviour.shapes[0].at[1] * prop.scale;
    body.rigid.setLinvel({ x: dx * TOPPLE * height, y: 0, z: dz * TOPPLE * height }, true);
    body.rigid.setAngvel({ x: dz * TOPPLE, y: 0, z: -dx * TOPPLE }, true);
  };
  /**
   * A car touches a pole it breaks off too briefly to tip it, so start the fall here: away from the car,
   * but to one side of the pole's own arm, or it would come to rest propped up on it.
   */
  const fell = (entry) => {
    const { prop, behaviour } = entry;
    const pace = Math.hypot(v.x, v.z) || 1;
    let dx = v.x / pace;
    let dz = v.z / pace;
    const arm = behaviour.shapes.find((shape) => shape.overhead);
    if (arm) {
      const ax = Math.sin(prop.yaw) * Math.sign(arm.at[2]);
      const az = Math.cos(prop.yaw) * Math.sign(arm.at[2]);
      if (dx * ax + dz * az > CLEAR_OF_ARM) {
        const side = (dx * az - dz * ax < 0 ? -1 : 1) * Math.sqrt(1 - CLEAR_OF_ARM ** 2);
        dx = ax * CLEAR_OF_ARM + az * side;
        dz = az * CLEAR_OF_ARM - ax * side;
      }
    }
    topple(entry, dx, dz);
  };

  const strike = (entry, vehicleId, vehicle, speed) => {
    const { behaviour } = entry;
    const { rigid } = vehicle.car;
    loosen(entry, speed * LEAVE + LEAVE_EXTRA);
    if (behaviour.cost) {
      const { mass } = HANDLING[vehicle.type];
      const pace = Math.hypot(v.x, v.z) || 1;
      const lost = Math.min(pace * 0.5, (behaviour.cost * REFERENCE_MASS) / mass) * mass;
      impulse.x = (-v.x / pace) * lost;
      impulse.y = 0;
      impulse.z = (-v.z / pace) * lost;
      rigid.applyImpulse(impulse, true);
      rigid.linvel(v);
    }
    if (behaviour.pole) fell(entry);
    if (behaviour.low) {
      entry.body.rigid.setLinvel({ x: v.x * 0.35, y: Math.min(2.2, speed * 0.12), z: v.z * 0.35 }, true);
      entry.body.rigid.setAngvel({ x: v.z * 0.15, y: (entry.prop.x % 1) * speed * 0.3, z: -v.x * 0.15 }, true);
    }
    report(entry, vehicleId, speed);
  };

  /** A moving prop frees the standing ones it runs into; otherwise they would wedge it against a car. */
  const spread = (mover) => {
    if (mover.resting || mover.behaviour.kind !== 'loose' || mover.pace < SPREAD_SPEED) return;
    const { rigid } = mover.body;
    rigid.worldCom(p);
    const { x, z } = p;
    const reach = mover.size + mover.pace * LOOK_AHEAD;
    const far = reach + 1;
    for (let ix = cellOf(x - far); ix <= cellOf(x + far); ix++) {
      for (let iz = cellOf(z - far); iz <= cellOf(z + far); iz++) {
        const list = cells.get(cellKey(ix, iz));
        if (!list) continue;
        for (let i = list.length - 1; i >= 0; i--) {
          const entry = list[i];
          if (!entry || entry.behaviour.kind !== 'loose' || p.y - mover.size > entry.top) continue;
          for (const c of entry.circles) {
            if (Math.hypot(c.x - x, c.z - z) > reach + c.r) continue;
            loosen(entry, mover.limit);
            report(entry, null, mover.pace);
            break;
          }
        }
      }
    }
  };

  return {
    get awakeCount() {
      return fallen.filter(({ body: { rigid } }) => rigid.isEnabled() && !rigid.isSleeping()).length;
    },
    get fallenCount() {
      return fallen.length;
    },
    get standingCount() {
      let n = 0;
      for (const list of cells.values()) n += list.length;
      return n;
    },

    /**
     * Register the props of a chunk whose colliders were just built.
     * @param {{ prop: object, colliders: any[] }[]} built
     */
    addChunk(key, chunk, built) {
      const entries = [];
      for (const { prop, colliders } of built) {
        const behaviour = PROP_BEHAVIOUR[prop.type];
        if (behaviour.kind !== 'loose' && behaviour.kind !== 'breaks') continue;
        const parts = [prop];
        for (const other of chunk.props) {
          if (PROP_BEHAVIOUR[other.type].to === prop.type && other.x === prop.x && other.z === prop.z) parts.push(other);
        }
        const entry = {
          prop, parts, behaviour, fixed: colliders, body: null, resting: false, pace: 0, still: 0, nudges: 0, sinking: 0, landed: 0, limit: LEAVE_EXTRA, ghost: false, under: false,
          size: Math.max(...behaviour.shapes[0].box ?? behaviour.shapes[0].cylinder) * prop.scale,
          circles: footprint(prop), cell: cellKey(cellOf(prop.x), cellOf(prop.z)),
          top: prop.y + Math.max(...behaviour.shapes.map((s) => s.at[1] + (s.box?.[1] ?? s.cylinder[0]))) * prop.scale,
          position: new Vector3(), rotation: new Quaternion(), lastPosition: new Vector3(), lastRotation: new Quaternion(),
        };
        entries.push(entry);
        for (const collider of colliders) byCollider.set(collider.handle, entry);
        if (!cells.has(entry.cell)) cells.set(entry.cell, []);
        cells.get(entry.cell).push(entry);
      }
      chunks.set(key, entries);
    },
    /** Put everything back. The chunk's fixed colliders are removed by whoever built them. */
    removeChunk(key) {
      for (const entry of chunks.get(key) ?? []) {
        if (!entry.body) {
          leaveCell(entry);
          for (const collider of entry.fixed) byCollider.delete(collider.handle);
          continue;
        }
        putAway(entry);
      }
      chunks.delete(key);
    },
    /**
     * Stand fallen props up again, except where a car or a person is in the way.
     * @param {object[]} [entries] what an earlier call returned; all of them by default
     * @returns {object[]} those that had to stay down
     */
    restore(entries = fallen) {
      const blocked = [];
      const hydrants = [];
      let done = 0;
      for (const entry of [...entries]) {
        if (!entry.body) continue; // its chunk was unloaded, which puts it back too
        if (!entry.circles.every(isFree)) {
          blocked.push(entry);
          continue;
        }
        putAway(entry);
        for (const collider of entry.fixed) {
          collider.setEnabled(true);
          byCollider.set(collider.handle, entry);
        }
        cells.get(entry.cell).push(entry);
        done += 1;
        if (entry.prop.type === 'hydrant') hydrants.push({ x: entry.prop.x, z: entry.prop.z });
      }
      if (done) events.emit('props_restored', { hydrants });
      return blocked;
    },

    /** Something soft, as water, pushes light things within `reach` metres. @param {number} speed m/s they get at most */
    wash(x, z, reach, dirX, dirZ, speed) {
      const light = ({ behaviour }) => behaviour.kind === 'loose' && behaviour.shapes.reduce((sum, { mass }) => sum + mass, 0) < 30;
      for (let ix = cellOf(x - reach); ix <= cellOf(x + reach); ix++) {
        for (let iz = cellOf(z - reach); iz <= cellOf(z + reach); iz++) {
          for (const entry of [...(cells.get(cellKey(ix, iz)) ?? [])]) if (!entry.body && light(entry) && Math.hypot(entry.prop.x - x, entry.prop.z - z) < reach) loosen(entry, speed + LEAVE_EXTRA);
        }
      }
      for (const entry of fallen) {
        if (!light(entry) || Math.hypot(entry.position.x - x, entry.position.z - z) > reach) continue;
        const { rigid } = entry.body;
        rigid.linvel(v);
        const more = speed - (v.x * dirX + v.z * dirZ);
        if (more > 0) rigid.setLinvel({ x: v.x + dirX * more * 0.12, y: v.y, z: v.z + dirZ * more * 0.12 }, true);
      }
    },

    /** Before the physics step: free whatever a car is about to touch. */
    fixedUpdate() {
      for (let i = fallen.length - 1; i >= 0; i--) spread(fallen[i]);
      for (const entry of fallen) entry.under = false;
      for (const [id, vehicle] of vehicles) {
        const { car } = vehicle;
        if (!car || car.rigid.isSleeping()) continue;
        car.rigid.translation(p);
        car.rigid.linvel(v);
        car.rigid.angvel(w);
        car.rigid.rotation(q);
        let fx = -2 * (q.x * q.z + q.w * q.y);
        let fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
        const flat = Math.hypot(fx, fz) || 1;
        fx /= flat;
        fz /= flat;
        if (fallen.length) passOver(BODIES[vehicle.type], fx, fz);
        const reach = REACH + Math.hypot(v.x, v.z) * LOOK_AHEAD;
        for (let ix = cellOf(p.x - reach); ix <= cellOf(p.x + reach); ix++) {
          for (let iz = cellOf(p.z - reach); iz <= cellOf(p.z + reach); iz++) {
            const list = cells.get(cellKey(ix, iz));
            if (!list) continue;
            for (let i = list.length - 1; i >= 0; i--) {
              const entry = list[i];
              if (!entry || Math.abs(entry.prop.x - p.x) > reach || Math.abs(entry.prop.z - p.z) > reach) continue;
              const breaks = entry.behaviour.kind === 'breaks';
              const speed = closing(entry, car, BODIES[vehicle.type], fx, fz, breaks ? FIXED_DT * 1.2 : LOOK_AHEAD);
              if (speed < 0 || (breaks && speed < BREAK_SPEED)) continue;
              strike(entry, id, vehicle, speed);
            }
          }
        }
      }
      for (const entry of fallen) if (entry.ghost && !entry.under) setGhost(entry, false);
    },

    /** After the physics step: read poses back and keep the number of moving props down. */
    afterStep() {
      let moving = 0;
      for (const entry of fallen) {
        const { rigid } = entry.body;
        if (rigid.isSleeping() || !rigid.isEnabled()) {
          entry.resting = true;
          continue;
        }
        entry.resting = false;
        if (!awake.includes(entry)) awake.push(entry);
        moving += 1;
        entry.lastPosition.copy(entry.position);
        entry.lastRotation.copy(entry.rotation);
        rigid.translation(entry.position);
        rigid.rotation(q);
        entry.rotation.set(q.x, q.y, q.z, q.w);
        // The ground here may have unloaded before the prop's own chunk.
        if (!isSolidAt(entry.position.x, entry.position.z)) rigid.setEnabled(false);
        rigid.linvel(v);
        rigid.angvel(w);
        entry.pace = Math.hypot(v.x, v.y, v.z);
        listenForLanding(entry);
        // Squeezed between a car and something solid, a light thing would shoot off like a pip.
        if (entry.pace > entry.limit && v.y > -entry.limit) {
          const k = entry.limit / entry.pace;
          impulse.x = v.x * k;
          impulse.y = v.y * k;
          impulse.z = v.z * k;
          rigid.setLinvel(impulse, true);
          entry.pace = entry.limit;
          entry.sinking = impulse.y;
        }
        // Pressed through the ground: leave it there, out of sight, until the chunk unloads.
        if (v.y < -FALLING && physics.groundBelow(entry.position.x, entry.position.y, entry.position.z) === null) rigid.setEnabled(false);
        // Round things creep for a long time before the engine calls them still.
        entry.still = entry.pace < STILL && Math.hypot(w.x, w.y, w.z) < STILL_SPIN ? entry.still + 1 : 0;
        if (entry.still <= STILL_STEPS) continue;
        if (upright(entry) && entry.nudges < MAX_NUDGES) {
          // Balanced, or propped up on its own arm: tip it at right angles to the arm.
          entry.nudges += 1;
          entry.still = 0;
          const { x, y, z, w: s } = entry.rotation;
          const ax = 2 * (x * z + s * y);
          const az = 1 - 2 * (x * x + y * y);
          const size = Math.hypot(ax, az) || 1;
          topple(entry, az / size, -ax / size);
        } else calm(rigid, 0);
      }
      if (moving <= MAX_AWAKE) return;
      for (const entry of fallen) if (entry.pace < HURRY && !entry.body.rigid.isSleeping() && !upright(entry)) calm(entry.body.rigid, 0.8);
    },

    /** Draw moving props between their last two poses, and once more when they come to rest. */
    update(alpha) {
      for (let i = awake.length - 1; i >= 0; i--) {
        const entry = awake[i];
        const t = entry.resting ? 1 : alpha;
        matrix.compose(
          position.lerpVectors(entry.lastPosition, entry.position, t),
          rotation.slerpQuaternions(entry.lastRotation, entry.rotation, t),
          ONE.setScalar(entry.prop.scale),
        );
        for (const prop of entry.parts) visuals.move(prop, matrix);
        if (entry.resting) awake.splice(i, 1);
      }
    },

    /**
     * A person walks into something. Light props give way a little.
     * @param {number} handle collider touched
     * @param {{ x: number, z: number }} velocity of the person
     */
    push(handle, velocity) {
      const entry = byCollider.get(handle);
      const pace = Math.hypot(velocity.x, velocity.z);
      if (!entry || pace < 0.5) return;
      const mass = entry.behaviour.shapes[0].mass;
      if (mass > LIGHT) return;
      const at = entry.body ? entry.body.rigid.translation(p) : entry.prop;
      const dx = velocity.x / pace;
      const dz = velocity.z / pace;
      if (entry.body) {
        entry.body.rigid.linvel(v);
        if (v.x * dx + v.z * dz >= PUSH_SPEED) return;
      } else {
        loosen(entry, LEAVE_EXTRA);
        report(entry, null, pace);
      }
      impulse.x = dx * mass * PUSH_SPEED * 0.5;
      impulse.y = 0;
      impulse.z = dz * mass * PUSH_SPEED * 0.5;
      point.x = at.x;
      point.y = at.y + entry.behaviour.shapes[0].at[1];
      point.z = at.z;
      entry.body.rigid.applyImpulseAtPoint(impulse, point, true);
    },
  };
}
