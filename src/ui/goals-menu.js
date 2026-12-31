import { CAR_NAMES } from '../names.js';
import { formatMoney } from '../owning/earning.js';

/** The page with the small goals, the open ones first. */
export function createGoalsMenu(ctx) {
  const list = document.getElementById('goal-list');
  const note = document.getElementById('goals-note');
  const add = (parent, tag, text, className = '') => {
    const element = document.createElement(tag);
    element.textContent = text;
    element.className = className;
    parent.append(element);
    return element;
  };
  return {
    refresh() {
      ctx.save.look();
      const goals = ctx.goals?.list ?? [];
      note.textContent = `${goals.filter(({ done }) => done).length} of ${goals.length} reached. Each pays once, in whichever city.`;
      list.replaceChildren();
      for (const { title, how, reward, done } of [...goals].sort((a, b) => Number(a.done) - Number(b.done))) {
        const line = add(list, 'div', '', done ? 'goal-line done' : 'goal-line');
        line.dataset.stop = '';
        line.tabIndex = -1;
        add(line, 'span', title);
        add(line, 'b', done ? 'reached' : formatMoney(reward));
        if (!done) add(line, 'small', how);
      }
      add(list, 'h3', 'Rumours');
      for (const { type, rumour, done } of ctx.deeds?.rumours ?? []) {
        const line = add(list, 'div', '', done ? 'goal-line done' : 'goal-line');
        line.dataset.stop = '';
        line.tabIndex = -1;
        add(line, 'span', done ? CAR_NAMES[type] : 'One of a kind');
        add(line, 'b', done ? 'papers on sale' : '');
        if (!done) add(line, 'small', rumour);
      }
    },
  };
}
