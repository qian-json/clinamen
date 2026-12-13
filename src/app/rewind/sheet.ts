/** A sheet of snow that slides over the evening for things that need reading. One per subject, kept between visits. */
import './sheet.css';

export interface Sheet {
  readonly body: HTMLElement;
  open(): void;
  close(): void;
}

export function makeSheet(title: string, kind: string): Sheet {
  const dialog = document.createElement('dialog');
  dialog.className = `sheet ${kind}`;
  dialog.setAttribute('aria-label', title);
  const head = document.createElement('div'), name = document.createElement('h2'), shut = document.createElement('button');
  const body = document.createElement('div');
  head.className = 'sheet-head';
  body.className = 'sheet-body';
  name.textContent = title;
  shut.type = 'button';
  shut.className = 'sheet-close';
  shut.textContent = 'Close';
  head.append(name, shut);
  dialog.append(head, body);
  document.body.append(dialog);

  const close = () => {
    if (!dialog.open || dialog.classList.contains('leaving')) return;
    dialog.classList.add('leaving');
    setTimeout(() => {
      dialog.classList.remove('leaving');
      dialog.close();
    }, 260);
  };
  shut.addEventListener('click', close);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  // A press outside the sheet lands on the dialog element itself.
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close();
  });
  return {
    body, close,
    open() {
      dialog.showModal();
      dialog.scrollTop = 0;
    },
  };
}

/** Makes an element with text or children in one go. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (className) made.className = className;
  made.append(...inside);
  return made;
}

export function link(text: string, href: string): HTMLAnchorElement {
  const a = make('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}
