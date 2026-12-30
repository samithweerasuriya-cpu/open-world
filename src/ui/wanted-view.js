const LEVELS = 5;
const NAMES = { report: 'Somebody is calling the police', chase: 'Police chase', search: 'Police are looking for you', cooling: 'Police give up slowly' };

/** How badly the police want the player: five bars like the rungs of a ladder beside the small map, shown only when there is something to show. */
export function createWantedView(ctx) {
  const box = document.getElementById('wanted');
  const rungs = Array.from({ length: LEVELS }, () => box.appendChild(document.createElement('i')));
  let [level, phase] = [0, 'clear'];
  return {
    update() {
      const { police } = ctx;
      if (police.level === level && police.phase === phase) return;
      [level, phase] = [police.level, police.phase];
      box.classList.toggle('on', phase !== 'clear');
      box.dataset.phase = phase;
      box.setAttribute('aria-label', NAMES[phase] ? `${NAMES[phase]}, level ${level} of ${LEVELS}` : '');
      rungs.forEach((rung, i) => rung.classList.toggle('full', i < level));
    },
  };
}
