/** The answer in words. The distance in it can be tapped, and then it says what all those metres are for. */
import type { Parts } from '../../core/sim';
import { el } from '../ui/dom';
import { createInfo } from '../ui/info';
import { partsOf, type Line } from './words';

export interface Answered {
  readonly element: HTMLElement;
  /** The distance is taken apart right now. */
  readonly open: boolean;
  /** `back` is the whole distance in metres. Without `parts` there's nothing to take apart. */
  say(line: Line, parts: Parts | null, back: number): void;
  close(): void;
}

/** More letters than this wouldn't fit in the room there is, so they're smaller. */
const LONG = 52;

export function createLine(onOpen: () => void): Answered {
  const [start, end] = [document.createTextNode(''), document.createTextNode('')];
  const feet = el('button', { class: 'table-feet', type: 'button', 'aria-expanded': 'false' });
  const line = el('p', { class: 'table-line', role: 'status' }, start, feet, end);
  const list = el('ul', { class: 'table-parts', 'aria-label': 'What that distance is for' });
  const element = el('div', 'table-answer', line, list);
  // Opens upward, so it never lies over the Drive it button.
  const worse = createInfo('', 'What a worse day means', 'above');
  list.hidden = feet.hidden = true;
  let [wanted, possible] = [false, false];
  let said = '';

  function show(): void {
    const open = wanted && possible;
    element.classList.toggle('open', open);
    list.hidden = !open;
    if (!open) worse.close();
    feet.setAttribute('aria-expanded', `${open}`);
  }
  // All of the line works, not only the number: it's what a thumb goes for.
  element.addEventListener('click', () => {
    if (!possible) return;
    wanted = !wanted;
    show();
    onOpen();
  });

  return {
    element,
    get open() {
      return wanted && possible;
    },
    say(next, parts, back) {
      possible = !!parts && !!next.feet;
      element.classList.toggle('opens', possible);
      element.classList.toggle('long', next.start.length > LONG);
      // Only what's new, or a screen reader would say all of it again.
      for (const [part, text] of [[start, next.start], [feet, next.feet ?? ''], [end, next.end ?? '']] as const) if (part.textContent !== text) part.textContent = text;
      feet.hidden = !next.feet;
      const all = parts ? partsOf(parts, back) : [];
      const now = all.map(({ feet, what }) => feet + what).join();
      if (now !== said) list.replaceChildren(...all.map(({ key, feet, what }) => el('li', key, el('b', '', feet), ` ${what}`, key === 'spare' && worse.element)));
      worse.say(next.spare ?? '');
      said = now;
      show();
    },
    close() {
      wanted = false;
      show();
    },
  };
}
