/** Mouse, touch, trackpad and keyboard, turned into a few simple map actions. */

export interface GestureActions {
  pan(dx: number, dy: number): void;
  zoom(change: number, x: number, y: number): void;
  /** A finger or mouse let go while still moving. Speeds are in pixels per second. */
  fling(vx: number, vy: number): void;
  /** Something was pressed, so any motion should stop. */
  hold(): void;
  /** Let go after a short press. A second tap may follow, so only do what's easy to take back. */
  maybeTap(x: number, y: number): void;
  /** No second tap came. It was a tap, where `maybeTap` said. */
  tap(): void;
  /** The second tap came. */
  doubleTap(x: number, y: number): void;
  hover(x: number, y: number): void;
  leave(): void;
  /** Enter or space: pick whatever is in the middle. */
  choose(): void;
  /** Arrow keys and plus or minus, with a smooth step. */
  nudge(dx: number, dy: number, zoom: number): void;
}

/** Fingers wobble. Less movement than this is still a tap. */
const WOBBLE = 9;
const LONGEST_TAP = 600;
const SECOND_TAP = 300;

/**
 * Starts listening. Returns a function that stops. `around` holds the canvas and whatever stands on it: a drag or a pinch may
 * begin on one of those things too, and only a tap there belongs to them.
 */
export function listen(canvas: HTMLCanvasElement, actions: GestureActions, around: HTMLElement = canvas): () => void {
  const fingers = new Map<number, { x: number; y: number }>();
  const stopper = new AbortController();
  const { signal } = stopper;
  let moved = 0;
  let pressedAt = 0;
  let wasPinch = false;
  /** It began on something standing on the canvas, and hasn't turned into a drag yet. */
  let isTheirs = false;
  let firstTap: { x: number; y: number; clock: ReturnType<typeof setTimeout> } | null = null;
  let isSecond = false;
  let trail: { at: number; x: number; y: number }[] = [];

  const spot = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const take = () => {
    if (isTheirs) for (const id of fingers.keys()) canvas.setPointerCapture(id);
    isTheirs = false;
  };
  const pinch = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  around.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (!fingers.size) isTheirs = event.target !== canvas;
    // A finger held by the canvas can't press anything else any more.
    if (!isTheirs || fingers.size) canvas.setPointerCapture(event.pointerId);
    if (!fingers.size) {
      const here = spot(event);
      isSecond = !!firstTap && Math.hypot(here.x - firstTap.x, here.y - firstTap.y) < 30;
      if (firstTap) {
        clearTimeout(firstTap.clock);
        firstTap = null;
        // Pressing somewhere else settles it: the first one was a plain tap.
        if (!isSecond) actions.tap();
      }
      moved = 0;
      pressedAt = event.timeStamp;
      wasPinch = false;
      trail = [];
    }
    fingers.set(event.pointerId, spot(event));
    if (fingers.size > 1) {
      wasPinch = true;
      take();
    }
    actions.hold();
  }, { signal });

  around.addEventListener('pointermove', (event) => {
    const now = spot(event);
    const before = fingers.get(event.pointerId);
    if (!before) {
      if (event.pointerType === 'mouse' && event.target === canvas) actions.hover(now.x, now.y);
      return;
    }
    if (fingers.size === 1) {
      moved += Math.hypot(now.x - before.x, now.y - before.y);
      fingers.set(event.pointerId, now);
      trail.push({ at: event.timeStamp, ...now });
      if (trail.length > 8) trail.shift();
      if (moved > WOBBLE || wasPinch) {
        take();
        actions.pan(now.x - before.x, now.y - before.y);
      }
    } else if (fingers.size === 2) {
      const from = pinch();
      fingers.set(event.pointerId, now);
      const to = pinch();
      actions.pan(to.x - from.x, to.y - from.y);
      actions.zoom(Math.log2(to.gap / from.gap), to.x, to.y);
    }
  }, { signal });

  const release = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId) || fingers.size) return;
    if (event.type === 'pointercancel' || wasPinch) return;
    const here = spot(event);
    if (moved <= WOBBLE) {
      if (isTheirs) return;
      if (isSecond) return actions.doubleTap(here.x, here.y);
      if (event.timeStamp - pressedAt > LONGEST_TAP) return;
      const clock = setTimeout(() => {
        firstTap = null;
        actions.tap();
      }, SECOND_TAP);
      firstTap = { ...here, clock };
      return actions.maybeTap(here.x, here.y);
    }
    const recent = trail.filter((t) => event.timeStamp - t.at < 90);
    if (recent.length < 2) return;
    const [first, last] = [recent[0], recent[recent.length - 1]];
    const seconds = Math.max(0.016, (last.at - first.at) / 1000);
    actions.fling((last.x - first.x) / seconds, (last.y - first.y) / seconds);
  };
  around.addEventListener('pointerup', release, { signal });
  around.addEventListener('pointercancel', release, { signal });
  around.addEventListener('pointerleave', () => actions.leave(), { signal });

  around.addEventListener('wheel', (event) => {
    event.preventDefault();
    const { x, y } = spot(event);
    const lines = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 300 : 1;
    // Trackpad pinches arrive as small steps with ctrl held.
    const step = -event.deltaY * lines * (event.ctrlKey ? 0.012 : 0.0025);
    actions.hold();
    actions.zoom(Math.max(-0.8, Math.min(0.8, step)), x, y);
  }, { signal, passive: false });

  const STEP = 110;
  const keys: Record<string, () => void> = {
    ArrowLeft: () => actions.nudge(STEP, 0, 0),
    ArrowRight: () => actions.nudge(-STEP, 0, 0),
    ArrowUp: () => actions.nudge(0, STEP, 0),
    ArrowDown: () => actions.nudge(0, -STEP, 0),
    '+': () => actions.nudge(0, 0, 0.75),
    '=': () => actions.nudge(0, 0, 0.75),
    '-': () => actions.nudge(0, 0, -0.75),
    Enter: () => actions.choose(),
    ' ': () => actions.choose(),
  };
  canvas.addEventListener('keydown', (event) => {
    const action = keys[event.key];
    if (!action || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    action();
  }, { signal });

  return () => {
    stopper.abort();
    clearTimeout(firstTap?.clock);
  };
}
