import { button, find, make } from './dom';

export interface Action { label: string; run(): void; /** Acts the moment it's pressed, not when it's let go. */ now?: boolean; held?(down: boolean): void }
export interface Sheet {
  /** Big facts on the left: speed and surface. */
  facts?: [big: string, small: string];
  head: string;
  body?: string;
  main?: Action;
  links?: Action[];
  /** Anything else, such as sliders. */
  extra?: HTMLElement;
  /** 'loud' is for one short line that has to be read at a glance. */
  size?: 'loud' | 'tall';
}

/** The paper strip under the picture. It says one thing and has one big button. */
export function makePaper() {
  const strip = find('#paper'), facts = find('#facts'), head = find('#head'), body = find('#body'), extra = find('#extra'), links = find('#links'), main = find<HTMLButtonElement>('#main');
  let action: Action | null = null, used = 0;

  const go = () => {
    if (!action || performance.now() - used < 350) return;
    used = performance.now();
    action.run();
  };
  main.addEventListener('pointerdown', (e) => {
    if (action?.held) {
      main.setPointerCapture(e.pointerId);
      action.held(true);
    } else if (action?.now && e.button === 0) go();
  });
  for (const kind of ['pointerup', 'pointercancel'] as const) main.addEventListener(kind, () => action?.held?.(false));
  main.addEventListener('click', () => action && !action.now && !action.held && go());

  return {
    strip,
    show(sheet: Sheet) {
      facts.hidden = !sheet.facts;
      if (sheet.facts) facts.replaceChildren(make('b', '', sheet.facts[0]), make('span', '', sheet.facts[1]));
      head.textContent = sheet.head;
      body.textContent = sheet.body ?? '';
      body.hidden = !sheet.body;
      extra.replaceChildren(...(sheet.extra ? [sheet.extra] : []));
      extra.hidden = !sheet.extra;
      links.replaceChildren(...(sheet.links ?? []).map((link) => button(link.label, 'link', link.run)));
      links.hidden = !sheet.links?.length;
      action = sheet.main ?? null;
      main.classList.toggle('away', !action);
      main.textContent = action?.label ?? '';
      main.classList.toggle('held', !!action?.held);
      strip.dataset.size = sheet.size ?? '';
      strip.classList.remove('hushed');
      used = performance.now();
    },
    /** Changes the words and leaves everything else as it is. */
    tell(text: string) {
      head.textContent = text;
      body.hidden = true;
      strip.classList.remove('hushed');
    },
    /** Takes the words away but keeps their place. */
    hush() { strip.classList.add('hushed'); },
    /** What the space bar does. */
    go,
    get quick() { return !!action?.now; },
    button: main,
  };
}
export type Paper = ReturnType<typeof makePaper>;
