/** Where the page's own words and buttons lie, so nothing in the picture ends up under them. */
import type { Frame } from '../picture/fit';
import type { Box } from './arrange';
import { byId } from './dom';

export interface Boxes {
  /** Everything there is to keep off right now. */
  taken(): readonly Box[];
  /** The room left for the sculpture with the words on the left or on the right of it. */
  frame(wordsLeft: boolean): Frame;
  /** Something moved or changed, so measure again before the next answer. */
  stale(): void;
}

/** The least room kept for the words beside the sculpture, so the camera doesn't move for every sentence. */
const LEAST = { wide: 410, high: 250, low: 178 };
/** Pixels between the words and the light, and above the strips for the hint and the names on the ground. */
const GAP = 26, OVER_STRIPS = { wide: 40, tall: 62, low: 12 };

/** The text itself. Its element may be a lot wider. */
function textBox(element: HTMLElement): Box | null {
  const range = document.createRange();
  range.selectNodeContents(element);
  const { left, top, right, bottom } = range.getBoundingClientRect();
  return right > left ? { left, top, right, bottom } : null;
}

/** From the answer on, the words are in the sky, where there's never any light behind them. */
export const onTop = (mode: string | undefined): boolean => mode === 'look' || mode === 'reveal';

export function measureBoxes(): Boxes {
  const root = document.documentElement, words = byId('words'), acts = byId('acts'), strips = byId('strips'), [name, big, small, hint, credit, gauge] = ['name', 'big', 'small', 'hint', 'credit', 'gauge'].map((id) => byId(id));
  let boxes: Box[] | null = null, frames: Partial<Record<'left' | 'right', Frame>> = {};
  const stale = (): void => {
    boxes = null;
    frames = {};
  };
  // Type that arrives late and strips that slide in both move things.
  addEventListener('resize', stale);
  strips.addEventListener('transitionend', stale);
  void document.fonts.ready.then(stale);

  const spoken = (): HTMLElement[] => (words.classList.contains('quiet') ? [] : [big, small]);

  function measure(): Box[] {
    const all = [name, ...spoken(), hint, credit, gauge].filter((one) => getComputedStyle(one).visibility !== 'hidden').map(textBox);
    const whole = [...document.querySelectorAll<HTMLElement>('nav button, #acts button')];
    if (onTop(root.dataset.mode)) whole.push(...document.querySelectorAll<HTMLElement>('.strip'));
    return [...all, ...whole.map((one) => one.getBoundingClientRect()).filter(({ width }) => width > 0)].filter((box) => box !== null);
  }

  function frame(wordsLeft: boolean): Frame {
    const W = innerWidth, H = innerHeight, there = onTop(root.dataset.mode), tall = W < H * 0.9, top = document.querySelector('nav')!.getBoundingClientRect().bottom;
    const holder = words.getBoundingClientRect(), edge = parseFloat(getComputedStyle(strips).right), bottom = strips.getBoundingClientRect().top - OVER_STRIPS[H < 460 ? 'low' : tall ? 'tall' : 'wide'];
    // As wide as the widest of the words, and as tall as all of them.
    const said = [big, small, ...(tall ? [] : [acts])].map((one) => textBox(one)).filter((box) => box !== null);
    const wide = Math.max(Math.min(LEAST.wide, W * 0.42), ...said.map(({ right }) => right - holder.left)), high = Math.max(H < 460 ? LEAST.low : LEAST.high, there ? Math.max(...said.map((box) => box.bottom)) - holder.top : 0);
    const from = there ? holder.top : tall ? 64 : 100;
    if (tall) return { room: { left: W * 0.03, right: W * 0.95, top, bottom }, blocks: [{ left: 0, right: W, top: 0, bottom: Math.max(from + 168, there ? Math.max(...said.map((box) => box.bottom)) : 0) + 14 }] };
    const block = wordsLeft ? { left: 0, right: edge + wide + GAP } : { left: W - edge - holder.width - GAP, right: W };
    return { room: { left: W * 0.03, right: W * 0.94, top: top + 30, bottom }, blocks: [{ ...block, top: 0, bottom: from + high + GAP }] };
  }

  return {
    stale,
    taken: () => (boxes ??= measure()),
    frame(wordsLeft) {
      return (frames[wordsLeft ? 'left' : 'right'] ??= frame(wordsLeft));
    },
  };
}
