import { RUMBLE } from '../config.js';

/** How a hit is felt. @returns {{ strong: number, weak: number, ms: number } | null} */
export function rumbleFor(size, { from, to, ms }) {
  if (!(size >= from)) return null;
  const share = Math.min(1, (size - from) / (to - from));
  return { strong: 0.2 + 0.8 * share, weak: 0.3 + 0.5 * share, ms: ms * (0.5 + 0.5 * share) };
}

/**
 * Vibration of the gamepad: crashes, things that are run over, and landings. Only while the pad is what the player uses.
 * @param {() => Gamepad | null} pad the one in use
 */
export function createRumble(ctx, pad) {
  let last = -Infinity;
  let was = 0;
  const feel = (how) => {
    if (!how || ctx.input.source !== 'pad' || !ctx.settings.values.padVibrate) return;
    const now = performance.now();
    if (now - last < was * 0.6 && how.strong < 0.9) return; // one at a time
    last = now;
    was = how.ms;
    // Not every browser and pad can; those that cannot say so by a promise that fails.
    pad()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: how.ms, strongMagnitude: how.strong, weakMagnitude: how.weak })?.catch?.(() => {});
  };
  const mine = (id) => id !== null && id === ctx.player.state.vehicleId;
  ctx.events.on('vehicle_collided', ({ vehicleId, impulse }) => mine(vehicleId) && feel(rumbleFor(impulse, RUMBLE.crash)));
  ctx.events.on('prop_hit', ({ vehicleId, strength }) => mine(vehicleId) && feel(rumbleFor(strength, RUMBLE.prop)));
  ctx.events.on('player_damaged', ({ amount, cause }) => cause === 'fall' && feel(rumbleFor(amount, RUMBLE.fall)));
  return { feel };
}
