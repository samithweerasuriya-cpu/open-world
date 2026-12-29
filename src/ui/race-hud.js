import { formatPair, formatTime, roundTime } from '../activities/race.js';
import { resultPair, resultText, RUN_KINDS } from '../activities/side-runs.js';
import { CAR_NAMES, PLACE_NAMES } from '../names.js';

const element = (id) => document.getElementById(id);

/** Countdown, clock, checkpoint count and result. The page is touched only when a value changes. */
export function createRaceHud(ctx) {
  const { race, runs } = ctx;
  const panel = element('race');
  const parts = { clock: element('race-clock'), detail: element('race-detail'), count: element('race-count') };
  const written = {};
  const write = (name, text) => {
    if (written[name] === text) return;
    written[name] = text;
    parts[name].textContent = text;
  };
  const showRun = () => {
    const { kind, phase, best, before, result, record, challenge } = runs;
    const smash = kind === 'smash';
    const rival = challenge?.kind === kind ? challenge.value : null;
    const again = `${ctx.input.label('start_race')} at the start to try again`;
    if (phase === 'finished') {
      const value = smash ? runs.count : result.value;
      const aim = rival ?? before;
      const [mine, other] = aim === null || value === 0 ? [resultText(kind, value)] : resultPair(kind, value, aim);
      write('clock', mine);
      const won = rival !== null && value > 0 && RUN_KINDS[kind].better(value, rival);
      const bestText = best === null ? 'nothing broken' : record && before !== null ? `the best was ${resultText(kind, before)}` : `best ${resultText(kind, best)}`;
      const said = other === undefined ? bestText : rival !== null ? `${other} to beat, best ${value === best ? mine : resultText(kind, best)}` : record ? `the best was ${other}` : `best ${other}`;
      write('detail', `${rival !== null ? `Challenge ${won ? 'won' : 'not beaten'}` : record ? 'New best' : 'Finished'}, ${said}. ${again}, ${ctx.input.label('pause')} for a challenge link`);
      return;
    }
    write('clock', formatTime(smash ? runs.left : runs.time));
    const aim = rival !== null ? `${resultText(kind, rival)} to beat` : best === null ? 'no best yet' : `best ${resultText(kind, best)}`;
    write('detail', runs.wrongCar ? `Your parcels are in the ${CAR_NAMES[ctx.entities.get(runs.vehicleId, 'vehicle').type]}: go back to it` : smash ? `${resultText(kind, runs.count)} broken, ${aim}` : `Parcel ${runs.index + 1} of ${runs.plans.delivery.stops.length} to ${runs.target.name}: stop there, ${aim}`);
  };
  return {
    update() {
      const { phase, time, index, best, before, record, course } = race;
      const side = phase === 'idle' && runs.phase !== 'idle';
      const visible = phase !== 'idle' || side;
      if (panel.hidden === visible) panel.hidden = !visible;
      const counting = phase === 'countdown';
      if (parts.count.hidden === counting) parts.count.hidden = !counting;
      if (!visible) return;
      if (side) return showRun();
      write('count', counting ? String(Math.max(1, Math.ceil(race.countdown))) : '');
      const rival = race.challenge?.car === race.car ? race.challenge : null;
      const aim = phase === 'finished' ? rival?.time ?? before : null;
      const [mine, other] = aim === null ? [formatTime(time)] : formatPair(time, aim);
      write('clock', mine);
      const bestText = rival && phase !== 'finished' ? `${formatTime(rival.time)} to beat` : best === null ? 'no best time yet' : `best ${formatTime(best)}`;
      if (phase === 'finished' && rival) {
        const apart = roundTime(Math.abs(rival.time - time));
        const gap = apart.toFixed(apart < 0.1 ? 3 : 1);
        const own = best === null ? '' : `, best ${best === time ? mine : formatTime(best)}`;
        write('detail', `${apart === 0 ? 'Level with the challenge' : time < rival.time ? `Challenge won by ${gap} s` : `${gap} s short of the challenge`}, ${other} to beat${own}. ${ctx.input.label('restart_race')} to race again`);
      } else if (phase === 'finished') write('detail', `${record ? 'New best' : 'Finished'} in the ${CAR_NAMES[race.car]}, ${other === undefined ? bestText : record ? `the best was ${other}` : `best ${other}`}. ${ctx.input.label('restart_race')} to race again, ${ctx.input.label('pause')} for a challenge link`);
      else write('detail', `${counting ? PLACE_NAMES.race : `Checkpoint ${index + 1} of ${course.checkpoints.length}`}, ${bestText}`);
    },
  };
}
