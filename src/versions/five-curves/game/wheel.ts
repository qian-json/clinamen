/**
 * Your hands: arrow keys, a mouse, or a thumb. The car follows its lane by itself for as long as the tyres can, and
 * your hands turn the front wheels on top of that. Let go and it comes back to the middle.
 */
import { G } from '../../../core/sim';

/** How far hands turn the front wheels, in radians, and how long that takes. Faster than this speed, they turn less. */
const TURN = 0.07, TAKES = 0.07, FULL_BELOW = 14;

export function makeWheel(picture: HTMLElement) {
  const keys = new Set<string>();
  let on = false, touched = false, hand = 0, aim = 0, pedal = false, held: number | null = null, startX = 0;
  const names: Record<string, string> = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ' ': 'brake' };
  const keyOf = (e: KeyboardEvent) => names[e.key.length === 1 ? e.key.toLowerCase() : e.key];

  const down = (e: KeyboardEvent) => {
    const key = on && keyOf(e);
    if (!key) return;
    e.preventDefault();
    keys.add(key);
  };
  const up = (e: KeyboardEvent) => void keys.delete(keyOf(e) ?? '');
  const press = (e: PointerEvent) => {
    if (!on) return;
    if (e.pointerType === 'mouse') pedal = true;
    else if (held === null) {
      held = e.pointerId;
      startX = e.clientX;
      picture.setPointerCapture(e.pointerId);
    }
  };
  // A mouse steers by moving, and wherever it comes to rest is straight on. A thumb steers from where it landed.
  const move = (e: PointerEvent) => {
    if (!on) return;
    if (e.pointerType === 'mouse') aim = Math.max(-1, Math.min(1, aim + (e.movementX / picture.clientWidth) * 4));
    else if (e.pointerId === held) aim = Math.max(-1, Math.min(1, (e.clientX - startX) / 80));
  };
  const lift = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') pedal = false;
    else if (e.pointerId === held) {
      held = null;
      aim = 0;
    }
  };
  addEventListener('keydown', down);
  addEventListener('keyup', up);
  addEventListener('blur', () => {
    keys.clear();
    pedal = false;
  });
  picture.addEventListener('pointerdown', press);
  picture.addEventListener('pointermove', move);
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  return {
    get on() { return on; },
    /** They've done something, so nobody needs to be told how any more. */
    get touched() { return touched; },
    get braking() { return on && (pedal || keys.has('brake')); },
    start() {
      on = true;
      touched = pedal = false;
      keys.clear();
      hand = aim = 0;
      held = null;
    },
    stop() { on = false; },
    /** The brake button. */
    brake(pressed: boolean) { pedal = pressed; },
    /**
     * How much the hands add to the front wheels right now, in radians, left positive. Where the road bends the same
     * way the wheels are turned already, so going along with it adds little and only working against it counts in full.
     */
    turn(speed: number, grip: number, bend: number, dt: number): number {
      const key = (keys.has('left') ? 1 : 0) - (keys.has('right') ? 1 : 0);
      let want = on ? key || -aim : 0;
      if (want * bend > 0) want *= 1 - 0.75 * Math.min(1, (speed * speed * Math.abs(bend)) / (0.5 * grip * G));
      hand += (want * TURN * Math.min(1, FULL_BELOW / Math.max(1, speed)) - hand) * (1 - Math.exp(-dt / TAKES));
      if (held === null) aim *= Math.exp(-dt / 0.45);
      if (on && (keys.size || pedal || held !== null)) touched = true;
      return hand;
    },
    /** The hands are turning the wheels on purpose. */
    get steering() { return Math.abs(hand) > 0.02; },
  };
}
export type Wheel = ReturnType<typeof makeWheel>;
