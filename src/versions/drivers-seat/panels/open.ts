/** Opens a panel over the car and remembers where the focus was. Closes on Escape, the close button, or a tap outside. */
export function openPanel(dialog: HTMLDialogElement): void {
  if (!dialog.open) dialog.showModal();
}

export function wirePanel(dialog: HTMLDialogElement): void {
  dialog.querySelector('.close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}
