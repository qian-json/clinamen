/**
 * Everything you can take hold of on the board: the knob, the dial and your car. Each has a real control lying over it,
 * for the keyboard and for screen readers. A finger or a mouse works the things themselves.
 */
import { SURFACES, type SurfaceId } from '../../core/sim';
import { el } from '../ui/dom';
import type { Scale } from './model/board';
import type { Model } from './model/model';

type Grip = 'speed' | 'road' | 'car';

export interface Hands {
  readonly element: HTMLElement;
  /** The numbers on the knob changed, or something else set a value. */
  show(speed: number, id: SurfaceId, car: string): void;
  setScale(scale: Scale): void;
  /** Says once that the car can be tapped, the way the map does for its biggest sign. */
  nudge(on: boolean): void;
}

export interface HandsOptions {
  /** On the knob's own scale. */
  onSpeed(value: number): void;
  onRoad(id: SurfaceId): void;
  onCar(): void;
}

const TURN = 4.8;
/** Share of the knob around its middle where turning doesn't count. */
const MIDDLE = 0.3;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export function createHands(model: Model, canvas: HTMLCanvasElement, options: HandsOptions): Hands {
  const speed = el('input', { type: 'range', step: '1', 'aria-label': 'Your speed' });
  const road = el('input', { type: 'range', min: '0', max: `${SURFACES.length - 1}`, step: '1', 'aria-label': 'Road' });
  const car = el('button', { type: 'button' });
  const patches = { speed: el('div', 'table-hand round', speed), road: el('div', 'table-hand round', road), car: el('div', 'table-hand table-car-hand', car) };
  /** Says what's being set, above the finger that hides it. */
  const says = el('div', { class: 'table-says', 'aria-hidden': 'true' });
  const element = el('div', 'table-hands', patches.speed, patches.road, patches.car, says);

  let scale: Scale = { least: 10, most: 75, named: 10, tick: 5, unit: 'mph' };
  let [value, stop] = [30, 0];
  let holding: Grip | null = null;
  let pointer = -1;
  let angle: number | null = null;

  const { board } = model;
  const knobHigh = () => board.knob.y + 2;

  function what(px: number, py: number, finger: boolean): Grip | null {
    const deck = model.under(px, py, knobHigh());
    if (!deck) return null;
    const near = (spot: { x: number; z: number }, x: number, y: number) => Math.abs(deck.x - spot.x) < x && Math.abs(deck.y + spot.z) < y;
    const { sizes } = board;
    if (Math.hypot(deck.x - board.knob.x, deck.y + board.knob.z) < sizes.knob * (finger ? 1.8 : 1.35)) return 'speed';
    if (near(board.car, sizes.car * 0.56, sizes.car * 0.35)) return 'car';
    const [first, last] = [board.stop(0), board.stop(SURFACES.length - 1)];
    if (deck.x > first.x - sizes.apart / 2 && deck.x < last.x + sizes.apart / 2 && -deck.y > first.z - sizes.ring * 1.1 && -deck.y < first.z + sizes.ring * (finger ? 2.2 : 1.9)) return 'road';
    return null;
  }

  /** Where the pointer is around the knob. Null right over its middle, where a hair's breadth would be half a turn. */
  const angleAt = (px: number, py: number): number | null => {
    const spot = model.under(px, py, knobHigh());
    if (!spot) return null;
    const [x, y] = [spot.x - board.knob.x, spot.y + board.knob.z];
    return Math.hypot(x, y) < board.sizes.knob * MIDDLE ? null : Math.atan2(x, y);
  };
  function tell(): void {
    says.textContent = holding === 'road' ? SURFACES[stop].name : `${Math.round(value)} ${scale.unit}`;
    const { x, z, y } = holding === 'road' ? board.stop(stop) : board.knob;
    const at = model.toPage(x, -z, y);
    const half = says.offsetWidth / 2 + 8;
    says.style.transform = `translate(${Math.min(innerWidth - half, Math.max(half, at.x)).toFixed(1)}px, ${(at.y - 74).toFixed(1)}px) translate(-50%, -50%)`;
  }
  function slideTo(px: number, py: number): void {
    const spot = model.under(px, py, board.knob.y + 1);
    if (!spot) return;
    const [first, last] = [board.stop(0).x, board.stop(SURFACES.length - 1).x];
    const at = clamp(((spot.x - first) / (last - first)) * (SURFACES.length - 1), 0, SURFACES.length - 1);
    model.setStop(at);
    pick(Math.round(at));
  }
  function pick(next: number): void {
    if (next === stop) return;
    stop = next;
    options.onRoad(SURFACES[next].id);
  }
  function turnTo(next: number): void {
    const before = Math.round(value);
    value = clamp(next, scale.least, scale.most);
    model.setSpeed(value);
    if (Math.round(value) !== before) options.onSpeed(Math.round(value));
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (pointer >= 0 || event.button !== 0 || model.rising) return;
    const grip = what(event.offsetX, event.offsetY, event.pointerType !== 'mouse');
    if (!grip) return;
    event.preventDefault();
    if (grip === 'car') return;
    holding = grip;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    canvas.style.cursor = 'grabbing';
    if (grip === 'speed') angle = angleAt(event.offsetX, event.offsetY);
    else slideTo(event.offsetX, event.offsetY);
    tell();
    says.classList.toggle('on', event.pointerType !== 'mouse');
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) {
      if (pointer < 0 && event.pointerType === 'mouse') canvas.style.cursor = { speed: 'grab', road: 'pointer', car: 'pointer', none: '' }[what(event.offsetX, event.offsetY, false) ?? 'none'];
      return;
    }
    if (holding === 'road') {
      slideTo(event.offsetX, event.offsetY);
      return tell();
    }
    const now = angleAt(event.offsetX, event.offsetY);
    if (now !== null && angle !== null) turnTo(value + (Math.atan2(Math.sin(now - angle), Math.cos(now - angle)) / TURN) * (scale.most - scale.least));
    angle = now;
    tell();
  });
  const letGo = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    if (holding === 'speed') turnTo(Math.round(value));
    else model.setStop(stop);
    [holding, pointer] = [null, -1];
    says.classList.remove('on');
    canvas.style.cursor = '';
  };
  canvas.addEventListener('pointerup', letGo);
  canvas.addEventListener('pointercancel', letGo);
  // A click, not a press, so the same tap can't land in the sheet that opens.
  canvas.addEventListener('click', (event) => {
    if (!model.rising && what(event.offsetX, event.offsetY, true) === 'car') options.onCar();
  });

  speed.addEventListener('input', () => turnTo(speed.valueAsNumber));
  road.addEventListener('input', () => {
    model.setStop(road.valueAsNumber);
    pick(road.valueAsNumber);
  });
  car.addEventListener('click', options.onCar);

  /** Keep the real controls on top of the things they stand for. */
  model.onDrawn(() => {
    const put = (patch: HTMLElement, spots: [number, number][], high: number, room: number) => {
      const at = spots.map(([x, z]) => model.toPage(x, -z, high));
      const [xs, ys] = [at.map(({ x }) => x), at.map(({ y }) => y)];
      const [x, y] = [Math.min(...xs) - room, Math.min(...ys) - room];
      patch.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      patch.style.width = `${(Math.max(...xs) + room - x).toFixed(1)}px`;
      patch.style.height = `${(Math.max(...ys) + room - y).toFixed(1)}px`;
    };
    if (model.rising) return;
    const { knob, car: own, sizes } = board;
    const round = ({ x, z }: { x: number; z: number }, r: number, deep = r): [number, number][] => [[x - r, z], [x + r, z], [x, z - deep], [x, z + deep]];
    put(patches.speed, round(knob, sizes.knob), knob.y + 1.5, 5);
    // Around the stop that's chosen, not the whole dial.
    const ring = board.stop(stop);
    put(patches.road, round(ring, sizes.ring), ring.y + 0.6, 3);
    put(patches.car, round(own, sizes.car * 0.5, sizes.car * 0.27), own.y + 1.5, 4);
  });

  return {
    element,
    show(next, id, name) {
      if (holding !== 'speed') {
        value = next;
        model.setSpeed(value);
      }
      stop = SURFACES.findIndex((one) => one.id === id);
      if (holding !== 'road') model.setStop(stop);
      speed.value = `${Math.round(next)}`;
      speed.setAttribute('aria-valuetext', `${Math.round(next)} ${scale.unit === 'mph' ? 'miles an hour' : 'kilometers an hour'}`);
      road.value = `${stop}`;
      road.setAttribute('aria-valuetext', SURFACES[stop].name);
      car.setAttribute('aria-label', `Change car and tires: ${name}`);
    },
    nudge(on) {
      patches.car.classList.toggle('nudge', on);
    },
    setScale(next) {
      scale = next;
      model.setScale(scale);
      [speed.min, speed.max] = [`${scale.least}`, `${scale.most}`];
    },
  };
}
