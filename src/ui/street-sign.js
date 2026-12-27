import { streetName } from '../names.js';

const PAVEMENT = 4.5; // metres beside the road that still count as being on it
const SHOW_FOR = 3.5;

/**
 * The street a point is on. At a junction two match, so the current one is kept.
 * @returns {string | null}
 */
export function streetAt(network, x, z, current = null) {
  const { cityRect, outerRects, roads } = network;
  const inCity = x > cityRect.x0 - PAVEMENT && x < cityRect.x1 + PAVEMENT && z > cityRect.z0 - PAVEMENT && z < cityRect.z1 + PAVEMENT;
  let best = null;
  let nearest = Infinity;
  for (const road of roads) {
    const outer = road.kind === 'outer';
    if (outer) {
      const r = outerRects[outerRects.length - 1];
      if (z < r.z0 || z > r.z1) continue;
    } else if (!inCity && !(road.axis === 'x' && outerRects.some((r) => x > r.x0 && x < r.x1 && road.pos > r.z0 && road.pos < r.z1))) continue;
    const distance = Math.abs((road.axis === 'x' ? z : x) - road.pos);
    if (distance > road.half + PAVEMENT) continue;
    const name = streetName(road);
    if (name === current) return name;
    if (distance < nearest) {
      nearest = distance;
      best = name;
    }
  }
  return best;
}

/** Shows the street name for a moment when it changes. */
export function createStreetSign(ctx) {
  const sign = document.getElementById('street');
  let street = null;
  let wait = 0;
  let left = 0;
  return {
    update(dt) {
      left -= dt;
      if (left <= 0) sign.classList.remove('on');
      if ((wait -= dt) > 0) return;
      wait = 0.2;
      const { x, z } = ctx.focus.position;
      const now = streetAt(ctx.plan.network, x, z, street);
      if (now === null || now === street) return;
      street = now;
      sign.textContent = now;
      sign.classList.add('on');
      left = SHOW_FOR;
    },
  };
}
