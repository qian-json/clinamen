/**
 * Hands on the wheel. Arrow keys or WASD, or press anywhere and pull: sideways steers, down brakes, up is
 * gas. The ring on screen is all the grip the tyres have, and the dot is what you're asking of them. Inside
 * the ring the car does what you say. Pull past it and it slides. The keys stay inside on their own.
 */
import { CAR, G, type Ask, type CarState } from '../../core/sim';

export interface Wheel {
  readonly ask: Ask;
  /** True from the first press or key. Nothing moves before that. */
  readonly touched: boolean;
  start(grip: number): void;
  stop(): void;
  update(dt: number, car: CarState): void;
}

/** Pixels from the middle of the ring to its edge. The same number is in the style sheet. */
const RADIUS = 72;
/** How far past the edge a pull still counts. */
const PAST = 1.35;
/** What a key asks for by itself, and what each gets when steering and braking share the grip. */
const ALONE = 0.95, SHARED = 0.7;
/** A little gas that cancels the drag of the engine, like shifting to neutral. Its tug takes a lot of the grip there is on ice. */
const NEUTRAL = 0.08;

const KEYS: Record<string, 'left' | 'right' | 'gas' | 'brake'> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
};

export function makeWheel(pad: HTMLElement, ring: HTMLElement): Wheel {
  const ask: Ask = { steer: 0, brake: 0, gas: 0 };
  const held = new Set<string>();
  const dot = ring.firstElementChild as HTMLElement;
  let on = false, touched = false, grip = 0.12;
  let press: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  /** What's being asked for, as shares of the grip: to the right, and backwards. */
  const pull = { x: 0, y: 0 };

  const first = () => {
    if (touched) return;
    touched = true;
    ring.classList.add('live');
  };
  const down = (e: PointerEvent) => {
    if (!on || press || e.button > 0) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    pad.setPointerCapture(e.pointerId);
    ring.style.left = `${e.clientX}px`;
    ring.style.top = `${e.clientY}px`;
    first();
  };
  const move = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    const dx = (e.clientX - press.x) / RADIUS, dy = (e.clientY - press.y) / RADIUS, over = Math.max(1, Math.hypot(dx, dy) / PAST);
    press.dx = dx / over;
    press.dy = dy / over;
  };
  const up = (e: PointerEvent) => {
    if (press?.id === e.pointerId) press = null;
  };
  const key = (e: KeyboardEvent) => {
    const does = KEYS[e.code];
    if (!on || !does || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (e.type === 'keydown') {
      held.add(does);
      first();
    } else held.delete(does);
  };
  pad.addEventListener('pointerdown', down);
  pad.addEventListener('pointermove', move);
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  addEventListener('keydown', key);
  addEventListener('keyup', key);
  addEventListener('blur', () => held.clear());

  return {
    ask,
    get touched() { return touched; },
    start(g) {
      on = true;
      pad.hidden = false;
      touched = false;
      press = null;
      held.clear();
      grip = g;
      ask.steer = ask.brake = ask.gas = pull.x = pull.y = 0;
      ring.style.left = ring.style.top = '';
      ring.hidden = false;
      ring.classList.remove('live', 'over');
      dot.style.transform = '';
    },
    stop() {
      on = false;
      press = null;
      pad.hidden = ring.hidden = true;
    },
    update(dt, car) {
      const turn = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
      const foot = (held.has('brake') ? 1 : 0) - (held.has('gas') ? 1 : 0);
      const each = turn && foot > 0 ? SHARED : ALONE;
      const x = press ? press.dx : turn * each, y = press ? press.dy : foot * each;
      // A finger is followed at once. A key turns the wheel over about a third of a second.
      pull.x += (x - pull.x) * (1 - Math.exp(-dt * (press ? 22 : 7)));
      pull.y += (y - pull.y) * (1 - Math.exp(-dt * (press ? 22 : 12)));

      // The most the front wheels can turn at this speed and still bite: enough for the curve, plus the few
      // degrees a tyre slips at its best.
      const most = Math.min(0.45, 0.032 + 0.14 * grip + (CAR.wheelbase * grip * G) / Math.max(9, car.u * car.u));
      ask.steer = -pull.x * most;
      const brake = Math.max(0, pull.y - 0.06) / 0.94;
      ask.brake = Math.min(1, (brake * grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
      const gas = Math.max(0, -pull.y - 0.06) / 0.94;
      ask.gas = gas > 0 ? Math.min(1, (gas * grip * G * CAR.mass) / CAR.driveForce) : NEUTRAL;

      dot.style.transform = `translate(${(pull.x * RADIUS).toFixed(1)}px, ${(pull.y * RADIUS).toFixed(1)}px)`;
      ring.classList.toggle('over', Math.hypot(pull.x, pull.y) > 1.03);
    },
  };
}
