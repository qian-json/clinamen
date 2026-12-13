/** Taking the wheel: keys, mouse or thumbs, turned into what the car is asked to do. */
import { G, type Ask, type Road } from '../../../core/sim';
import { el } from '../ui/dom';

export interface Wheel {
  readonly element: HTMLElement;
  /** What the driver is asking for right now. `speed` is the car's, in m/s. */
  read(dt: number, speed: number, ask: Ask): void;
  /** True while the driver is on the brake. */
  readonly braking: boolean;
  /** True while the driver asks for more speed. */
  readonly going: boolean;
  start(road: Road): void;
  stop(): void;
}

/** How fast keys turn the wheel and let it come back, in full turns a second. */
const TURN = 1.9;
const BACK = 2.6;
const BRAKE = 0.35;

export function createWheel(canvas: HTMLElement): Wheel {
  const rim = el('div', { class: 'wheel-rim', 'aria-hidden': 'true' }, el('i'));
  const pad = el('div', { class: 'wheel-pad', 'aria-label': 'Slide here to steer' }, rim);
  const brake = el('button', { class: 'pedal', type: 'button' }, 'Brake');
  const gas = el('button', { class: 'pedal gas', type: 'button' }, 'Gas');
  const element = el('div', 'wheel', pad, gas, brake);
  const keys = new Set<string>();
  let hand = 0;
  let wanted = 0;
  let mouse: number | null = null;
  let pressed = false;
  /** The pedals a finger is on. */
  const down = new Set<HTMLElement>();
  let grab: { id: number; x: number } | null = null;
  let tightest = 0.02;
  let on: AbortController | null = null;

  return {
    element,
    get braking() {
      return pressed || down.has(brake) || keys.has('ArrowDown') || keys.has('s') || keys.has(' ');
    },
    get going() {
      return down.has(gas) || keys.has('ArrowUp') || keys.has('w');
    },
    read(dt, speed, ask) {
      const left = keys.has('ArrowLeft') || keys.has('a');
      const right = keys.has('ArrowRight') || keys.has('d');
      if (left || right) {
        mouse = null;
        const way = Number(left) - Number(right);
        // Turning back through the middle goes faster, so catching the car feels quick.
        const rate = way * hand < 0 ? BACK + TURN : TURN;
        hand += way * rate * dt;
      } else if (grab || mouse !== null) {
        hand += (wanted - hand) * Math.min(1, dt * 14);
      } else {
        hand -= Math.sign(hand) * Math.min(Math.abs(hand), BACK * dt);
      }
      hand = Math.max(-1, Math.min(1, hand));
      // A full turn of the hands is more than the curve needs at this speed, but never wild.
      const most = Math.max(2.7 * tightest * 2.4, Math.min(0.5, (2.7 * 0.5 * G) / Math.max(speed, 4) ** 2));
      ask.steer = Math.sign(hand) * Math.abs(hand) ** 1.25 * most;
      ask.brake = this.braking ? BRAKE : 0;
      ask.gas = this.braking ? 0 : ask.gas;
      rim.style.transform = `rotate(${(-hand * 115).toFixed(1)}deg)`;
    },
    start(road) {
      this.stop();
      [hand, wanted, mouse, pressed, grab] = [0, 0, null, false, null];
      tightest = 1 / road.curve.radius;
      on = new AbortController();
      const { signal } = on;
      const named = (event: KeyboardEvent) => (event.key.length === 1 ? event.key.toLowerCase() : event.key);
      window.addEventListener('keydown', (event) => {
        const key = named(event);
        if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'a', 'd', 's', 'w', ' '].includes(key) || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        keys.add(key);
      }, { signal });
      window.addEventListener('keyup', (event) => keys.delete(named(event)), { signal });
      window.addEventListener('blur', () => keys.clear(), { signal });

      // A mouse steers by where it is across the page. Holding the button brakes.
      canvas.addEventListener('pointermove', (event) => {
        if (event.pointerType !== 'mouse') return;
        mouse = event.clientX;
        wanted = Math.max(-1, Math.min(1, (innerWidth / 2 - mouse) / (innerWidth * 0.32)));
      }, { signal });
      canvas.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse') pressed = true;
      }, { signal });
      window.addEventListener('pointerup', (event) => {
        if (event.pointerType === 'mouse') pressed = false;
      }, { signal });

      pad.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        pad.setPointerCapture(event.pointerId);
        grab = { id: event.pointerId, x: event.clientX };
        wanted = 0;
      }, { signal });
      pad.addEventListener('pointermove', (event) => {
        if (grab?.id === event.pointerId) wanted = Math.max(-1, Math.min(1, (grab.x - event.clientX) / 85));
      }, { signal });
      const drop = (event: PointerEvent) => {
        if (grab?.id === event.pointerId) [grab, wanted] = [null, 0];
      };
      pad.addEventListener('pointerup', drop, { signal });
      pad.addEventListener('pointercancel', drop, { signal });

      for (const pedal of [brake, gas]) {
        pedal.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          pedal.setPointerCapture(event.pointerId);
          down.add(pedal);
        }, { signal });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pedal.addEventListener(type, () => down.delete(pedal), { signal });
      }
    },
    stop() {
      on?.abort();
      on = null;
      keys.clear();
      down.clear();
    },
  };
}
