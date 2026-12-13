/**
 * Your hands on the wheel. Press anywhere and pull: sideways steers, down brakes, up is gas. Or the arrow keys,
 * or WASD. The ring is all the grip the tyres have and the dot is how much of it you're asking for. Past the
 * ring, the tyres let go. Keys stay just inside it, because nobody can feel a tyre through a key.
 */
import { CAR, G, type Ask, type CarState } from '../../../core/sim';

export interface Wheel {
  readonly ask: Ask;
  /** True from the first press or key. Nothing moves before that. */
  readonly touched: boolean;
  start(grip: number): void;
  stop(): void;
  update(dt: number, car: CarState): void;
}

/** Pixels from the middle of the ring to its edge. The style sheet has the same number. */
const RADIUS = 64;
const FARTHEST = 1.35;
/** What a key asks for by itself, and what steering and braking each get when both are held. */
const ALONE = 0.94, BOTH = 0.69;
/** Just enough gas to cancel the drag of the engine, like shifting to neutral. On ice that drag eats the grip for steering. */
const NEUTRAL = 0.08;
/** Slower than this, in m/s, the car is let roll to a stop. With the gas on it would creep forever. */
const CRAWL = 1.6;
const KEYS: Record<string, string> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
};

export function makeWheel(pad: HTMLElement, ring: HTMLElement): Wheel {
  const ask: Ask = { steer: 0, brake: 0, gas: 0 }, held = new Set<string>(), dot = ring.firstElementChild as HTMLElement;
  let on = false, touched = false, grip = 0.12, press: { id: number; x: number; y: number } | null = null;
  const goal = { x: 0, y: 0 }, pull = { x: 0, y: 0 };

  pad.addEventListener('pointerdown', (e) => {
    if (!on || press || e.button > 0) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    goal.x = goal.y = 0;
    pad.setPointerCapture(e.pointerId);
    ring.style.left = `${e.clientX}px`;
    ring.style.top = `${e.clientY}px`;
    touched = true;
    ring.classList.add('live');
  });
  pad.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId) return;
    const x = (e.clientX - press.x) / RADIUS, y = (e.clientY - press.y) / RADIUS, over = Math.max(1, Math.hypot(x, y) / FARTHEST);
    goal.x = x / over;
    goal.y = y / over;
  });
  const up = (e: PointerEvent): void => {
    if (press?.id === e.pointerId) press = null;
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  const key = (e: KeyboardEvent): void => {
    const does = KEYS[e.code];
    if (!on || !does || e.metaKey || e.ctrlKey || e.altKey || (e.code === 'Space' && e.target instanceof HTMLButtonElement)) return;
    e.preventDefault();
    if (e.type === 'keyup') {
      held.delete(does);
      return;
    }
    held.add(does);
    touched = true;
    ring.classList.add('live');
  };
  addEventListener('keydown', key);
  addEventListener('keyup', key);
  addEventListener('blur', () => held.clear());

  return {
    ask,
    get touched() { return touched; },
    start(next) {
      on = true;
      touched = false;
      press = null;
      held.clear();
      grip = next;
      ask.steer = ask.brake = ask.gas = pull.x = pull.y = 0;
      pad.hidden = ring.hidden = false;
      ring.style.left = ring.style.top = dot.style.transform = '';
      ring.classList.remove('live', 'over');
    },
    stop() {
      on = false;
      press = null;
      pad.hidden = ring.hidden = true;
    },
    update(dt, { u }) {
      const turn = Number(held.has('right')) - Number(held.has('left')), foot = Number(held.has('brake')) - Number(held.has('gas'));
      const each = turn !== 0 && foot > 0 ? BOTH : ALONE;
      const x = press ? goal.x : turn * each, y = press ? goal.y : foot * each;
      pull.x += (x - pull.x) * (1 - Math.exp(-dt * (press ? 22 : 7)));
      pull.y += (y - pull.y) * (1 - Math.exp(-dt * (press ? 22 : 12)));

      // As far as the front wheels can point and still bite: what the bend asks for, plus the few degrees a tyre slips at its best.
      const most = Math.min(0.45, 0.032 + 0.14 * grip + (CAR.wheelbase * grip * G) / Math.max(9, u * u));
      ask.steer = -pull.x * most;
      const brake = Math.max(0, pull.y - 0.06) / 0.94, gas = Math.max(0, -pull.y - 0.06) / 0.94;
      ask.brake = Math.min(1, (brake * grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
      ask.gas = gas > 0 ? Math.min(1, (gas * grip * G * CAR.mass) / CAR.driveForce) : u < CRAWL ? 0 : NEUTRAL;

      dot.style.transform = `translate(${(pull.x * RADIUS).toFixed(1)}px, ${(pull.y * RADIUS).toFixed(1)}px)`;
      ring.classList.toggle('over', Math.hypot(pull.x, pull.y) > 1.03);
    },
  };
}
