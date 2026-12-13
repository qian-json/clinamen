import { dialAngle, TOP_SPEED } from './dial';
import type { Layout } from './layout';

/** What turning something on the dash does. `done` is true when they let go. */
export interface Turned {
  speed(mph: number, done: boolean): void;
  ice(share: number, done: boolean): void;
  /** Lever: -1 pushed up to 1 pulled down. 0 when let go. */
  pull(amount: number): void;
}

export interface Handles {
  /** Puts the invisible handles over the real things. */
  place(layout: Layout): void;
  set(mph: number, share: number, surface: string): void;
  time(share: number, words: string): void;
}

export const SLOWEST = 15, FASTEST = 60;
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
const get = (id: string) => document.getElementById(id)!;

export function makeHandles(turned: Turned): Handles {
  const dial = get('dial'), knob = get('knob'), lever = get('lever'), surface = get('surface');
  let mph = 35, share = 0, pullPixels = 100;

  /** Follows a finger around the middle of something round. Gives the turn since the last move, clockwise. */
  function round(element: HTMLElement, turn: (by: number) => void, tap: (angle: number) => void, done: () => void) {
    let last: number | null = null, moved = 0;
    const angle = (e: PointerEvent) => {
      const box = element.getBoundingClientRect();
      return Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2);
    };
    element.addEventListener('pointerdown', (e) => {
      last = angle(e);
      moved = 0;
      element.setPointerCapture(e.pointerId);
    });
    element.addEventListener('pointermove', (e) => {
      if (last === null) return;
      const now = angle(e), by = Math.atan2(Math.sin(now - last), Math.cos(now - last));
      last = now;
      moved += Math.abs(by);
      turn(by);
    });
    const end = (e: PointerEvent) => {
      if (last === null) return;
      if (moved < 0.04 && e.type === 'pointerup') tap(angle(e));
      last = null;
      // After a mouse or a finger, the arrow keys belong to the car again.
      element.blur();
      done();
    };
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  }

  /** The speed under a spot on the dial. */
  const speedAt = (angle: number) => {
    const turnTo = dialAngle(0) + angle, around = ((turnTo % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return (around / (dialAngle(0) - dialAngle(TOP_SPEED))) * TOP_SPEED;
  };
  const toSpeed = (next: number, done: boolean) => {
    mph = clamp(next, SLOWEST, FASTEST);
    turned.speed(mph, done);
  };
  const toIce = (next: number, done: boolean) => {
    share = clamp(next, 0, 1);
    turned.ice(share, done);
  };
  round(dial, (by) => toSpeed(mph + (by / (dialAngle(0) - dialAngle(TOP_SPEED))) * TOP_SPEED, false), (a) => {
    const picked = speedAt(a);
    if (picked <= TOP_SPEED) toSpeed(picked, false);
  }, () => toSpeed(Math.round(mph), true));
  round(knob, (by) => toIce(share + by / ((270 * Math.PI) / 180), false), () => {}, () => toIce(share, true));

  const keys = (element: HTMLElement, step: (by: number) => void) => element.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (!by) return;
    e.preventDefault();
    step(by);
  });
  keys(dial, (by) => toSpeed(Math.round(mph) + by, true));
  keys(knob, (by) => toIce(share + by * 0.04, true));
  for (const [element, step] of [[dial, (by: number) => toSpeed(Math.round(mph) + by, true)], [knob, (by: number) => toIce(share + by * 0.03, true)]] as const) {
    element.addEventListener('wheel', (e) => {
      e.preventDefault();
      step(-Math.sign(e.deltaY));
    }, { passive: false });
  }

  let from: number | null = null;
  lever.addEventListener('pointerdown', (e) => {
    from = e.clientY;
    lever.setPointerCapture(e.pointerId);
  });
  lever.addEventListener('pointermove', (e) => { if (from !== null) turned.pull(clamp((e.clientY - from) / pullPixels, -0.5, 1)); });
  const release = () => {
    if (from === null) return;
    from = null;
    lever.blur();
    turned.pull(0);
  };
  lever.addEventListener('pointerup', release);
  lever.addEventListener('pointercancel', release);
  lever.addEventListener('keydown', (e) => {
    const way = { ArrowDown: 0.75, ArrowLeft: 0.75, ArrowUp: -0.5, ArrowRight: -0.5 }[e.key];
    if (!way) return;
    e.preventDefault();
    turned.pull(way);
  });
  lever.addEventListener('keyup', () => turned.pull(0));
  lever.addEventListener('blur', () => turned.pull(0));

  return {
    place(layout) {
      const over = (element: HTMLElement, x: number, y: number, r: number) => {
        const size = Math.max(44, r * 2);
        Object.assign(element.style, { width: `${size}px`, height: `${size}px`, transform: `translate(${x - size / 2}px, ${y - size / 2}px)` });
      };
      over(dial, layout.dial.x, layout.dial.y, layout.dial.size * 1.18);
      over(knob, layout.knob.x, layout.knob.y, layout.knob.size * 1.6);
      over(lever, layout.lever.x, layout.lever.y, layout.lever.size * 2);
      pullPixels = layout.lever.pull;
    },
    set(nextMph, nextShare, words) {
      mph = nextMph;
      share = nextShare;
      dial.setAttribute('aria-valuemin', String(SLOWEST));
      dial.setAttribute('aria-valuemax', String(FASTEST));
      dial.setAttribute('aria-valuenow', String(Math.round(mph)));
      dial.setAttribute('aria-valuetext', `${Math.round(mph)} miles an hour`);
      knob.setAttribute('aria-valuemin', '0');
      knob.setAttribute('aria-valuemax', '100');
      knob.setAttribute('aria-valuenow', String(Math.round(share * 100)));
      knob.setAttribute('aria-valuetext', words);
      if (surface.textContent !== words) surface.textContent = words;
    },
    time(at, words) {
      lever.setAttribute('aria-valuenow', String(Math.round(at * 100)));
      lever.setAttribute('aria-valuetext', words);
    },
  };
}
