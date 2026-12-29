const element = (id) => document.getElementById(id);

/** Messages, the interaction prompt and the F3 performance overlay. */
export function createHud(ctx) {
  const toastEl = element('toast');
  const promptEl = element('prompt');
  const statsEl = element('stats');
  const fadeEl = element('fade');
  let toastTimer = 0;
  let promptText = '';
  let dark = false;
  const window1s = { time: 0, frames: 0, worst: 0 };

  const hud = {
    /** @param {number} [seconds] how long it stays */
    toast(text, seconds = 2.6) {
      toastEl.textContent = text;
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('on'), seconds * 1000);
    },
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
      if (player.state.vehicleId === null) {
        const nearby = vehicles.nearest(player.transform.current.position);
        if (nearby !== null) text = ctx.input.source === 'touch' ? vehicles.label(nearby) : `${ctx.input.label('interact')}  ${ctx.entities.get(nearby, 'vehicle').occupied ? 'Take' : 'Drive'} ${vehicles.label(nearby)}`;
      }
      text ||= ctx.race.prompt() || ctx.runs.prompt() || ctx.towing.prompt();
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
