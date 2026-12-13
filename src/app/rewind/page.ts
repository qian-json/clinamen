/** The words and buttons that lie over the picture. */

export interface Choice {
  label: string;
  run(): void;
}

export interface Words {
  title: string;
  text?: string;
  /** The name of the page itself, set large. */
  opening?: boolean;
  /** Which half of the picture is free for words. Left unless it says otherwise. */
  right?: boolean;
  /** It follows a slider, so it changes in place. */
  live?: boolean;
}

export interface Page {
  act(name: string): void;
  /** `back` is true when time runs backwards, so the words move that way too. */
  say(words: Words | null, back?: boolean): void;
  /** One yellow plate, and up to three quiet ones beside it. */
  offer(main: Choice | null, ...quiet: Choice[]): void;
  /** A short word about the page itself, gone again after a few seconds. */
  tell(text: string): void;
  /** Map data is on screen, so its makers are named. */
  credit(shown: boolean): void;
}

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function makePage(): Page {
  const box = find('words'), acts = find('acts');
  let shown: string | null = null, offered = '';
  /** Someone on the keyboard was on a button that went away. The next yellow one gets their focus. */
  let waiting = false;
  let swap = 0, told = 0;

  function fill(words: Words): void {
    const title = document.createElement(words.opening ? 'h1' : 'h2');
    title.textContent = words.title;
    box.replaceChildren(title);
    box.classList.toggle('right', !!words.right);
    if (words.text) {
      const text = document.createElement('p');
      text.textContent = words.text;
      box.append(text);
    }
  }

  return {
    act(name) {
      document.body.dataset.act = name;
    },
    say(words, back = true) {
      const key = words ? JSON.stringify(words) : '';
      if (key === shown) return;
      const was: Words | null = shown ? JSON.parse(shown) : null, first = shown === null, sameTitle = !!words && was?.title === words.title, live = was?.live;
      shown = key;
      clearTimeout(swap);
      // Only the small print changed, as it does while scrubbing, or it's following a slider: no need for a show.
      if (first || sameTitle || (words?.live && live)) {
        if (words) fill(words);
        box.classList.toggle('away', !words);
        return;
      }
      box.style.setProperty('--go', back ? '14px' : '-14px');
      box.classList.add('away');
      swap = window.setTimeout(() => {
        if (!words) return box.replaceChildren();
        fill(words);
        box.style.setProperty('--go', back ? '-14px' : '14px');
        // Start from the other side, then settle.
        void box.offsetWidth;
        box.classList.remove('away');
      }, 150);
    },
    tell(text) {
      const note = find('note');
      note.textContent = text;
      clearTimeout(told);
      told = window.setTimeout(() => { note.textContent = ''; }, 5000);
    },
    credit(shown) {
      find('credit').hidden = !shown;
    },
    offer(main, ...quiet) {
      const key = [main, ...quiet].map((c) => c?.label ?? '').join('|');
      const choices = [...quiet.map((c) => ({ ...c, kind: 'plain' })), ...(main ? [{ ...main, kind: 'plate' }] : [])];
      if (acts.contains(document.activeElement)) waiting = true;
      if (key === offered && acts.children.length === choices.length) {
        choices.forEach((c, i) => { (acts.children[i] as HTMLButtonElement).onclick = c.run; });
        return;
      }
      offered = key;
      acts.replaceChildren(...choices.map(({ label, run, kind }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = kind;
        button.textContent = label;
        button.onclick = run;
        return button;
      }));
      if (!waiting || !main) return;
      waiting = false;
      if (document.activeElement === document.body) acts.querySelector<HTMLElement>('.plate')?.focus({ preventScroll: true });
    },
  };
}
