/** The panels that open over the picture. A real dialog, so Escape, focus and screen readers work by themselves. */
import { make, makeButton } from './dom';

export interface Sheet {
  readonly body: HTMLElement;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
}

export function makeSheet(title: string, className: string, closed: () => void = () => {}): Sheet {
  const heading = make('h2', '', title), body = make('div', 'sheet-body');
  heading.id = `${className}-title`;
  const dialog = make('dialog', `sheet ${className}`, make('div', 'sheet-top', heading, makeButton('Close', 'plain', () => dialog.close())), body);
  dialog.setAttribute('aria-labelledby', heading.id);
  // A click beside the panel lands on the dialog itself.
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', closed);
  // Keys meant for the panel shouldn't drive the picture behind it.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(dialog);
  return {
    body,
    get isOpen() { return dialog.open; },
    open() {
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    },
    close: () => dialog.close(),
  };
}
