const LEVELS = 5;
const NAMES = { report: 'Somebody is calling the police', chase: 'Police chase', search: 'Police are looking for you', cooling: 'Police give up slowly', arrest: 'Arrested' };
/** What is going on, in one short word under the badges. */
export const WORDS = { report: 'Call', chase: 'Seen', search: 'Searching', cooling: 'Giving up', arrest: 'Seen' };

/** One badge of the harbour police: a shield with a crest between two flat shoulders, and two waves on it. */
const BADGE = '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M12 1.5 15.6 4.4H22V14c0 6-4 10.4-10 12.7C6 24.4 2 20 2 14V4.4h6.4z"/><path d="M6.5 12.5q2.75-3 5.5 0t5.5 0M6.5 17.5q2.75-3 5.5 0t5.5 0"/></svg>';

/** Five badges in a row. @param {HTMLElement} box @param {number} [full] how many are filled @returns {(full: number) => void} fills another number */
export function addBadges(box, full = 0) {
  const row = box.appendChild(document.createElement('span'));
  row.className = 'badges';
  row.innerHTML = BADGE.repeat(LEVELS);
  const badges = [...row.children];
  const fill = (n) => badges.forEach((badge, i) => badge.classList.toggle('full', i < n));
  fill(full);
  return fill;
}

/** How badly the police want the player, and what they do about it: badges beside the small map, shown only when there is something to show. */
export function createWantedView(ctx, box = document.getElementById('wanted')) {
  const fill = addBadges(box);
  const word = box.appendChild(document.createElement('b'));
  let [level, phase] = [0, 'clear'];
  return {
    update() {
      const { police } = ctx;
      if (police.level === level && police.phase === phase) return;
      [level, phase] = [police.level, police.phase];
      box.classList.toggle('on', phase !== 'clear');
      box.setAttribute('aria-label', NAMES[phase] ? `${NAMES[phase]}, level ${level} of ${LEVELS}` : '');
      if (phase === 'clear') return; // it fades out as it was
      box.dataset.phase = phase;
      word.textContent = WORDS[phase];
      fill(level);
    },
  };
}
