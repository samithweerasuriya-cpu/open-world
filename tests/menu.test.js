import { moveFocus } from '../src/ui/menu.js';
import { GAME_VERSION } from '../src/config.js';
import { fillNews, NEWS, NEXT } from '../src/ui/news.js';
import { assert } from './run.js';

export default async function (test) {
  await test('the news: this version or the one in the making comes first, and all of it can be reached with the arrows', () => {
    const number = (version) => version.split('.').reduce((sum, part) => sum * 100 + Number(part), 0);
    assert(number(NEWS[0].version) >= number(GAME_VERSION), `${GAME_VERSION} says nothing about itself`);
    assert(NEWS.every(({ version }, i) => i === 0 || number(version) < number(NEWS[i - 1].version)), 'the newest first');
    const [news, next] = [document.createElement('div'), document.createElement('div')];
    fillNews(news, next);
    assert(news.querySelectorAll('[data-stop][tabindex="0"]').length === NEWS.length && next.querySelectorAll('li').length === NEXT.length, 'parts');
  });

  await test('the arrows move through a menu page, rows count as one step', () => {
    const page = document.createElement('div');
    page.style.cssText = 'position: fixed; left: 0; top: 0';
    page.innerHTML = `<button id="t1">1</button><div data-row><button id="t2">2</button><button id="t3" aria-pressed="true">3</button><button id="t4">4</button></div>
      <button id="t5" hidden>5</button><button id="t6" disabled>6</button><input type="range" id="t7"><a href="#" id="t8">8</a>`;
    document.body.append(page);
    const at = () => document.activeElement.id;
    const go = (x, y, expected) => {
      moveFocus(page, x, y);
      assert(at() === expected, `${x},${y}: ${at()}, not ${expected}`);
    };
    try {
      go(0, 1, 't1'); // nothing had the focus
      go(0, 1, 't3'); // the chosen one of a row
      go(1, 0, 't4');
      go(1, 0, 't2'); // around the end
      go(0, 1, 't7'); // hidden and disabled ones are left out
      go(0, 1, 't8');
      go(0, 1, 't1');
      go(0, -1, 't8');
    } finally {
      page.remove();
    }
  });
}
