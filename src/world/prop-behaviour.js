/**
 * What happens when something runs into a prop. Every prop type has exactly one entry.
 *
 *   loose     knocked over by any car
 *   breaks    solid at low speed; above BREAK_SPEED it comes off its base and costs the car speed
 *   solid     never moves
 *   none      never touched
 *   attached  moves with the prop named in `to`, which stands at the same spot
 *
 * Shapes, in metres at scale 1, `at` measured from the foot of the prop:
 *   { cylinder: [half height, radius], at, mass }   { box: [half x, half y, half z], at, mass }
 * `overhead` shapes only exist once the prop has come loose. `cost` is the speed in m/s a car of
 * REFERENCE_MASS loses. `low` props pass under the bodywork, so they are kicked aside instead.
 */
export const BREAK_SPEED = 35 / 3.6;
export const REFERENCE_MASS = 1450;
export const MAX_AWAKE = 24; // moving at once; past this, slow ones are brought to rest sooner
export const LIGHT = 20; // kg a person can push
export const PUSH_SPEED = 1.3; // m/s a pushed prop reaches

const trunk = { kind: 'solid', shapes: [{ cylinder: [1.4, 0.2], at: [0, 1.4, 0] }] };
const newsBox = { kind: 'loose', shapes: [{ box: [0.25, 0.6, 0.22], at: [0, 0.6, 0], mass: 32 }] };

export const PROP_BEHAVIOUR = {
  bin: { kind: 'loose', shapes: [{ cylinder: [0.46, 0.3], at: [0, 0.46, 0], mass: 12 }] },
  bag: { kind: 'loose', shapes: [{ cylinder: [0.27, 0.27], at: [0, 0.27, 0], mass: 5 }] },
  barrel: { kind: 'loose', shapes: [{ cylinder: [0.45, 0.3], at: [0, 0.45, 0], mass: 18 }] },
  scrap: { kind: 'loose', low: true, shapes: [{ box: [0.65, 0.04, 0.5], at: [0, 0.04, 0], mass: 14 }] },
  newsRed: newsBox,
  newsBlue: newsBox,
  newsGreen: newsBox,
  bench: {
    kind: 'loose',
    shapes: [{ box: [0.95, 0.22, 0.25], at: [0, 0.22, 0], mass: 30 }, { box: [0.95, 0.24, 0.05], at: [0, 0.68, 0.29], mass: 10 }],
  },

  crate: { kind: 'loose', shapes: [{ box: [0.3, 0.2, 0.22], at: [0, 0.2, 0], mass: 9 }] },
  pallet: { kind: 'loose', low: true, shapes: [{ box: [0.6, 0.07, 0.5], at: [0, 0.07, 0], mass: 14 }] },
  cableDrum: { kind: 'loose', shapes: [{ cylinder: [0.33, 0.5], at: [0, 0.33, 0], mass: 42 }] },
  aBoard: { kind: 'loose', shapes: [{ box: [0.29, 0.44, 0.13], at: [0, 0.44, 0], mass: 8 }] },
  cafeTable: { kind: 'loose', shapes: [{ box: [0.85, 0.37, 0.28], at: [0, 0.37, 0], mass: 19 }] },
  planter: { kind: 'breaks', cost: 1.4, shapes: [{ box: [0.65, 0.26, 0.35], at: [0, 0.26, 0], mass: 52 }] },
  stall: { kind: 'loose', shapes: [{ box: [1.15, 0.42, 0.45], at: [0, 0.42, 0], mass: 40 }, { box: [1.2, 0.05, 0.7], at: [0, 2.2, 0], mass: 10 }] },

  lamp: {
    kind: 'breaks', pole: true, cost: 2.4,
    shapes: [{ cylinder: [3.35, 0.12], at: [0, 3.35, 0], mass: 70 }, { box: [0.08, 0.06, 1.1], at: [0, 6.86, -1.2], mass: 8, overhead: true }],
  },
  signal: {
    kind: 'breaks', pole: true, cost: 2.8,
    shapes: [
      { cylinder: [2.9, 0.13], at: [0, 2.9, 0], mass: 80 },
      { box: [0.05, 0.05, 2.3], at: [0, 5.65, -2.3], mass: 12, overhead: true },
      { box: [0.14, 0.55, 0.2], at: [0, 5.15, -4.4], mass: 6, overhead: true },
    ],
  },
  signalLamps: { kind: 'attached', to: 'signal' },
  fence: { kind: 'breaks', cost: 0.5, shapes: [{ box: [1.45, 0.95, 0.04], at: [0, 0.95, 0], mass: 13 }] },
  fenceWire: { kind: 'attached', to: 'fence' },
  busPole: { kind: 'breaks', pole: true, cost: 0.6, shapes: [{ cylinder: [1.47, 0.05], at: [0, 1.47, 0], mass: 14 }] },
  hydrant: { kind: 'breaks', cost: 2.2, shapes: [{ cylinder: [0.38, 0.17], at: [0, 0.38, 0], mass: 55 }] },

  tree: trunk,
  treeRust: trunk,
  bollard: { kind: 'solid', shapes: [{ cylinder: [0.32, 0.18], at: [0, 0.32, 0] }] },
  rubble: { kind: 'solid', shapes: [{ cylinder: [0.25, 0.6], at: [0, 0.25, 0] }] },
  busStop: {
    kind: 'solid', // open toward -z, so people can stand inside
    shapes: [
      { box: [1.85, 1.2, 0.05], at: [0, 1.2, 0.65] },
      { box: [0.05, 1.2, 0.6], at: [-1.8, 1.2, 0.08] },
      { box: [0.05, 1.2, 0.05], at: [1.8, 1.2, -0.5] },
      { box: [1.95, 0.05, 0.8], at: [0, 2.4, 0.05] },
      { box: [1.15, 0.24, 0.18], at: [0.35, 0.24, 0.38] },
    ],
  },

  scrub: { kind: 'none' },
  stones: { kind: 'none' },
  vent: { kind: 'none' },
  washing: { kind: 'none' },
};

