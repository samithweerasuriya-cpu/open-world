import * as THREE from 'three';
import { MARKS, PLAYER } from '../config.js';
import { BODIES } from '../vehicles/car-models.js';
import { extend, shared } from './shader-kit.js';
import { groundAt } from './underfoot.js';

const [RUBBER, RUT, PRINT, WET] = [0, 1, 2, 3];
const LOOSE = { sand: 1, soil: 0.8, grass: 0.45 }; // how deep a mark gets there
const share = (value, [from, to]) => Math.min(1, Math.max(0, (value - from) / (to - from)));

const LOOK = {
  key: 'ground-marks',
  vertexHead: `
    attribute vec4 mark;
    attribute float born;
    varying vec4 vMark;
  `,
  // An old mark shrinks to nothing, so that it costs no pixels.
  vertexBody: `vMark = mark;
    float gone = (uTime - born) / ${MARKS.lasts.toFixed(1)};
    vMark.z *= 1.0 - smoothstep(0.7, 1.0, gone);
    if (gone >= 1.0) transformed = vec3(0.0, -1000.0, 0.0);`,
  fragmentHead: 'varying vec4 vMark;\n',
  color: `
    float across = vMark.x, along = vMark.y, much = vMark.z;
    float grain = texture2D(uGrain, vWorld.xz * 0.9).g;
    if (vMark.w < 0.5) {
      // Rubber: darkest in two lines under the edges of the tyre, worn away by the grain of the road.
      float line = 0.65 + 0.35 * smoothstep(0.3, 0.75, abs(across));
      diffuseColor = vec4(vec3(0.012), much * line * smoothstep(1.0, 0.82, abs(across)) * (0.45 + 0.55 * grain));
    } else if (vMark.w < 1.5) {
      // A rut: pressed dark in the middle with the tread in it, a pale rim beside it.
      float inside = smoothstep(0.78, 0.62, abs(across));
      float tread = 0.75 + 0.25 * smoothstep(-0.3, 0.3, sin(along * 34.0 + abs(across) * 5.0));
      float rim = smoothstep(0.62, 0.8, abs(across)) * smoothstep(1.0, 0.88, abs(across));
      diffuseColor = vec4(mix(vec3(0.42, 0.37, 0.29), vec3(0.055, 0.045, 0.034), inside), much * (inside * 0.5 * tread + rim * 0.22) * (0.7 + 0.6 * grain));
    } else if (vMark.w > 2.5) {
      // Water: dark, with a ragged edge.
      float edge = length(vec2(across, along)) + (grain - 0.5) * 0.5;
      diffuseColor = vec4(vec3(0.02, 0.022, 0.025), much * 0.5 * smoothstep(0.95, 0.55, edge));
    } else {
      // A shoe: sole and heel.
      vec2 sole = vec2(across * 1.05, (along - 0.67) * 3.1), heel = vec2(across * 1.45, (along - 0.15) * 6.6);
      float inside = max(smoothstep(1.0, 0.7, length(sole)), smoothstep(1.0, 0.7, length(heel)));
      diffuseColor = vec4(0.055, 0.045, 0.034, much * inside * 0.42);
    }
  `,
};

/**
 * What the player leaves on the ground: rubber where tyres slide on hard ground, tracks and footprints where it is
 * loose. A ring of quads in one draw call: the oldest go first, and all fade in the end. Nothing here acts on the car.
 */
