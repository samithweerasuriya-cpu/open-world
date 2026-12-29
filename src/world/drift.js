import { DECK_HEIGHT, DRIFT, PAVEMENT_HEIGHT } from '../config.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { groundAt } from './underfoot.js';

const between = ([least, most]) => least + (most - least) * Math.random();

/** Leaves and paper that the wind takes along the street near the player, and patches of mist low over the ground. */
export function createDrift(ctx, particles) {
  const { plan } = ctx;
  let leafIn = 1;
  let mistIn = 1;
  const trees = [...plan.chunks.values()].flatMap((chunk) => chunk.props).filter(({ type }) => type.startsWith('tree'));
  const heightAt = (x, z) => {
    const ground = groundAt(plan, x, z);
    if (ground === 'pavement' || ground === 'grass') return PAVEMENT_HEIGHT;
    if (ground === 'planks') return DECK_HEIGHT;
    return ground === 'asphalt' ? 0 : plan.terrain.height(x, z);
  };

  const litter = () => {
    const { x, z } = ctx.focus.renderPosition;
    const angle = Math.random() * Math.PI * 2;
    const away = between(DRIFT.litter.away);
    const found = nearestRoad(plan.network, x + Math.cos(angle) * away, z + Math.sin(angle) * away);
    if (!found || Math.hypot(found.x - x, found.z - z) > DRIFT.litter.away[1] * 1.5) return;
    const wind = DRIFT.wind * (1 + ctx.weather.now.rain) * between([0.6, 1.4]);
    const way = found.dirX * DRIFT.toward[0] + found.dirZ * DRIFT.toward[1] < 0 ? -1 : 1; // the wind has one direction
    const tree = trees.find((t) => Math.hypot(t.x - found.x, t.z - found.z) < DRIFT.litter.tree);
    const kind = tree ? 'leaf' : 'paper';
    const n = tree ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const across = between([-3, 3]);
      const px = found.x - found.dirZ * across;
      const pz = found.z + found.dirX * across;
      const ground = heightAt(px, pz) + 0.04;
      particles.emit(kind, px, ground + between([0.1, tree ? 3 : 0.8]), pz, found.dirX * way * wind, between([0.3, 1.2]), found.dirZ * way * wind, 1, between([0.7, 1.3]), ground);
    }
  };
  const mist = (thick) => {
    const { x, z } = ctx.camera.position;
    const angle = Math.random() * Math.PI * 2;
    const away = between(DRIFT.mist.away);
    const px = x + Math.cos(angle) * away;
    const pz = z + Math.sin(angle) * away;
    const ground = heightAt(px, pz);
    particles.emit('mist', px, ground + between([0.6, 1.6]), pz, DRIFT.toward[0] * 0.5, 0, DRIFT.toward[1] * 0.5, thick, between([0.8, 1.3]));
  };

  return {
    update(dt) {
      if ((leafIn -= dt) <= 0) {
        leafIn = between(DRIFT.litter.every);
        if (ctx.weather.wet < 0.5) litter(); // wet leaves stay where they are
      }
      if ((mistIn -= dt) > 0) return;
      mistIn = DRIFT.mist.every;
      const { haze, rain } = ctx.weather.now;
      const thick = haze * (1 - rain * 0.7);
      if (thick > 0.25) mist(thick);
    },
  };
}
