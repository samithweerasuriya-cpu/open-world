import * as THREE from 'three';
import { createRng } from '../core/rng.js';
import { planDecks } from './plan-waterfront.js';

/** What the sea mirrors of the city: metres of shore and metres up that the picture holds. */
export const WATER_CITY = { long: 1024, high: 128, width: 512, height: 64, deep: 300, eye: 130 };

/**
 * The waterfront as somebody on the water sees it, as if painted on a wall along the shore: red says where something stands, green how
 * bright it is, blue where a lamp or a window shines at night. Made once from the plan; the sea's shader looks along its mirrored ray
 * at it, so the city is never drawn a second time.
 */
export function createWaterCity(plan) {
  const { long, high, width, height, deep, eye } = WATER_CITY;
  const data = new Uint8Array(width * height * 4);
  const shore = plan.network.cityRect.x0 - 14;
  const rng = createRng(plan.seed, 'water-city');
  const column = (z) => Math.round((z / long + 0.5) * width);
  const row = (y) => Math.round((y / high) * height);
  /** What is further back looks lower, what stands on the docks higher. */
  const shrink = (x) => eye / Math.max(50, eye + x - shore);
  const fill = (z0, z1, y0, y1, tone) => {
    for (let j = Math.max(0, row(y0)); j < Math.min(height, Math.max(row(y1), row(y0) + 1)); j++) {
      for (let i = Math.max(0, column(z0)); i < Math.min(width, Math.max(column(z1), column(z0) + 1)); i++) {
        data.set([255, tone, 0, 255], (j * width + i) * 4);
      }
    }
  };
  const light = (z, y, strength) => {
    const [i, j] = [column(z), row(y)];
    if (i < 0 || j < 0 || i >= width || j >= height) return;
    const at = (j * width + i) * 4 + 2;
    data[at] = Math.max(data[at], strength);
  };

  const houses = [];
  const lamps = [];
  for (const chunk of plan.chunks.values()) {
    for (const b of chunk.buildings) if (b.x < shore + deep) houses.push(b);
    for (const p of chunk.props) if (p.type === 'lamp' && p.x < shore + 60) lamps.push(p);
  }
  houses.sort((a, b) => b.x - a.x);
  for (const b of houses) {
    const s = shrink(b.x);
    for (const t of b.tiers) {
      const [z0, z1] = [b.z + t.oz - t.sz / 2, b.z + t.oz + t.sz / 2];
      const [y0, y1] = [t.y * s, (t.y + t.h + 0.8) * s];
      fill(z0, z1, y0, y1, Math.round(70 + 90 * (1 - s) + rng.range(0, 60)));
      for (let y = y0 + 2; y < y1 - 1; y += 2) for (let z = z0 + 1; z < z1; z += 2) if (rng.chance(0.13)) light(z, y, rng.int(60, 150));
    }
  }
  // The big docks: their sheds and the beams of their cranes.
  for (const dock of planDecks(plan.network.cityRect)) {
    if (!dock.cargo) continue;
    const middle = (dock.z0 + dock.z1) / 2;
    fill(dock.z0 + 3, dock.z1 - 3, 0, 9, 110);
    for (const z of [middle - 9, middle + 9]) fill(z, z + 1.5, 0, 34, 120);
    fill(middle - 16, middle + 30, 30, 34, 120);
  }
  for (const p of lamps) light(p.z, 6.8 * shrink(p.x), 255);

  const texture = new THREE.DataTexture(data, width, height);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
