const SWING = 1.62; // radians
const LEAST = 0.05; // rain below which they rest

/** The wipers of the car being driven: they start with the rain, faster in a storm, and always finish their swing. */
export function createWipers(ctx) {
  const { vehicles, weather, entities } = ctx;
  let phase = 0; // 0 to 1: up and down again
  let slot = null;
  return {
    update(dt) {
      const { vehicleId } = ctx.player.state;
      const now = vehicleId === null ? null : entities.get(vehicleId, 'vehicle').slot;
      if (slot && slot !== now) {
        vehicles.visuals.setWipers(slot, 0);
        phase = 0;
      }
      slot = now;
      const { rain } = weather.now;
      if (!slot || (rain < LEAST && phase === 0)) return;
      const before = phase;
      phase = (phase + dt * (0.45 + 0.65 * rain)) % 1;
      if (phase < before && rain < LEAST) phase = 0;
      vehicles.visuals.setWipers(slot, SWING * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2)));
    },
  };
}
