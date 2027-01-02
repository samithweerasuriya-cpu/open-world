import { REGION_NAMES, streetName } from '../names.js';
import { offIsland } from '../world/island.js';
import { nearestRoad } from '../roads/nearest-road.js';

const PAVEMENT = 4.5; // metres beside the road that still count as being on it
const SHOW_FOR = 3.5;
const found = {};

/**
 * The street a point is on. At a junction two match, so the current one is kept.
 * @returns {string | null}
 */
export function streetAt(network, x, z, current = null) {
  const { roads, segments, junctions } = network;
  const near = nearestRoad(network, x, z, found);
  if (near.beyond > PAVEMENT) return null;
  const name = streetName(roads[near.segment.roadId]);
  if (current === null || name === current) return name;
  // In a junction every street that meets there counts.
  const { segment, along } = near;
  const atStart = along < segment.length / 2;
  const arm = atStart ? segment.startClear : segment.endClear;
  if ((atStart ? along : segment.length - along) > arm) return name;
  const { arms } = junctions[atStart ? segment.a : segment.b];
  return arms.some((other) => streetName(roads[segments[other.segment].roadId]) === current) ? current : name;
}

/** Shows the street name for a moment when it changes. */
export function createStreetSign(ctx) {
  const sign = document.getElementById('street');
  let region = 0;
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
      const next = x < (region === 2 ? -560 : -606) && offIsland(x, z) < 0 ? 2 : Number(x > (region === 1 ? 418 : 430));
      if (next !== region) {
        region = next;
        ctx.hud.toast(REGION_NAMES[next], SHOW_FOR);
      }
      const now = streetAt(ctx.plan.network, x, z, street);
      if (now === null || now === street) return;
      street = now;
      sign.textContent = now;
      sign.classList.add('on');
      left = SHOW_FOR;
    },
  };
}
