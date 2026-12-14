/** Resolves once nobody has touched the page for a moment and the page itself isn't busy, so heavy work never lands under a moving finger. */
const REST = 1300;
let held = false;
let last = 0;
addEventListener('pointerdown', () => (held = true), true);
for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => ([held, last] = [false, performance.now()]), true);
for (const type of ['wheel', 'keydown', 'pointermove', 'input'] as const) addEventListener(type, () => (last = performance.now()), { capture: true, passive: true });

export async function quiet(): Promise<void> {
  do await new Promise((next) => setTimeout(next, 120));
  while (held || document.hidden || performance.now() - last < REST);
}
