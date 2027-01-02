const element = (id) => document.getElementById(id);

/** Messages, the interaction prompt and the F3 performance overlay. */
export function createHud(ctx) {
  const toastEl = element('toast');
  const messagesEl = element('messages');
  const promptEl = element('prompt');
  const statsEl = element('stats');
  const fadeEl = element('fade');
  let toastTimer = 0;
  let helping = 0; // until when a message that helps must stay, in milliseconds
  let waiting = null; // the last other message that came meanwhile
  let promptText = '';
  let dark = false;
  const window1s = { time: 0, frames: 0, worst: 0 };

  const hud = {
    /** The message on the screen now, or ''. */
    get message() {
      return toastEl.classList.contains('on') ? toastEl.textContent : '';
    },
    /**
     * @param {number} [seconds] how long it stays
     * @param {boolean} [help] about recovery, damage or health: larger, the first goal steps back for it, and only another one replaces it
     */
    toast(text, seconds = 2.6, help = false) {
      const now = performance.now();
      if (!help && now < helping) {
        waiting = [text, seconds];
        return;
      }
      helping = help ? now + seconds * 1000 : 0;
      waiting = null;
      toastEl.textContent = text;
      toastEl.classList.toggle('help', help);
      messagesEl.classList.toggle('alone', help || Boolean(ctx.phone) || ctx.input?.source === 'touch'); // a phone has no room for both
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        helping = 0;
        toastEl.classList.remove('on');
        if (waiting) return hud.toast(...waiting);
        toastTimer = setTimeout(() => messagesEl.classList.remove('alone'), 200); // once it has faded, the goal comes back
        return undefined;
      }, seconds * 1000);
    },
    /** Take a message away that is not true any more, if it is still there. */
    withdraw(text) {
      if (hud.message !== text) return;
      clearTimeout(toastTimer);
      helping = 0;
      toastEl.classList.remove('on');
      if (waiting) hud.toast(...waiting);
      else messagesEl.classList.remove('alone');
    },
    /** A message that has to be seen: what happened to the player or the car, and what to do now. */
    help: (text, seconds = 4) => hud.toast(text, seconds, true),
    /** Brief fade to cover a teleport. */
    flash() {
      fadeEl.style.transition = 'none';
      fadeEl.classList.add('on');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        fadeEl.style.transition = '';
        fadeEl.classList.toggle('on', dark);
      }));
    },
    /** Stay dark until told otherwise. */
    fade(on) {
      dark = on;
      fadeEl.classList.toggle('on', on);
    },
    toggleStats() {
      statsEl.hidden = !statsEl.hidden;
    },
    update(rawDt) {
      const { player, vehicles } = ctx;
      let text = '';
      if (player.state.vehicleId === null && !ctx.garage.inside) {
        const nearby = vehicles.nearest(player.transform.current.position);
        if (nearby !== null) text = ctx.input.source === 'touch' ? vehicles.label(nearby) : `${ctx.input.label('interact')}  ${ctx.entities.get(nearby, 'vehicle').occupied ? 'Take' : ctx.owned.keyOf(nearby) ? 'Drive your' : 'Drive'} ${vehicles.label(nearby)}`;
      }
      text ||= ctx.boats.prompt();
      text ||= ctx.garage.inside ? ctx.garage.prompt() : ctx.respray.prompt() || ctx.garage.prompt() || ctx.race.prompt() || ctx.runs.prompt() || ctx.towing.prompt() || ctx.cargo.prompt();
      if (text !== promptText) {
        promptText = text;
        if (text) promptEl.textContent = text;
        promptEl.classList.toggle('on', text !== '');
      }

      window1s.time += rawDt;
      window1s.frames += 1;
      window1s.worst = Math.max(window1s.worst, rawDt);
      if (window1s.time < 0.5) return;
      if (!statsEl.hidden) statsEl.textContent = describe(ctx, window1s);
      window1s.time = 0;
      window1s.frames = 0;
      window1s.worst = 0;
    },
  };
  return hud;
}

function describe(ctx, { time, frames, worst }) {
  const { renderer, player, vehicles, world, physics, focus, profiler } = ctx;
  const { calls, triangles } = renderer.info.render;
  const canvas = renderer.domElement;
  const lines = [
    `fps        ${(frames / time).toFixed(0)}  (worst ${(worst * 1000).toFixed(1)} ms)`,
    `draw calls ${calls}`,
    `triangles  ${triangles.toLocaleString('en')}`,
    `render     ${canvas.width} x ${canvas.height}  ${ctx.qualityName}${ctx.edgesOff ? ', smooth edges off (address)' : ''}`,
    `cpu        ${profiler.cpuMs.toFixed(1)} ms   gpu ${profiler.gpuMs === null ? 'n/a' : `${profiler.gpuMs.toFixed(1)} ms`}`,
    `physics    ${physics.stepMs.toFixed(2)} ms`,
    `chunks     ${world.visualCount} drawn, ${world.solidCount} solid`,
    `position   ${focus.position.x.toFixed(0)}, ${focus.position.z.toFixed(0)}`,
  ];
  if (player.state.vehicleId !== null) {
    const { speed } = ctx.entities.get(player.state.vehicleId, 'vehicle');
    lines.push(`car        ${vehicles.label(player.state.vehicleId)}  ${Math.abs(speed * 3.6).toFixed(0)} km/h`);
  }
  return lines.join('\n');
}
