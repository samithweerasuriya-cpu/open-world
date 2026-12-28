import { createRng } from '../core/rng.js';
import { shopSigns } from '../world/shop-fronts.js';
import { SOUNDS } from './sounds.js';
import { AROUND } from './spec.js';

const LIT = new Set(['bar', 'diner', 'electronics']); // shops whose sign has a light in it
const GULLS = ['gull-0', 'gull-1', 'gull-2'];

/** Signs that buzz: always the same ones in the same city. */
export function buzzingSigns(plan) {
  const signs = [];
  for (const { buildings } of plan.chunks.values()) {
    for (const b of buildings) {
      const rng = createRng(plan.seed, 'buzz', b.x.toFixed(2), b.z.toFixed(2));
      if (!rng.chance(1 / AROUND.sign.one)) continue;
      const lit = shopSigns(b).filter(({ unit }) => LIT.has(unit));
      if (lit.length) signs.push(rng.pick(lit));
    }
  }
  return signs;
}

/**
 * Sounds that come now and then from somewhere: gulls, a ship, a siren, a yard, signs and street vents.
 * Each kind has its own clock, and a sound is only started where it could come from.
 * @param {ReturnType<typeof import('../world/city-plan.js').createCityPlan>} plan
 * @param {ReturnType<typeof import('./places.js').createPlaces>} places
 * @param {(id: string, strength: number, at: object) => boolean} play
 * @param {() => number} [random] 0 to 1
 */
export function createAround(plan, { water, strip }, play, random = Math.random) {
  const { cityRect } = plan.network;
  const signs = buzzingSigns(plan);
  const between = ([least, most]) => least + (most - least) * random();
  const either = (reach) => between([-reach, reach]);
  const spot = { x: 0, y: 0, z: 0 };
  const put = (x, y, z) => {
    spot.x = x;
    spot.y = y;
    spot.z = z;
  };
  /** Whether anyone hears it or not, it has sounded. */
  const sound = (id) => {
    play(id, between(AROUND.strength), spot);
    return true;
  };
  /** One of the things that can be heard from here, each as likely as the other, or null. */
  const oneOf = (list, id, x, z) => {
    const { far } = SOUNDS[id];
    let found = null;
    let n = 0;
    for (const thing of list) {
      if (Math.hypot(thing.x - x, thing.z - z) < far * 0.8 && random() < 1 / ++n) found = thing;
    }
    return found;
  };

  /** Each starts its sound, or says that there is none here. */
  const gull = { left: 0, x: 0, y: 0, z: 0 };
  const kinds = {
    gull(x, y, z, shares) {
      const { least, calls, ahead, along, height } = AROUND.gull;
      if (gull.left === 0) {
        if (shares.waves < least) return false;
        gull.left = Math.round(between(calls));
        gull.x = Math.min(cityRect.x0, x + between([-ahead, ahead / 3]));
        gull.y = between(height);
        gull.z = z + either(along);
      }
      gull.left -= 1;
      put(gull.x, gull.y, gull.z);
      return sound(GULLS[Math.floor(random() * GULLS.length)]);
    },
    horn(x, y, z) {
      put(water - AROUND.horn.out, 5, z * 0.5 + either(AROUND.horn.along));
      return sound('ship-horn');
    },
    siren(x, y, z) {
      const angle = random() * 2 * Math.PI;
      const away = between(AROUND.siren.away);
      const across = Math.cos(angle) * away;
      put(x + across < cityRect.x0 ? x - across : x + across, 2, z + Math.sin(angle) * away); // never out at sea
      return sound('far-siren');
    },
    clank(x, y, z, shares) {
      if (shares.industry < AROUND.clank.least) return false;
      const away = between(AROUND.clank.away) * (random() < 0.5 ? -1 : 1);
      const along = z + away > strip.z1 || z + away < strip.z0 ? z - away : z + away;
      put(between([strip.x0, strip.x1]), 2, along);
      return sound('far-clank');
    },
    sign(x, y, z) {
      const near = oneOf(signs, 'sign-buzz', x, z);
      if (!near) return false;
      put(near.x, AROUND.sign.height, near.z);
      return sound('sign-buzz');
    },
    steam(x, y, z) {
      const near = oneOf(plan.vents, 'steam', x, z);
      if (!near) return false;
      put(near.x, AROUND.steam.height, near.z);
      return sound('steam');
    },
  };
  const clocks = Object.entries(kinds).map(([kind, start]) => {
    const { every } = AROUND[kind];
    return { kind, start, every, wait: between([every[0] * AROUND.first, every[1]]) };
  });

  return {
    signs,
    /** Some times a second, with the seconds since the last time and where the listener is. */
    update(dt, x, y, z, shares) {
      for (const clock of clocks) {
        clock.wait -= dt;
        if (clock.wait > 0) continue;
        const played = clock.start(x, y, z, shares);
        if (!played) clock.wait = AROUND.look * (0.5 + random());
        else if (clock.kind === 'gull' && gull.left > 0) clock.wait = between(AROUND.gull.pause);
        else clock.wait = between(clock.every);
      }
    },
  };
}
