/** Hands on the picture itself: one finger or the mouse, two fingers, the scroll wheel. */
export interface Touches {
  /** A press has begun. Return false to let it go by. */
  begin(x: number, y: number): boolean;
  /** Moved to x, y, by dx, dy since the last time. `way` is which way the drag set off. */
  drag(x: number, y: number, dx: number, dy: number, way: 'across' | 'along'): void;
  end(): void;
  /** Closer by this ratio. */
  pinch(ratio: number): void;
  /** Scrolled by this many pixels, down is positive. */
  scroll(pixels: number): void;
}

/** A drag picks its direction once it's gone this far, in pixels. */
const DECIDED = 5;

export function listen(canvas: HTMLCanvasElement, does: Touches): void {
  const fingers = new Map<number, { x: number; y: number }>();
  let drag: { id: number; x: number; y: number; way: 'across' | 'along' | null } | null = null, apart = 0;

  const spread = (): number => {
    const [p, q] = [...fingers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      apart = spread();
      if (drag) does.end();
      drag = null;
    } else if (fingers.size === 1 && does.begin(e.clientX, e.clientY)) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, way: null };
      canvas.setPointerCapture(e.pointerId);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    finger.x = e.clientX;
    finger.y = e.clientY;
    if (fingers.size === 2) {
      const now = spread();
      does.pinch(apart / Math.max(20, now));
      apart = now;
      return;
    }
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.way) {
      if (Math.hypot(dx, dy) < DECIDED) return;
      drag.way = Math.abs(dx) > Math.abs(dy) ? 'across' : 'along';
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    does.drag(e.clientX, e.clientY, dx, dy, drag.way);
  });
  const up = (e: PointerEvent): void => {
    fingers.delete(e.pointerId);
    if (drag?.id !== e.pointerId) return;
    drag = null;
    does.end();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const pixels = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    // Browsers report a pinch on a trackpad as scrolling with the control key held.
    if (e.ctrlKey) does.pinch(Math.exp(pixels * 0.01));
    else does.scroll(pixels);
  }, { passive: false });
}
