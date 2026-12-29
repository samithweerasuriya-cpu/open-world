import { showTime } from '../core/clock.js';

/** The time of day beside the minimap, on the city map and in the menu. The text changes only when the shown time does. */
export function createClockFace(ctx) {
  const faces = document.querySelectorAll('[data-game-time]');
  let shown = '';
  return {
    update() {
      const text = showTime(ctx.clock.minutes, ctx.settings.values.hours24);
      if (text === shown) return;
      shown = text;
      for (const face of faces) face.textContent = text;
    },
  };
}
