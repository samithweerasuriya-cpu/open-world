import { formatTime } from '../activities/race.js';
import { CAR_NAMES, PLACE_NAMES } from '../names.js';

const element = (id) => document.getElementById(id);

/** Countdown, clock, checkpoint count and result. The page is touched only when a value changes. */
export function createRaceHud(ctx) {
  const { race } = ctx;
  const panel = element('race');
  const parts = { clock: element('race-clock'), detail: element('race-detail'), count: element('race-count') };
  const written = {};
  const write = (name, text) => {
    if (written[name] === text) return;
    written[name] = text;
    parts[name].textContent = text;
  };
  return {
    update() {
      const { phase, time, index, best, record, course } = race;
      const visible = phase !== 'idle';
      if (panel.hidden === visible) panel.hidden = !visible;
      const counting = phase === 'countdown';
      if (parts.count.hidden === counting) parts.count.hidden = !counting;
      if (!visible) return;
      write('count', counting ? String(Math.max(1, Math.ceil(race.countdown))) : '');
      write('clock', formatTime(time));
      const rival = race.challenge?.car === race.car ? race.challenge : null;
      const bestText = rival && phase !== 'finished' ? `${formatTime(rival.time)} to beat` : best === null ? 'no best time yet' : `best ${formatTime(best)}`;
      if (phase === 'finished' && rival) {
        const gap = Math.abs(rival.time - time).toFixed(1);
        write('detail', `${time < rival.time ? `Challenge won by ${gap} s` : `${gap} s short of the challenge`}, ${bestText}. ${ctx.input.label('restart_race')} to race again`);
      } else if (phase === 'finished') write('detail', `${record ? 'New best' : 'Finished'} in the ${CAR_NAMES[race.car]}, ${bestText}. ${ctx.input.label('restart_race')} to race again, ${ctx.input.label('pause')} for a challenge link`);
      else write('detail', `${counting ? PLACE_NAMES.race : `Checkpoint ${index + 1} of ${course.checkpoints.length}`}, ${bestText}`);
    },
  };
}
