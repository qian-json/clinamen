/** What's being asked for, as shares of the grip: to the right, and backwards. */
export interface Pull {
  x: number;
  y: number;
  /** The brake is a key or a finger that only rests there. It says when, but not how hard. */
  held?: boolean;
}

/**
 * Hands on the car. Arrow keys or WASD, or press anywhere: pulling sideways steers, down brakes, up is gas, and just
 * holding on brakes too. The ring on screen is all the grip the tyres have, and the dot is what you're asking of them.
 * Pull past it and the car slides.
 */
export interface Control {
  readonly pull: Pull;
  /** Resolves when no driving key is down, so a held space bar doesn't press a button that just appeared. */
  released(): Promise<void>;
  /** With `onTap`, a press on the picture does that and doesn't take the wheel. The keys still do. */
  start(onTap?: () => void): void;
  stop(): void;
  update(dt: number): void;
  dispose(): void;
}

/** Pixels from the middle of the ring to its edge. The same number is in the style sheet. */
const RADIUS = 72;
/** How far past the edge a pull still counts. */
const PAST = 1.35;
/** What a key asks for by itself, and what each gets when steering and braking share the grip. */
const ALONE = 0.95, SHARED = 0.7;

/** A finger that hasn't moved this far, in pixels, for this long, in ms, is pressing the brake. */
const STILL = 9, HELD = 140;

const KEYS: Record<string, 'left' | 'right' | 'gas' | 'brake'> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
};

export function createControl(pad: HTMLElement, ring: HTMLElement, onTouch: () => void): Control {
  const pull = { x: 0, y: 0, held: false };
  const held = new Set<string>();
  const dot = ring.firstElementChild as HTMLElement;
  const over = new AbortController(), { signal } = over;
  let on = false, touched = false;
  let press: { id: number; x: number; y: number; dx: number; dy: number; since: number; pulled: boolean } | null = null;
  let tap: (() => void) | undefined;
  let waiting: (() => void)[] = [];

  const first = () => {
    if (touched) return;
    touched = true;
    onTouch();
  };
  const down = (e: PointerEvent) => {
    if (!on || press || e.button > 0) return;
    if (tap) return tap();
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, since: performance.now(), pulled: false };
    pad.setPointerCapture(e.pointerId);
    const box = pad.getBoundingClientRect();
    ring.style.left = `${e.clientX - box.left}px`;
    ring.style.top = `${e.clientY - box.top}px`;
    ring.hidden = false;
    first();
  };
  const move = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    press.pulled ||= Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL;
    const dx = (e.clientX - press.x) / RADIUS, dy = (e.clientY - press.y) / RADIUS, far = Math.max(1, Math.hypot(dx, dy) / PAST);
    press.dx = dx / far;
    press.dy = dy / far;
  };
  const up = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    press = null;
    ring.hidden = true;
  };
  const letGo = () => {
    held.clear();
    waiting.forEach((done) => done());
    waiting = [];
  };
  const key = (e: KeyboardEvent) => {
    if (!KEYS[e.code]) return;
    if (e.type === 'keyup') {
      // Space presses a button when it comes up. Not this time: it was the brake.
      if (held.has(e.code)) e.preventDefault();
      held.delete(e.code);
      if (!held.size) letGo();
      return;
    }
    if (held.has(e.code)) e.preventDefault();
    if (!on || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    held.add(e.code);
    first();
  };
  pad.addEventListener('pointerdown', down);
  pad.addEventListener('pointermove', move);
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  addEventListener('keydown', key, { signal });
  addEventListener('keyup', key, { signal });
  addEventListener('blur', letGo, { signal });

  const has = (does: string) => [...held].some((code) => KEYS[code] === does);
  return {
    pull,
    released: () => (held.size ? new Promise((done) => waiting.push(done)) : Promise.resolve()),
    start(onTap) {
      tap = onTap;
      on = true;
      touched = false;
      press = null;
      pull.x = pull.y = 0;
      pull.held = false;
      pad.hidden = false;
      ring.hidden = true;
    },
    stop() {
      on = false;
      press = null;
      pad.hidden = ring.hidden = true;
    },
    update(dt) {
      const turn = (has('right') ? 1 : 0) - (has('left') ? 1 : 0), foot = (has('brake') ? 1 : 0) - (has('gas') ? 1 : 0);
      const each = turn && foot > 0 ? SHARED : ALONE;
      const pressing = press && !press.pulled && performance.now() - press.since > HELD;
      const x = press ? press.dx : turn * each, y = pressing ? ALONE : press ? press.dy : foot * each;
      pull.held = press ? !!pressing : foot > 0;
      // A finger is followed at once. A key turns the wheel over about a third of a second.
      pull.x += (x - pull.x) * (1 - Math.exp(-dt * (press ? 22 : 7)));
      pull.y += (y - pull.y) * (1 - Math.exp(-dt * (press ? 22 : 12)));
      if (ring.hidden) return;
      dot.style.transform = `translate(${(pull.x * RADIUS).toFixed(1)}px, ${(pull.y * RADIUS).toFixed(1)}px)`;
      ring.classList.toggle('over', Math.hypot(pull.x, pull.y) > 1.03);
    },
    dispose() {
      letGo();
      over.abort();
    },
  };
}
