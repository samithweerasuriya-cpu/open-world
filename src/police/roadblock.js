import { POLICE } from '../config.js';
import { pointAlong } from '../roads/polyline.js';

const { block: B } = POLICE;

/**
 * Two police cars across a street that the player seems to be driving to, from level 4. `take` is told which cars it uses, `release` when it
 * lets one go. They come only where nobody can see them appear, and leave the
 * kerbs free: whoever is careful gets past. The place is chosen from what the police know, never from where the player is.
 */
export function createRoadblock(ctx, { traffic, police, rng, release, take }) {
  const { segments } = ctx.plan.network;
  const at = {};
  let next = 0; // seconds until another one
  let now = null; // { cars, x, z, seconds, came }

  /** A straight piece of street ahead, away from the junctions. */
  const find = ({ x, z, dirX, dirZ }) => {
    let best = null;
    for (let i = 0; i < B.tries; i++) {
      const segment = rng.pick(segments);
      if (segment.length < 50) continue;
      pointAlong(segment, segment.length * rng.range(0.3, 0.7), 0, at);
      const [dx, dz] = [at.x - x, at.z - z];
      const far = Math.hypot(dx, dz);
      const straight = (dx * dirX + dz * dirZ) / (far || 1);
      if (far < B.ahead[0] || far > B.ahead[1] || straight < B.cone || (best && best.straight > straight)) continue;
      best = { x: at.x, z: at.z, dirX: at.dirX, dirZ: at.dirZ, straight };
    }
    return best;
  };
  const block = {
    get now() {
      return now;
    },
    /** Let them go: they join the chase, or drive off once nobody looks. */
    end() {
      if (!now) return;
      const { cars, x, z } = now;
      now = null;
      ctx.events?.emit('roadblock_ended', { position: { x, y: 0, z } });
      for (const car of cars) if (car.state === 'block') release(car);
      next = B.every;
    },
    /** @param {object[]} free police cars that may be used @param {number} dt */
    fixedUpdate(dt, free) {
      const { lastSeen, level, phase } = police;
      if (now) {
        now.seconds += dt;
        const [dx, dz] = lastSeen ? [now.x - lastSeen.x, now.z - lastSeen.z] : [0, 0];
        const far = Math.hypot(dx, dz);
        if (far < 30) now.came = true;
        const past = lastSeen && dx * lastSeen.dirX + dz * lastSeen.dirZ < 0 && far > B.past;
        if (now.seconds > B.stays || !lastSeen || level < B.level || past || (now.came && far > B.past) || now.cars.some((car) => car.state !== 'block')) block.end();
        return;
      }
      next -= dt;
      if (next > 0 || level < B.level || phase !== 'chase' || !lastSeen.car || lastSeen.speed < 5 || free.length < 2) return;
      next = 0.5; // look again soon when there is no place now
      const place = find(lastSeen);
      if (!place) return;
      const cars = free.slice(0, 2);
      const yaw = Math.atan2(-place.dirX, -place.dirZ) + Math.PI / 2;
      const sides = [-1, 1].map((side) => ({ x: place.x - place.dirZ * side * (B.apart / 2), z: place.z + place.dirX * side * (B.apart / 2), yaw: yaw + side * 0.25 }));
      if (!traffic.block(cars, sides)) return;
      for (const car of cars) {
        take(car);
        car.vehicle.siren = true;
      }
      now = { cars, x: place.x, z: place.z, seconds: 0, came: false };
      ctx.events?.emit('roadblock_set', { vehicleIds: cars.map((car) => car.id), position: { x: place.x, y: 0, z: place.z } });
    },
  };
  return block;
}
