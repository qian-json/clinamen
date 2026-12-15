/** A small "i" that opens a line of extra words: by tap, click, keyboard or hover. For what someone may want to know, but not right now. */
import { el } from './dom';

export interface Info {
  readonly element: HTMLElement;
  /** New words for it, as when the road under it changes. */
  say(text: string): void;
  close(): void;
}

/** Only one is open at a time. */
let opened: Info | null = null;
let made = 0;
const fine = matchMedia('(hover: hover) and (pointer: fine)');

/** `label` is what a screen reader calls the button. `side` is where the words open, away from what they mustn't cover. */
export function createInfo(text: string, label: string, side: 'above' | 'below' = 'above'): Info {
  const id = `info-${++made}`;
  const mark = el('button', { type: 'button', class: 'info', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': label }, 'i');
  const pop = el('p', { class: 'info-pop', id }, text);
  pop.hidden = true;
  const element = el('span', { class: 'info-spot', 'data-side': side }, mark, pop);
  let pinned = false;

  function open(pin: boolean): void {
    if (opened && opened !== info) opened.close();
    opened = info;
    pinned ||= pin;
    if (!pop.hidden) return;
    pop.hidden = false;
    mark.setAttribute('aria-expanded', 'true');
    // Kept inside the window, however close to an edge the mark is.
    pop.style.setProperty('--nudge', '0px');
    const { left, right } = pop.getBoundingClientRect();
    const nudge = left < 8 ? 8 - left : right > innerWidth - 8 ? innerWidth - 8 - right : 0;
    pop.style.setProperty('--nudge', `${Math.round(nudge)}px`);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
  }
  function close(): void {
    pinned = false;
    if (opened === info) opened = null;
    if (pop.hidden) return;
    pop.hidden = true;
    mark.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
  }
  const outside = (event: Event) => !element.contains(event.target as Node) && close();
  function escape(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    // Only this closes, not the panel or the page around it.
    event.stopPropagation();
    event.preventDefault();
    const inside = element.contains(document.activeElement);
    close();
    if (inside) mark.focus();
  }

  mark.addEventListener('click', (event) => {
    // The line or panel it sits in may react to clicks of its own.
    event.stopPropagation();
    if (pop.hidden || !pinned) open(true);
    else close();
  });
  pop.addEventListener('click', (event) => event.stopPropagation());
  element.addEventListener('pointerenter', () => fine.matches && open(false));
  element.addEventListener('pointerleave', () => fine.matches && !pinned && close());

  const info: Info = {
    element,
    say(next) {
      if (pop.textContent !== next) pop.textContent = next;
    },
    close,
  };
  return info;
}
