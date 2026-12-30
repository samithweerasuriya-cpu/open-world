const CLICKS = 'button, input[type="checkbox"], select';

/**
 * Clicks in the menu and on the map, and the signals of a race.
 * @param {{ race?: object, events: object }} ctx
 * @param {(id: string) => void} signal plays one, also while the game is paused
 */
export function createSignals(ctx, signal) {
  let count = 0; // the number on screen before the start
  const click = ({ target }) => {
    if (target.closest?.(CLICKS)) signal('ui-click');
  };
  const slid = ({ target }) => {
    if (target.type === 'range') signal('ui-click'); // let go of a slider
  };
  document.addEventListener('click', click);
  document.addEventListener('change', slid);
  const stops = [
    ctx.events.on('race_started', () => signal('race-go')),
    ctx.events.on('race_checkpoint_passed', () => signal('race-checkpoint')),
    ctx.events.on('race_finished', () => signal('race-finish')),
    ctx.events.on('run_started', () => signal('race-go')),
    ctx.events.on('run_step', ({ kind }) => kind !== 'smash' && signal('race-checkpoint')), // breaking things is loud enough
    ctx.events.on('run_finished', () => signal('race-finish')),
    ctx.events.on('thing_found', () => signal('race-checkpoint')),
    ctx.events.on('trap_passed', ({ record }) => record && signal('race-checkpoint')),
  ];
  return {
    /** Once per frame of play. The countdown has no event of its own. */
    update() {
      const { race } = ctx;
      const now = race?.phase === 'countdown' ? Math.max(1, Math.ceil(race.countdown)) : 0; // as race-hud.js writes it
      if (now !== count && now > 0) signal('race-count');
      count = now;
    },
    dispose() {
      document.removeEventListener('click', click);
      document.removeEventListener('change', slid);
      for (const stop of stops) stop();
    },
  };
}
