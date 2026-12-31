import { HANDLING } from './handling.js';

/** The steps of a car whose height can be set, from one press to the next: 0 as it was built, 1 high, -1 low. */
export const nextRide = (ride) => (ride === 0 ? 1 : ride === 1 ? -1 : 0);
const NAMES = { 0: 'Ride height: normal', 1: 'Ride height: high, for kerbs, rubble and shallow water', [-1]: 'Ride height: low, steadier on the road' };

/** What a height does is in car-physics.js, its figures are `ride` in handling.js. */
export function createRideHeight(ctx) {
  const { vehicles, entities, input } = ctx;
  const driven = () => (vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle'));
  return {
    /** Can the car the player drives do it? */
    get offered() {
      return Boolean(HANDLING[driven()?.type]?.ride);
    },
    fixedUpdate() {
      if (!this.offered || !input.wasPressed('car_extra')) return;
      const vehicle = driven();
      vehicle.ride = nextRide(vehicle.ride);
      ctx.hud.help(NAMES[vehicle.ride]);
    },
  };
}
