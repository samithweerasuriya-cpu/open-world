import { RACE_RULES } from '../src/activities/race.js';
import { createAutopilot } from '../src/debug/benchmark.js';
import { createSim } from './drive-check.js';

/**
 * Drives the whole race with simulated keys. Open ./?debug=1, then in the console:
 *   (await import('./tests/race-check.js')).race()
 */
export function race(game = window.openWorld) {
  const s = createSim(game);
  const { race: r, plan, events } = game;
  const ghosts = [...game.save.ghosts.all()];
  const saved = game.save.get('races', null);
  game.save.set('races', {}); // the driver here must not set the player's records
  const seen = [];
  const off = ['race_started', 'race_checkpoint_passed', 'race_finished'].map((name) => events.on(name, () => seen.push(name)));
  const report = { length: Math.round(r.course.length), checkpoints: r.course.checkpoints.length };
  const id = s.ids()[0];
  const lap = (resetAt) => {
    const pilot = createAutopilot(game, id, null, r.course.points.slice(1));
    let used = false;
    s.sim(400, [], () => {
      if (r.phase === 'running') pilot.step();
      if (r.index === resetAt && !used) {
        used = true;
        s.game.input.press('reset');
      }
      return r.active;
    });
    pilot.stop();
    return { phase: r.phase, time: +r.time.toFixed(1), record: r.record, best: r.best, recoveries: pilot.stats.recoveries, usedR: used };
  };

  s.drive(id);
  s.place(id, r.course.start.x, r.course.start.z);
  report.prompt = r.prompt();
  s.press('start_race');
  report.started = r.phase;
  const p = s.transform(id).position;
  const line = p.clone();
  s.sim(2.5, ['forward']);
  report.creptInCountdown = +line.distanceTo(p).toFixed(2);
  report.first = lap(-1);
  report.events = [seen.filter((n) => n === 'race_started').length, seen.filter((n) => n === 'race_checkpoint_passed').length, seen.filter((n) => n === 'race_finished').length];

  s.press('restart_race');
  report.restarted = [r.phase, r.index, r.time];
  report.withReset = lap(2);

  s.press('restart_race');
  s.sim(4, []);
  s.leave();
  s.sim(1);
  report.onFoot = r.phase;
  r.quit();
  report.quit = r.phase;
  report.stored = JSON.stringify(game.save.get('races', null)?.[RACE_RULES]?.[plan.seed]);
  off.forEach((stop) => stop());
  game.save.set('races', saved);
  game.save.ghosts.replace(ghosts);
  return report;
}
