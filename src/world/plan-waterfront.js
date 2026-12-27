import { DECK_HEIGHT, SEA_LEVEL } from '../config.js';
import { createRng } from '../core/rng.js';

const BOARDWALK_WIDTH = 13;
const PIERS = [
  { at: 0.14, width: 8, length: 62, cargo: false },
  { at: 0.38, width: 26, length: 92, cargo: true },
  { at: 0.64, width: 26, length: 80, cargo: true },
  { at: 0.86, width: 8, length: 70, cargo: false },
];
const STEEL = 0x5d6468;
const TIMBER = 0x5b5148;
export const CONTAINER_COLORS = [0x7a4a3c, 0x4e5f6b, 0x6b6d5a, 0x8a7a5c, 0x5c4a4e, 0x7f8482];

/** Boardwalk first, then the docks reaching out from it. */
export function planDecks(cityRect) {
  const edge = cityRect.x0 - BOARDWALK_WIDTH;
  const span = cityRect.z1 - cityRect.z0;
  return [
    { x0: edge, x1: cityRect.x0, z0: cityRect.z0, z1: cityRect.z1, boardwalk: true },
    ...PIERS.map((pier) => {
      const z = cityRect.z0 + pier.at * span;
      return { x0: edge - pier.length, x1: edge, z0: z - pier.width / 2, z1: z + pier.width / 2, cargo: pier.cargo };
    }),
  ];
}

export function planWaterfront(rng, { cityRect }, [boardwalk, ...piers], add) {
  const y = DECK_HEIGHT;
  const edge = boardwalk.x0;

  // Railing in runs with gaps, so the shore stays reachable; docks stay open.
  for (let z = boardwalk.z0 + 4; z < boardwalk.z1 - 12; z += 16) {
    const run = 11;
    if (piers.some((p) => z < p.z1 + 1 && z + run > p.z0 - 1)) continue;
    const x = edge + 0.25;
    const middle = z + run / 2;
    add.box(x, y, middle, 0.14, 1.05, run, 0, { hidden: true });
    for (const height of [0.5, 0.98]) add.box(x, y + height, middle, 0.07, 0.07, run, STEEL, { solid: false });
    for (let k = 0; k <= 4; k++) add.box(x, y, z + (k * run) / 4, 0.09, 1, 0.09, STEEL, { solid: false });
  }
  for (let z = boardwalk.z0 + 8; z < boardwalk.z1; z += 21) {
    add.prop('lamp', edge + 1, y, z, -Math.PI / 2);
    add.prop('bench', edge + 3.2, y, z + 7, Math.PI / 2);
    if (rng.chance(0.5)) add.prop('bin', edge + 1.4, y, z + 10, 0);
  }

  for (const pier of piers) {
    const middle = (pier.z0 + pier.z1) / 2;
    for (let x = pier.x0 + 2; x < pier.x1; x += 9) {
      for (const z of [pier.z0 + 0.5, pier.z1 - 0.5]) {
        add.box(x, -9, z, 0.6, 9 + y - 0.3, 0.6, TIMBER, { solid: false });
        add.prop('bollard', x, y, z);
      }
    }
    if (!pier.cargo) {
      add.prop('lamp', pier.x0 + 1.5, y, middle, -Math.PI / 2);
      add.box(pier.x0 + 7, y, middle - 2, 3.4, 2.6, 2.8, 0x7c7468, { top: 0x4b4c4b });
      continue;
    }
    planCargo(rng, pier, middle, y, add);
  }
}

function planCargo(rng, pier, middle, y, add) {
  // Shed near the shore, containers along one side, a crane at the end, a barge alongside.
  const shedX = pier.x1 - 22;
  add.box(shedX, y, pier.z0 + 6.5, 28, 5.5, 9, 0x858078, { top: null, skin: 'shed' });
  add.box(shedX, y + 5.5, pier.z0 + 6.5, 28.6, 1.8, 9.6, 0x4f5253, { topZ: 0.6, skin: 'shed' });
  for (const offset of [-8, 0, 8]) add.box(shedX + offset, y, pier.z0 + 11.05, 4, 3.6, 0.12, 0x5a4a40, { solid: false });

  for (let x = pier.x0 + 26; x < pier.x1 - 40; x += 6.6) {
    for (let row = 0; row < 2; row++) {
      const stack = rng.int(0, 3);
      for (let k = 0; k < stack; k++) {
        add.box(x, y + k * 2.6, pier.z0 + 2.2 + row * 2.7, 6.1, 2.55, 2.44, rng.pick(CONTAINER_COLORS), { skin: 'container' });
      }
    }
  }

  const craneX = pier.x0 + 12;
  const paint = 0x8a6f3a;
  for (const dx of [-4, 4]) for (const dz of [-7, 7]) add.box(craneX + dx, y, middle + dz, 0.8, 15, 0.8, paint);
  for (const dz of [-7, 7]) add.box(craneX, y + 9, middle + dz, 8, 0.6, 0.6, paint, { solid: false });
  add.box(craneX, y + 15, middle, 9.4, 1.4, 15.4, paint, { solid: false, bottom: true });
  add.box(craneX, y + 16.4, middle + 6, 1.4, 1.2, 40, paint, { solid: false, bottom: true });
  add.box(craneX, y + 16.4, middle - 4, 3, 3, 4, 0x5f5a50, { solid: false });
  add.box(craneX, y + 17.6, middle + 2, 0.8, 7, 0.8, paint, { solid: false });
  add.box(craneX, y + 7.5, middle + 20, 0.08, 9, 0.08, 0x2c2e30, { solid: false });

  const bargeZ = pier.z1 + 7;
  const bargeX = pier.x0 + 26;
  add.box(bargeX, SEA_LEVEL - 1.2, bargeZ, 34, 3, 9, 0x4c3f3a, { topX: 38, topZ: 10, top: 0x5a5852 });
  add.box(bargeX + 13, SEA_LEVEL + 1.8, bargeZ, 5, 3.4, 6, 0x9a968c, { top: 0x4b4c4b });
  add.box(bargeX - 6, SEA_LEVEL + 1.8, bargeZ, 20, 1, 6.4, 0x6a5a48, { topX: 16, topZ: 3 });
  // Deck cargo past the bulk heap; scenery only.
  const deckRng = createRng('barge', pier.x0, bargeZ);
  for (const [dx, dz, high] of [[6, -1.6, 2], [6, 1.6, 1], [-17.5, 0, 1]]) {
    for (let k = 0; k < high; k++) add.box(bargeX + dx, SEA_LEVEL + 1.8 + k * 2.6, bargeZ + dz, 6.1, 2.55, 2.44, deckRng.pick(CONTAINER_COLORS), { solid: false, skin: 'container' });
  }
}
