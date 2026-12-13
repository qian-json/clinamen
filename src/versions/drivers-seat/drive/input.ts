import type { Controls } from './hands';

/**
 * Turns a mouse, a thumb, keys or a tilted phone into steering and pedals. All of them ease towards
 * where they're asked to be, because a wheel has weight.
 */
export interface Input {
  /** Move on by one picture. Writes into the controls. */
  update(dt: number, live: boolean): void;
  /** Brake from a button on the page. */
  pedal(down: boolean): void;
  /** Turns steering by tilting on or off. Must be called from a tap. Gives whether it's on now, which a phone can refuse. */
  tilt(): Promise<boolean>;
  /** True while anything is asking the car to brake. */
  readonly braking: boolean;
}

/** Pointer travel that means full steering: a share of the picture's width for a mouse, pixels for a thumb. */
const MOUSE = 0.24, THUMB = 92;
/** Things on the page that use a press for themselves. */
const BUSY = 'button, input, a, dialog, [role=slider]', FIELDS = 'input, dialog, [role=slider]';

/** `glass` is the part of the page a thumb steers on. A mouse steers anywhere. */
export function listen(glass: HTMLElement, controls: Controls, onTouched: () => void): Input {
  const keys = new Set<string>();
  let mouse: { middle: number; x: number } | null = null, mouseDown = false, pedalDown = false, wasLive = false;
  let thumb: { id: number; middle: number; x: number } | null = null, tilted: number | null = null, stopTilting: (() => void) | null = null;

  const left = () => keys.has('ArrowLeft') || keys.has('a'), right = () => keys.has('ArrowRight') || keys.has('d');
  const down = () => keys.has('ArrowDown') || keys.has('s') || keys.has(' '), up = () => keys.has('ArrowUp') || keys.has('w');
  const braking = () => mouseDown || pedalDown || down();

  /**
   * Straight ahead is wherever the hand was when it started, so nobody gets thrown off the road for having
   * their pointer over a button. Going past full lock takes the middle along, so coming back works at once.
   */
  const steerFrom = (hand: { middle: number; x: number }, full: number) => {
    const by = hand.middle - hand.x, over = Math.abs(by) - full;
    if (over > 0) hand.middle -= Math.sign(by) * over;
    return Math.sign(by) * Math.min(1, Math.abs(by) / full) ** 1.35;
  };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      mouse ??= { middle: e.clientX, x: e.clientX };
      mouse.x = e.clientX;
      if (Math.abs(mouse.x - mouse.middle) > 6) onTouched();
    } else if (thumb?.id === e.pointerId) {
      thumb.x = e.clientX;
      onTouched();
    }
  });
  document.documentElement.addEventListener('pointerleave', () => { mouse = null; });
  window.addEventListener('pointerdown', (e) => {
    if (e.target instanceof Element && e.target.closest(BUSY)) return;
    if (e.pointerType === 'mouse') mouseDown = e.button === 0;
    else if (e.target !== glass) return;
    else if (!thumb) thumb = { id: e.pointerId, middle: e.clientX, x: e.clientX };
    else pedalDown = true;
    onTouched();
  });
  const lift = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') mouseDown = false;
    else if (thumb?.id === e.pointerId) thumb = null;
    else pedalDown = false;
  };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);

  const name = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  const DRIVES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', ' ']);
  window.addEventListener('keydown', (e) => {
    if (!DRIVES.has(name(e)) || e.metaKey || e.ctrlKey || e.altKey) return;
    // Keys typed into a field or used on a control on the dash are not for the car.
    if (e.target instanceof Element && e.target.closest(e.key === ' ' ? BUSY : FIELDS)) return;
    e.preventDefault();
    keys.add(name(e));
    onTouched();
  });
  window.addEventListener('keyup', (e) => keys.delete(name(e)));
  window.addEventListener('blur', () => { keys.clear(); mouseDown = pedalDown = false; thumb = mouse = null; });

  return {
    get braking() { return braking(); },
    update(dt, live) {
      // Every drive starts with the wheel straight, wherever the mouse is.
      if (live && !wasLive && mouse) mouse.middle = mouse.x;
      wasLive = live;
      const byKey = (left() ? 1 : 0) - (right() ? 1 : 0);
      const goal = !live ? 0 : byKey || (thumb ? steerFrom(thumb, THUMB) : tilted ?? (mouse ? steerFrom(mouse, innerWidth * MOUSE) : 0));
      controls.steer += (goal - controls.steer) * (1 - Math.exp(-13 * dt));
      const foot = live && braking() ? 1 : 0;
      controls.brake += Math.max(-8 * dt, Math.min(6 * dt, foot - controls.brake));
      controls.gas = live && !foot && up() ? 1 : 0;
      if (foot) controls.cruise = null;
    },
    pedal(down_) {
      pedalDown = down_;
      if (down_) onTouched();
    },
    async tilt() {
      if (stopTilting) {
        stopTilting();
        stopTilting = tilted = null;
        return false;
      }
      const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
      if (ask && (await ask.call(DeviceOrientationEvent).catch(() => 'denied')) !== 'granted') return false;
      // How they hold it now is straight ahead.
      let level: number | null = null;
      const lean = (e: DeviceOrientationEvent) => {
        const turned = screen.orientation?.angle ?? 0;
        const now = turned === 90 ? -(e.beta ?? 0) : turned === 270 ? (e.beta ?? 0) : -(e.gamma ?? 0), by = now - (level ??= now);
        tilted = Math.sign(by) * Math.min(1, Math.abs(by) / 26) ** 1.35;
        if (Math.abs(tilted) > 0.15) onTouched();
      };
      window.addEventListener('deviceorientation', lean);
      stopTilting = () => window.removeEventListener('deviceorientation', lean);
      return true;
    },
  };
}
