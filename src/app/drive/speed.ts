/** The one number on screen: how fast you're going, on a plate like the ones that flash at you at the roadside. */
import { el } from '../ui/dom';
import { speedNumber, speedUnit } from '../units';

export interface Speed {
  readonly element: HTMLElement;
  /** `most` is what someone should be doing here at the most, m/s. */
  read(speed: number, most: number): void;
}

export function createSpeed(): Speed {
  const number = el('b'), unit = el('span');
  const down = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  down.setAttribute('viewBox', '0 0 40 44');
  down.setAttribute('aria-hidden', 'true');
  down.innerHTML = '<path d="M5 5l15 13L35 5"/><path d="M5 24l15 13 15-13"/>';
  const element = el('div', { class: 'drive-speed', role: 'img' }, number, unit, down);
  let shown = '', fast = false;
  return {
    element,
    read(speed, most) {
      // Compared as they read, so it never says 22 is too fast for 22.
      const [now, limit] = [speedNumber(speed), most === Infinity ? Infinity : Number(speedNumber(most))];
      // Once it lights up it stays on until you're clearly slow enough, so it doesn't flicker along with a good driver.
      fast = Number(now) > limit + (fast ? -1 : 1);
      const next = `${now} ${speedUnit()}${fast ? ', too fast' : ''}`;
      if (next === shown) return;
      shown = next;
      number.textContent = now;
      unit.textContent = speedUnit();
      element.classList.toggle('fast', fast);
      element.setAttribute('aria-label', next);
    },
  };
}
