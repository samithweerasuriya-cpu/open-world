const HINTS = { pad: 'A  choose     B  back     D-pad  move     Menu  play', keys: 'Enter  choose     Esc  back     Arrows  move', touch: '' };

/** One line under the menu that says which buttons work there, for whatever the player uses now. */
export function createButtonHints(ctx) {
  const line = document.getElementById('button-hints');
  const show = () => {
    line.textContent = HINTS[ctx.input.source] ?? '';
    line.hidden = !line.textContent;
  };
  ctx.input.onSource(show);
  show();
  return { show };
}