export function createGroundMarks(ctx) {
  const { scene, plan, player, entities, vehicles, physics } = ctx;
  const { most, lift, piece } = MARKS;
  const geometry = new THREE.BufferGeometry();
  const attribute = (name, size, start = 0) => {
    const made = new THREE.BufferAttribute(new Float32Array(most * 4 * size).fill(start), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, made);
    return made;
  };
  const position = attribute('position', 3);
  const normal = attribute('normal', 3);
  const mark = attribute('mark', 4);
  const born = attribute('born', 1, -1e6);
  const index = new Uint16Array(most * 6);
  for (let i = 0; i < most; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);
  const material = extend(new THREE.MeshLambertMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }), LOOK);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  let next = 0;
  let used = 0;
  const take = () => {
    const quad = next;
    next = (next + 1) % most;
    used = Math.max(used, quad + 1);
    geometry.setDrawRange(0, used * 6);
    return quad;
  };
  const put = (quad, corner, x, y, z, n, across, along, strength, kind) => {
    const i = quad * 4 + corner;
    position.setXYZ(i, x, y, z);
    normal.setXYZ(i, n.x, n.y, n.z);
    mark.setXYZW(i, across, along, strength, kind);
    born.setX(i, shared.uTime.value);
  };
  const send = (quad) => {
    for (const part of [position, normal, mark, born]) {
      part.addUpdateRange(quad * 4 * part.itemSize, 4 * part.itemSize);
      part.needsUpdate = true;
    }
  };

  // One line behind each wheel: where its last piece began, and that end's two corners.
  const lines = Array.from({ length: 4 }, () => ({ quad: -1, kind: -1, x: 0, y: 0, z: 0, along: 0, strength: 0, left: new THREE.Vector3(), right: new THREE.Vector3(), joined: false, ground: 'asphalt' }));
  const at = new THREE.Vector3();
  const up = new THREE.Vector3();
  const way = new THREE.Vector3();
  const side = new THREE.Vector3();
  const stop = (line) => (line.quad = -1);
  let driven = null;
  /** The next piece starts where the wheel is now. */
  const begin = (line, kind, along, strength, joined) => {
    line.quad = take();
    line.kind = kind;
    line.x = at.x;
    line.y = at.y;
    line.z = at.z;
    line.along = along;
    line.strength = strength;
    line.joined = joined;
  };

  const drag = (line, kind, half, strength) => {
    if (line.quad >= 0 && (line.kind !== kind || Math.hypot(at.x - line.x, at.y - line.y, at.z - line.z) > MARKS.jump)) stop(line);
    if (line.quad < 0) {
      begin(line, kind, 0, 0, false);
      return; // its first piece begins here, and is empty until the wheel has moved
    }
    way.set(at.x - line.x, at.y - line.y, at.z - line.z);
    const far = way.length();
    if (far < 0.05) return;
    side.crossVectors(way, up).setLength(half);
    const { quad, along } = line;
    if (!line.joined) {
      line.left.set(line.x, line.y, line.z).sub(side);
      line.right.set(line.x, line.y, line.z).add(side);
    }
    put(quad, 0, line.left.x, line.left.y, line.left.z, up, -1, along, line.strength, kind);
    put(quad, 1, line.right.x, line.right.y, line.right.z, up, 1, along, line.strength, kind);
    put(quad, 2, at.x - side.x, at.y - side.y, at.z - side.z, up, -1, along + far, strength, kind);
    put(quad, 3, at.x + side.x, at.y + side.y, at.z + side.z, up, 1, along + far, strength, kind);
    send(quad);
    if (far < piece) return;
    line.left.copy(at).sub(side);
    line.right.copy(at).add(side);
    begin(line, kind, (along + far) % 100, strength, true);
    line.ground = groundAt(plan, at.x, at.z, at.y);
  };

  /** Heel and toe each on the ground below them, so that a print lies on a slope. */
  const step = (foot) => {
    const { x, y, z } = player.transform.render.position;
    const feet = y - PLAYER.halfHeight - PLAYER.radius;
    const depth = LOOSE[groundAt(plan, x, z, feet)];
    if (!depth) return;
    const { velocity } = player.state;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < MARKS.slowest) return;
    way.set(velocity.x / speed, 0, velocity.z / speed);
    side.set(-way.z, 0, way.x);
    const { length, half, apart } = MARKS.shoe;
    const ahead = (player.character.strideAt?.(speed) ?? 1.5) * 0.25;
    const heelX = x + way.x * ahead + side.x * apart * foot;
    const heelZ = z + way.z * ahead + side.z * apart * foot;
    const heel = physics.groundBelow(heelX, feet + 0.6, heelZ, 1.4);
    const toe = physics.groundBelow(heelX + way.x * length, feet + 0.6, heelZ + way.z * length, 1.4);
    if (heel === null || toe === null) return;
    const quad = take();
    up.set(0, 1, 0);
    for (let corner = 0; corner < 4; corner++) {
      const across = corner % 2 ? 1 : -1;
      const front = corner > 1 ? 1 : 0;
      put(quad, corner, heelX + way.x * length * front + side.x * half * across, (front ? toe : heel) + lift,
        heelZ + way.z * length * front + side.z * half * across, up, across, front, depth, PRINT);
    }
    send(quad);
  };
  let halfStep = 0;

  return {
    /** How many pieces were laid so far, at most `MARKS.most`. */
    get used() {
      return used;
    },
    /** A wet place, `radius` metres wide. */
    wet(x, y, z, radius, strength = 0.8) {
      const ground = physics.groundBelow(x, y + 1, z, 2.5);
      if (ground === null) return;
      const quad = take();
      up.set(0, 1, 0);
      for (let corner = 0; corner < 4; corner++) {
        const [across, along] = [corner % 2 ? 1 : -1, corner > 1 ? 1 : -1];
        put(quad, corner, x + across * radius, ground + lift, z - along * radius, up, across, along, strength, WET);
      }
      send(quad);
    },
    /** After the cars have moved. */
    fixedUpdate() {
      const id = player.state.vehicleId;
      if (id !== driven) lines.forEach(stop);
      driven = id;
      const vehicle = id === null ? null : entities.get(id, 'vehicle');
      if (!vehicle?.car) return;
      const { car } = vehicle;
      const { controller } = car;
      const half = BODIES[vehicle.type].wheel.width / 2;
      const sliding = share(car.slip, MARKS.slip) * share(car.pace, MARKS.pace);
      const dry = 1 - MARKS.washed * (ctx.weather?.wet ?? 0);
      for (let i = 0; i < 4; i++) {
        const line = lines[i];
        const rear = i > 1;
        if (car.pace < MARKS.slowest || vehicle.flooded || !controller.wheelIsInContact(i) || !controller.wheelContactPoint(i, at)) {
          stop(line);
          continue;
        }
        if (line.quad < 0) line.ground = groundAt(plan, at.x, at.z, at.y);
        controller.wheelContactNormal(i, up);
        at.addScaledVector(up, lift);
        const depth = LOOSE[line.ground];
        const slide = Math.max(sliding, rear && car.locked ? MARKS.locked * share(car.pace, MARKS.pace) : 0);
        // On loose ground the rear wheels run in the tracks of the front ones, unless the car slides.
        const strength = depth ? depth * (rear ? 0.6 + 0.4 * slide : slide) : slide * dry;
        if (strength < 0.03) stop(line);
        else drag(line, depth ? RUT : RUBBER, half * (depth ? 1.35 : 1), strength);
      }
    },
    /** Once per frame of play, after the character has moved. */
    update() {
      const now = Math.floor(player.character.phase * 2);
      const stepped = now !== halfStep;
      halfStep = now;
      if (!stepped || player.state.vehicleId !== null || player.boarding || !player.state.grounded) return;
      step(now === 0 ? -1 : 1); // the left foot comes down at the start of the gait
    },
  };
}
