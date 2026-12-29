/**
 * Esc: one step back from whatever is open, else pause. The browser takes the first Esc itself while it holds the mouse,
 * and the end of that pauses the game; without a held mouse (gamepad, touch, a refused lock) this does.
 * @param {object} ctx
 * @param {{ menuOpen: boolean, mouseHeld: boolean }} now
 */
export function pressEscape(ctx, { menuOpen, mouseHeld }) {
  if (ctx.cityMap.open) ctx.closeMap();
  else if (ctx.photo.open) ctx.closePhoto();
  else if (menuOpen) ctx.menu.back();
  else if (!mouseHeld && !ctx.loop.paused) ctx.pause();
}
