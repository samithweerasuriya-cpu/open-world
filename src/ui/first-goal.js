import { GOAL } from '../config.js';

/**
 * One thing to do for somebody who has never played: take the car and drive to the race. It goes away for good when
 * the start is reached, when another activity begins, or when the player chooses a way of their own.
 */
export function createFirstGoal(ctx, wanted) {
  const panel = document.getElementById('goal');
  const { navigation, race, runs, player, input, events } = ctx;
  const { start } = race.courses.loop;
  let step = wanted ? 'car' : null;
  let written = '';
  let target = null;
  if (wanted) {
    navigation.set(start.x, start.z);
    target = navigation.waypoint;
  }
  const end = () => {
    step = null;
    panel.hidden = true;
  };
  events.on('race_started', () => step && end());
  events.on('run_started', () => step && end());
  return {
    get step() {
      return step;
    },
    update() {
      if (!step) return;
      const { x, z } = ctx.focus.position;
      const reached = navigation.waypoint === null ? GOAL.near * 3 : GOAL.near; // the waypoint goes away on the road beside it
      if (Math.hypot(x - start.x, z - start.z) < reached && player.state.vehicleId !== null) {
        end();
        ctx.hud.toast('This is the start of the race. You can also drive on and look around.', GOAL.shown);
        return;
      }
      if (navigation.waypoint !== target || race.active || runs.active) return end();
      step = player.state.vehicleId === null ? 'car' : 'drive';
      const text = step === 'car' ? `First: take a car. Walk up to one${input.source === 'touch' ? '' : ` and press ${input.label('interact')}`}` : 'Now follow the blue line to the race';
      if (panel.hidden) panel.hidden = false;
      if (text !== written) panel.textContent = written = text;
    },
  };
}
