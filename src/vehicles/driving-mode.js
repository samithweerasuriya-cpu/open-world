/**
 * Which driving counts for a car now: the classic one, or the new one that is still being tried out (gears and revs, weight that moves,
 * damage that can be felt). The only place that decides it: physics, engine, damage, sound, speedometer and controls all ask here.
 * Only the car the player drives can have the new one. Races and small activities are always classic, so that results compare.
 */
export function createDrivingMode(ctx) {
  let since = Infinity; // seconds without the new driving, Infinity when it has not been on yet
  const chosen = () => ctx.settings?.values.driving === 'new';
  const contest = () => Boolean(ctx.race?.active || ctx.runs?.active);
  const mode = {
    /** @param {number | null} id of a car */
    isNew: (id) => id !== null && id === ctx.vehicles.drivenId && chosen() && !contest(),
    /** Gears are changed by hand. */
    get byHand() {
      return mode.isNew(ctx.vehicles.drivenId) && ctx.settings.values.gears === 'manual';
    },
    /** Hard hits change how this car drives. */
    canHarm: (id) => mode.isNew(id) && ctx.settings.values.damageDrives,
    /** Seconds that classic driving has been on without a break. */
    get classicFor() {
      return since;
    },
    fixedUpdate(dt) {
      since = chosen() && !contest() ? 0 : since + dt;
    },
    dispose: () => stops.forEach((stop) => stop?.()),
  };
  const tell = () => chosen() && ctx.hud?.toast('Classic driving counts here. Yours is back afterwards');
  const stops = ['race_started', 'run_started'].map((name) => ctx.events.on(name, tell));
  return mode;
}
