/** Everything a person does to the picture itself: dragging time, sliding the car, the arrow keys, looking around. */
import type { Stage } from '../../core/world';

export interface Hands {
  /** 'time' drags the clock, 'road' puts the car under the finger, 'off' does nothing. */
  mode: 'time' | 'road' | 'off';
  /** A finger or a button is down on the picture. */
  readonly holding: boolean;
}

export interface Handlers {
  /** Move time by this many seconds. */
  nudge(seconds: number): void;
  /** Put the car at this distance along the road. */
  slideTo(s: number): void;
  /** Where the pointer rests, -1 to 1 each way, for a small lean of the camera. */
  lean(x: number, y: number): void;
}

/** Seconds of film per pixel dragged, and per press of an arrow key. Presses in quick succession go farther, up to this many times. */
const DRAG = 1 / 210, KEY = 0.12, HURRY = 3;

export function makeHands(canvas: HTMLCanvasElement, stage: Stage, does: Handlers): Hands {
  const hands: Hands = { mode: 'time', get holding() { return press !== null; } };
  let press: { id: number; x: number; y: number; finger: boolean } | null = null;

  let pressed = -1e3, hurry = 1;

  const slide = (e: PointerEvent) => {
    const spot = stage.roadAt(e.clientX, e.clientY);
    if (spot) does.slideTo(spot.s);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (hands.mode === 'off' || press || e.button > 0) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, finger: e.pointerType === 'touch' };
    if (hands.mode === 'road') {
      canvas.setPointerCapture(e.pointerId);
      slide(e);
    } else if (!press.finger) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId) return;
    if (hands.mode === 'road') return slide(e);
    // A finger moving up and down is already scrolling the page, so only sideways counts here.
    const along = e.clientX - press.x + (press.finger ? 0 : e.clientY - press.y);
    press.x = e.clientX;
    press.y = e.clientY;
    if (along) does.nudge(along * DRAG);
  });
  const lift = (e: PointerEvent) => {
    if (press?.id === e.pointerId) press = null;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') does.lean((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  });

  window.addEventListener('keydown', (e) => {
    if (hands.mode === 'off' || e.metaKey || e.ctrlKey || e.altKey) return;
    const on = e.target as HTMLElement;
    if (on.closest('input, dialog')) return;
    // Down is further into the page, and the page runs backwards.
    const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!way) return;
    e.preventDefault();
    hurry = e.timeStamp - pressed < 350 ? Math.min(HURRY, hurry + 0.25) : 1;
    pressed = e.timeStamp;
    does.nudge(way * KEY * (e.shiftKey ? 0.25 : hurry));
  });
  return hands;
}
