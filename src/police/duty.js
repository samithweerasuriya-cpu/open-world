/** What the prompts and messages say while an activity cannot start. */
export const HUNTED = 'Not while the police are after you';

/**
 * Whether there are police at all: not with the setting off, and not while a race or a small activity runs. What is still open then ends at once,
 * and nothing from before comes back afterwards. A chase never gets there by an activity: none can start while it lasts.
 */
export function createDuty(ctx, { police }) {
  return {
    /** Before the other parts of the police in each step. */
    fixedUpdate() {
      const contest = ctx.race.active || Boolean(ctx.runs?.active);
      const on = ctx.settings.values.police && !contest;
      if (police.enabled && !on) police.end(contest ? 'activity' : 'off');
      police.enabled = on;
    },
  };
}
