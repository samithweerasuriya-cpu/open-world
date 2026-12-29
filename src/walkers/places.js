import * as exact from '../core/exact-math.js';
import { OPEN_SHOPS, shopSigns } from '../world/shop-fronts.js';

/** What there is to do in the city: real benches, tables, shop windows, stalls and bus stops, each beside a pavement. */
export function createPlaces(plan, pavements) {
  const places = [];
  const add = (type, x, z, faceX, faceZ, more = {}) => {
    const near = pavements.nearest(x, z, more.reach ?? 5);
    if (!near) return;
    const size = exact.hypot(faceX, faceZ) || 1;
    places.push({ id: places.length, type, x, z, y: more.y ?? 0.15, dirX: faceX / size, dirZ: faceZ / size, walk: near.walk, s: near.s, across: near.across, taken: null, partner: null, prop: more.prop ?? null });
    return places[places.length - 1];
  };
  for (const chunk of plan.chunks.values()) {
    for (const building of chunk.buildings) {
      for (const sign of shopSigns(building)) {
        if (!OPEN_SHOPS.has(sign.unit)) continue;
        // One in front of the window, a little to the side of the door.
        add('window', sign.x - sign.outX * 0.35, sign.z - sign.outZ * 0.35, -sign.outX, -sign.outZ);
      }
    }
    for (const prop of chunk.props) {
      const { type, x, y, z, yaw = 0, scale = 1 } = prop;
      const [cos, sin] = [exact.cos(yaw), exact.sin(yaw)];
      const at = (lx, lz) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
      const front = [-sin, -cos];
      if (type === 'bench') {
        const seats = [-0.45, 0.45].map((side) => add('bench', ...at(side, -0.02), ...front, { reach: 14, y, prop }));
        if (seats[0] && seats[1]) [seats[0].partner, seats[1].partner] = [seats[1], seats[0]];
      } else if (type === 'cafeTable') {
        const seats = [-1, 1].map((side) => add('table', ...at(side * 0.6 * scale, 0), ...[-side * cos, side * sin], { reach: 6, y, prop }));
        if (seats[0] && seats[1]) [seats[0].partner, seats[1].partner] = [seats[1], seats[0]];
      } else if (type === 'stall') add('stall', ...at(0, -1.05), -front[0], -front[1], { reach: 14, y });
      else if (type === 'busStop') for (const side of [-0.9, 0.2, 1.2]) add('stop', ...at(side, -0.35), ...front, { reach: 5, y });
    }
  }
  return places;
}
