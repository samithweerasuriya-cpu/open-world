import { CAR_NAMES } from '../names.js';
import { createBuggyJumps } from './buggy-jumps.js';
import { createFireEngine } from './fire-engine.js';
import { createIceCreamVan } from './ice-cream-van.js';
import { createRideHeight } from './ride-height.js';
import { createStreetSweeper } from './street-sweeper.js';

/** What some vehicles can do besides driving, all with one key: each part says whether it is on offer in the car that is driven. */
export function createExtras(ctx) {
  const { vehicles, entities, input } = ctx;
  const parts = [
    { does: 'Ride height', touch: 'Height', part: createRideHeight(ctx) },
    { does: 'Hold for water', touch: 'Water', part: createFireEngine(ctx) },
    { does: 'Chime', touch: 'Chime', part: createIceCreamVan(ctx) },
    { does: 'Brushes', touch: 'Brushes', part: createStreetSweeper(ctx) },
    { does: 'Jump', touch: 'Jump', part: createBuggyJumps(ctx) },
  ];
  let told = null;
  const extras = {
    get fires() {
      return parts[1].part;
    },
    /** @returns {{ does: string, touch: string } | null} what the key does in this car */
    get offered() {
      return parts.find(({ part }) => part.offered) ?? null;
    },
    fixedUpdate(dt) {
      const type = vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle').type;
      if (type !== told) {
        told = type;
        const now = extras.offered;
        if (now && input.source !== 'touch') ctx.hud.help(`${CAR_NAMES[type]}. ${input.label('car_extra')}  ${now.does}`);
      }
      for (const { part } of parts) part.fixedUpdate(dt);
    },
    dispose() {
      for (const { part } of parts) part.dispose?.();
    },
  };
  return extras;
}
