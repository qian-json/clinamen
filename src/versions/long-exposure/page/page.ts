/** The words, the buttons and the little labels that hang in the picture. */
import { CURVE_CREDIT } from '../../../core/road';
import { byId, make, makeButton } from './dom';
import type { Frame } from '../picture/fit';
import type { Box, Put } from './arrange';
import { measureBoxes, onTop } from './boxes';
import { HINT, type Saying } from './words';

export interface Act {
  text: string;
  run(): void;
}

export type TagName = 'car' | 'guess' | 'friend' | 'person' | 'last' | 'skill' | 'late' | 'yours' | 'start' | 'ask';

export interface Tag {
  /** Puts it where `arrange` found room. A fine line runs from it to `spot`. `fresh` when it's new there, so it fades in. */
  hang(words: string, put: Put, spot: { x: number; y: number } | null, fresh: boolean): void;
  /** Just puts its top left corner somewhere, in CSS pixels. */
  place(x: number, y: number): void;
  hide(): void;
  readonly element: HTMLElement;
}

export interface Page {
  say(saying: Saying | null): void;
  /** One main thing to do, then quieter ones. */
  offer(main: Act | null, ...others: Act[]): void;
  tags: Record<TagName, Tag>;
  /** How wide a label with this text is. */
  widthOf(words: string): number;
  /** Where the page's own words and buttons are. */
  taken(): readonly Box[];
  /** The room left for the sculpture, with the words on the left or on the right of it. */
  frame(wordsLeft: boolean): Frame;
  /** Which side the words are on once the answer is out. */
  side(side: 'left' | 'right'): void;
  /** Credits the map whenever the road on show is a real one. */
  credit(real: boolean): void;
  /** Says how to take hold of the sculpture, or stops saying it. */
  hint(on: boolean): void;
  /** Which part of the story the page is in, for the style sheet. */
  mode(name: string): void;
}

export function makePage(): Page {
  const page = document.documentElement;
  const big = byId('big'), small = byId('small'), words = byId('words'), acts = byId('acts'), holder = byId('tags');

  const hint = byId('hint');
  hint.textContent = HINT;
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), boxes = measureBoxes();
  const credit = byId<HTMLAnchorElement>('credit');
  credit.textContent = `${CURVE_CREDIT.text}. The scenery is made up.`;
  credit.href = CURVE_CREDIT.url;

  function makeTag(className: string): Tag {
    const name = make('span'), line = make('i'), element = make('div', `tag ${className}`, name, line);
    element.hidden = true;
    holder.append(element);
    let shown = '';
    const place = (x: number, y: number): void => {
      element.hidden = false;
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    return {
      element, place,
      hang(next, { left, box }, spot, fresh) {
        if (next !== shown) name.textContent = shown = next;
        place(box.left, box.top);
        if (fresh && !calm.matches) element.animate([{ opacity: 0 }, { opacity: 1 }], 260);
        // From the end of the words that's nearer, or not at all when the spot is right under them.
        const from = left ? box.right - box.left + 7 : -7, dx = spot ? spot.x - box.left - from : 0, dy = spot ? spot.y - (box.top + box.bottom) / 2 : 0, long = Math.hypot(dx, dy) - 9;
        line.style.transform = `translateX(${from.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad) scaleX(${(spot && left === dx > 0 ? Math.max(0, long) : 0).toFixed(1)})`;
      },
      hide() {
        element.hidden = true;
      },
    };
  }
  /** Widths only change with the type, so each text is measured once. */
  const ruler = make('div', 'tag ruler'), widths = new Map<string, number>();
  holder.append(ruler);
  const forget = (): void => widths.clear();
  addEventListener('resize', forget);
  void document.fonts.ready.then(forget);

  let said = '';

  /** The words go dark, move, and come back, instead of jumping across the picture. */
  function rearrange(change: () => void): void {
    change();
    boxes.stale();
    words.classList.add('moving');
    setTimeout(() => words.classList.remove('moving'), 60);
  }

  return {
    say(saying) {
      const next = saying ? `${saying.big}\n${saying.small}` : '';
      if (next === said) return;
      said = next;
      boxes.stale();
      words.classList.toggle('quiet', !saying);
      if (!saying) return;
      big.textContent = saying.big;
      small.textContent = saying.small;
    },
    offer(main, ...others) {
      boxes.stale();
      const had = acts.contains(document.activeElement);
      acts.replaceChildren(
        ...(main ? [makeButton(main.text, 'main', main.run)] : []),
        ...others.map(({ text, run }) => makeButton(text, 'plain', run)),
      );
      if (had) (acts.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
    },
    tags: {
      car: makeTag(''), person: makeTag('tag-person'), last: makeTag('tag-last'), skill: makeTag('tag-last'), late: makeTag('tag-late'),
      guess: makeTag('tag-cold'), friend: makeTag('tag-cold'), yours: makeTag('tag-cold'), start: makeTag(''), ask: makeTag('tag-ask'),
    },
    widthOf(words) {
      let wide = widths.get(words);
      if (wide === undefined) {
        ruler.textContent = words;
        widths.set(words, (wide = ruler.offsetWidth));
      }
      return wide;
    },
    taken: boxes.taken,
    frame: boxes.frame,
    side(side) {
      if (page.dataset.side !== side) rearrange(() => (page.dataset.side = side));
    },
    credit(real) {
      credit.hidden = !real;
      boxes.stale();
    },
    hint(on) {
      if (hint.classList.contains('on') === on) return;
      hint.classList.toggle('on', on);
      boxes.stale();
    },
    mode(name) {
      const change = (): void => void (page.dataset.mode = name);
      if (onTop(name) !== onTop(page.dataset.mode)) rearrange(change);
      else change();
      boxes.stale();
    },
  };
}