/**
 * Colliders of a prop where the plan put it.
 * @returns {any[]} collider descriptions, without groups or friction
 */
export function standingShapes(RAPIER, prop) {
  const { shapes = [] } = PROP_BEHAVIOUR[prop.type];
  const s = prop.scale;
  const cos = Math.cos(prop.yaw);
  const sin = Math.sin(prop.yaw);
  return shapes.filter((shape) => !shape.overhead).map(({ box, cylinder, at: [x, y, z] }) => {
    const desc = box
      ? RAPIER.ColliderDesc.cuboid(box[0] * s, box[1] * s, box[2] * s).setRotation({ x: 0, y: Math.sin(prop.yaw / 2), z: 0, w: Math.cos(prop.yaw / 2) })
      : RAPIER.ColliderDesc.cylinder(cylinder[0] * s, cylinder[1] * s);
    return desc.setTranslation(prop.x + (x * cos + z * sin) * s, prop.y + y * s, prop.z + (z * cos - x * sin) * s);
  });
}

/**
 * Circles on the ground plan that cover a standing prop, for looking ahead of a car.
 * @returns {{ x: number, z: number, r: number }[]} in world coordinates
 */
export function footprint(prop) {
  const { shapes = [] } = PROP_BEHAVIOUR[prop.type];
  const cos = Math.cos(prop.yaw);
  const sin = Math.sin(prop.yaw);
  const circles = [];
  const add = (x, z, r) => circles.push({
    x: prop.x + (x * cos + z * sin) * prop.scale, z: prop.z + (z * cos - x * sin) * prop.scale, r: r * prop.scale,
  });
  for (const { box, cylinder, at: [x, , z], overhead } of shapes) {
    if (overhead) continue;
    if (cylinder) {
      add(x, z, cylinder[1]);
      continue;
    }
    const [hx, , hz] = box;
    const r = Math.min(hx, hz);
    const reach = Math.max(hx, hz) - r;
    const steps = Math.ceil(reach / r);
    for (let i = -steps; i <= steps; i++) {
      const along = steps ? (i / steps) * reach : 0;
      add(x + (hx > hz ? along : 0), z + (hx > hz ? 0 : along), r);
    }
  }
  return circles;
}
