/** The speed knob at the end of the dial, the table's one in small. It sets the fastest they go. The signs on slower roads go by what people drive there. */
import { kmhToMps, mphToMps, mpsToKmh, mpsToMph } from '../../core/sim/units';
import { units } from '../units';
import { el } from './dom';

export interface Knob {
  readonly element: HTMLElement;
  /** Metres a second. */
  value: number;
}

/** The same scales as on the table. */
const SCALES = { us: { least: 10, most: 75, step: 5, unit: 'mph' }, metric: { least: 20, most: 120, step: 10, unit: 'km/h' } } as const;
/** Radians from one end of the scale to the other, as on the table. */
const TURN = 4.8;
/** Share of the knob around its middle where turning doesn't count, and movement in pixels that's still a tap. */
const [MIDDLE, WOBBLE] = [0.22, 5];

export function createKnob(first: number, onTurn: (speed: number) => void, near: () => void): Knob {
  const input = el('input', { type: 'range', 'aria-label': 'Your top speed' });
  const number = el('b');
  const unit = el('span', 'knob-unit');
  const face = el('div', { class: 'knob-face', 'aria-hidden': 'true' }, el('i'), number);
  const element = el('div', 'knob', face, unit, input);
  let mps = first;
  /** Where the knob is while a hand turns it, between two steps too. */
  let turned = 0;
  let angle: number | null = null;
  let last = { x: 0, y: 0 };
  let moved = 0;

  const scale = () => SCALES[units.now];
  const fromScale = (value: number) => (units.now === 'us' ? mphToMps(value) : kmhToMps(value));
  const toScale = () => Math.round((units.now === 'us' ? mpsToMph(mps) : mpsToKmh(mps)));

  function show(): void {
    const { least, most, step, unit: name } = scale();
    Object.assign(input, { min: `${least}`, max: `${most}`, step: `${step}` });
    input.value = `${toScale()}`;
    number.textContent = `${toScale()}`;
    unit.textContent = `max ${name}`;
    // Said in words, as on the table's knob.
    input.setAttribute('aria-valuetext', `${toScale()} ${name === 'mph' ? 'miles an hour' : 'kilometers an hour'}`);
    element.style.setProperty('--turn', `${((angle === null ? toScale() : turned) - (least + most) / 2) / (most - least) * TURN}rad`);
  }
  function turnTo(value: number): void {
    const { least, most, step } = scale();
    turned = Math.min(most, Math.max(least, value));
    const next = Math.round(turned / step) * step;
    const changed = next !== toScale();
    if (changed) mps = fromScale(next);
    show();
    if (changed) onTurn(mps);
  }
  /** Where the pointer is around the knob. Null right over its middle. */
  function angleAt({ clientX, clientY }: PointerEvent): number | null {
    const { left, top, width } = face.getBoundingClientRect();
    const [x, y] = [clientX - left - width / 2, top + width / 2 - clientY];
    return Math.hypot(x, y) < width * MIDDLE ? null : Math.atan2(x, y);
  }

  // The slider is there for the keyboard and for screen readers. Hands turn the knob itself.
  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // Ready for the arrow keys, but a hand needs no frame around it.
    input.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    element.setPointerCapture(event.pointerId);
    [angle, moved, turned, last] = [angleAt(event), 0, toScale(), { x: event.clientX, y: event.clientY }];
    element.classList.add('held');
  });
  element.addEventListener('pointermove', (event) => {
    if (!element.classList.contains('held')) return;
    moved += Math.hypot(event.clientX - last.x, event.clientY - last.y);
    last = { x: event.clientX, y: event.clientY };
    const now = angleAt(event);
    if (now !== null && angle !== null && moved > WOBBLE) turnTo(turned + (Math.atan2(Math.sin(now - angle), Math.cos(now - angle)) / TURN) * (scale().most - scale().least));
    if (now !== null) angle = now;
  });
  const letGo = (event: PointerEvent) => {
    if (!element.classList.contains('held')) return;
    element.classList.remove('held');
    angle = null;
    const { left, width } = face.getBoundingClientRect();
    // A tap on either half is one step that way.
    if (event.type === 'pointerup' && moved <= WOBBLE) turnTo(toScale() + (event.clientX < left + width / 2 ? -1 : 1) * scale().step);
    show();
  };
  element.addEventListener('pointerup', letGo);
  element.addEventListener('pointercancel', letGo);
  input.addEventListener('input', () => turnTo(input.valueAsNumber));
  for (const type of ['pointerenter', 'focusin']) element.addEventListener(type, near);
  units.listeners.add(show);
  show();

  return {
    element,
    get value() {
      return mps;
    },
    set value(next) {
      mps = next;
      show();
    },
  };
}
