/**
 * Long work on the page, a few milliseconds at a time, so a picture is never held up for long. The browser draws and
 * answers a hand between the pieces.
 */

/**
 * Waits until the page has drawn its next picture. After a picture, not before it, so whatever runs next can't hold one
 * up. A hidden page draws nothing, so there a timer stands in.
 */
export function letPageDraw(): Promise<void> {
  return new Promise((done) => {
    if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined' || document.hidden) return void setTimeout(done);
    let over = false;
    const go = () => void (over || ((over = true), done()));
    requestAnimationFrame(() => setTimeout(go));
    setTimeout(go, 100);
  });
}

/**
 * Milliseconds of work that nobody is waiting for, in one picture's time, shared by all of it: a picture lasts about 16 ms
 * and drawing it takes some of that.
 */
const SHARE = 8;
let open = -Infinity;
let waiting: Promise<void> | null = null;

/** Resolves once there's room in the current picture's time for a piece of work, and says until when it may run. */
export async function turn(): Promise<number> {
  while (performance.now() >= open) {
    waiting ??= letPageDraw().then(() => {
      open = performance.now() + SHARE;
      waiting = null;
    });
    await waiting;
  }
  return open;
}

/**
 * For a loop that may run long: `await pace()` in it costs next to nothing while there's room in this picture's time,
 * and then waits for the next picture.
 */
export function pacer(): () => Promise<void> | void {
  let until = -Infinity;
  return () => {
    if (performance.now() < until) return;
    return turn().then((end) => void (until = end));
  };
}

/** A finger or a button is down, or a wheel or a key moved something this long ago, in ms. A mouse just passing over doesn't count. */
const SETTLING = 300;
let held = 0;
let lastTouch = -Infinity;
let watching = false;
function watchHands(): void {
  if (watching || typeof addEventListener !== 'function') return;
  watching = true;
  const options = { capture: true, passive: true };
  addEventListener('pointerdown', () => ((held = 1), (lastTouch = performance.now())), options);
  for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => ((held = 0), (lastTouch = performance.now())), options);
  for (const type of ['wheel', 'keydown'] as const) addEventListener(type, () => (lastTouch = performance.now()), options);
  addEventListener('pointermove', (event) => (event as PointerEvent).buttons && (lastTouch = performance.now()), options);
}

/** True while someone is dragging, scrolling, turning or typing. Work nobody is waiting for can wait for them. */
export function handsBusy(): boolean {
  watchHands();
  return held > 0 || performance.now() - lastTouch < SETTLING;
}

/** Resolves once nobody is dragging, scrolling, turning or typing. At once when nobody is. */
export async function handsOff(): Promise<void> {
  while (handsBusy()) await new Promise((next) => setTimeout(next, 100));
}
