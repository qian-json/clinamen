/** Pulls the old poster off the wall. The new one is already underneath. */
export function pullOff(still: HTMLCanvasElement, wall: HTMLElement, calm: boolean): void {
  if (calm) return;
  still.className = 'old';
  wall.append(still);
  const going = still.animate(
    [{ transform: 'none' }, { transform: 'translateY(-3%) rotate(-0.6deg)', offset: 0.22, easing: 'cubic-bezier(.6,0,.9,.5)' }, { transform: 'translateY(-112%) rotate(-5deg)' }],
    { duration: 620, easing: 'ease-out', fill: 'forwards' },
  );
  void going.finished.finally(() => still.remove());
}

/** One blink of the whole picture at the moment of the press. */
export function blink(wall: HTMLElement, calm: boolean): void {
  if (calm) return;
  const flash = document.createElement('div');
  flash.className = 'flash';
  wall.append(flash);
  void flash.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 190 }).finished.finally(() => flash.remove());
}
