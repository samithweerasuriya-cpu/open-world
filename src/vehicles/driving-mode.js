/**
 * Which driving counts for a car now: the standard one (gears and revs, weight that moves, damage that can be felt), or classic, the one
 * until v0.3.6. The only place that decides it: physics, engine, damage, sound, speedometer and controls all ask here.
 * Only the car the player drives has the standard one, and police cars that follow somebody by eye (police/chase.js says so itself); the rest of the traffic never. Races and small activities are always standard, whatever is chosen,
 * and without damage that is felt, so that results compare.
 */
export function createDrivingMode(ctx) {
  let since = Infinity; // seconds of standard driving, Infinity when classic has not been on yet
  const classic = () => ctx.settings?.values.drivingStyle === 'classic';
  const contest = () => Boolean(ctx.race?.active || ctx.runs?.active);
  const mode = {
    /** @param {number | null} id of a car */
    isStandard: (id) => id !== null && id === ctx.vehicles.drivenId && (!classic() || contest()),
    /** Gears are changed by hand, in races too. Whoever has chosen classic does not see that setting, so it counts for nothing then. */
    get byHand() {
      return !classic() && mode.isStandard(ctx.vehicles.drivenId) && ctx.settings?.values.gears === 'manual';
    },
    /** Hard hits change how this car drives. */
    canHarm: (id) => mode.isStandard(id) && !contest() && ctx.settings.values.damageDrives,
    /** Seconds that standard driving has been on without a break. */
    get standardFor() {
      return since;
    },
    fixedUpdate(dt) {
      since = classic() && !contest() ? 0 : since + dt;
    },
    dispose: () => stops.forEach((stop) => stop?.()),
  };
  const tell = () => classic() && ctx.hud?.toast('Standard driving counts here. Yours is back afterwards');
  const stops = ['race_started', 'run_started'].map((name) => ctx.events.on(name, tell));
  return mode;
}
