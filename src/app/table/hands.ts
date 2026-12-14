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
  /** Where the car is in the window. */
  car(): { x: number; y: number };
  /** The numbers on the knob changed, or something else set a value. */
  show(speed: number, id: SurfaceId, car: string): void;
  setScale(scale: Scale): void;
}

export interface HandsOptions {
  /** On the knob's own scale. */
  onSpeed(value: number): void;
  onRoad(id: SurfaceId): void;
  onCar(): void;
}

const TURN = 4.8;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export function createHands(model: Model, canvas: HTMLCanvasElement, options: HandsOptions): Hands {
  const speed = el('input', { type: 'range', step: '1', 'aria-label': 'Speed' });
  const road = el('input', { type: 'range', min: '0', max: `${SURFACES.length - 1}`, step: '1', 'aria-label': 'Road' });
  const car = el('button', { type: 'button' });
  const patches = { speed: el('div', 'table-hand round', speed), road: el('div', 'table-hand round', road), car: el('div', 'table-hand', car) };
  const element = el('div', 'table-hands', patches.speed, patches.road, patches.car);

  let scale: Scale = { least: 10, most: 75, named: 10, tick: 5, unit: 'mph' };
  let [value, stop] = [30, 0];
  let holding: Grip | null = null;
  let pointer = -1;
  let angle = 0;

  const { board } = model;
  const knobHigh = () => board.knob.y + 2;

  function what(px: number, py: number, finger: boolean): Grip | null {
    const deck = model.under(px, py, knobHigh());
    if (!deck) return null;
    const near = (spot: { x: number; z: number }, x: number, y: number) => Math.abs(deck.x - spot.x) < x && Math.abs(deck.y + spot.z) < y;
    if (Math.hypot(deck.x - board.knob.x, deck.y + board.knob.z) < (finger ? 7.5 : 5.5)) return 'speed';
    if (near(board.car, 9.5, 6)) return 'car';
    const [first, last] = [board.stop(0), board.stop(SURFACES.length - 1)];
    if (deck.x > first.x - 6.5 && deck.x < last.x + 6.5 && -deck.y > first.z - 6 && -deck.y < first.z + 9) return 'road';
    return null;
  }

  const angleAt = (px: number, py: number): number => {
    const spot = model.under(px, py, knobHigh());
    return spot ? Math.atan2(spot.x - board.knob.x, spot.y + board.knob.z) : 0;
  };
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
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) {
      if (pointer < 0 && event.pointerType === 'mouse') canvas.style.cursor = { speed: 'grab', road: 'pointer', car: 'pointer', none: '' }[what(event.offsetX, event.offsetY, false) ?? 'none'];
      return;
    }
    if (holding === 'road') return slideTo(event.offsetX, event.offsetY);
    const now = angleAt(event.offsetX, event.offsetY);
    const turned = Math.atan2(Math.sin(now - angle), Math.cos(now - angle));
    angle = now;
    turnTo(value + (turned / TURN) * (scale.most - scale.least));
  });
  const letGo = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    if (holding === 'speed') turnTo(Math.round(value));
    else model.setStop(stop);
    [holding, pointer] = [null, -1];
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

  const middle = () => model.toPage(board.car.x, -board.car.z, board.car.y + 2);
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
    const { knob } = board;
    put(patches.speed, [[knob.x - 4.4, knob.z], [knob.x + 4.4, knob.z], [knob.x, knob.z - 4.4], [knob.x, knob.z + 4.4]], knob.y + 1.5, 4);
    // Around the stop that's chosen, not the whole dial.
    const ring = board.stop(stop);
    const r = board.ring;
    put(patches.road, [[ring.x - r, ring.z], [ring.x + r, ring.z], [ring.x, ring.z - r], [ring.x, ring.z + r]], ring.y + 0.6, 3);
    put(patches.car, [[board.car.x - 8, board.car.z], [board.car.x + 8, board.car.z], [board.car.x, board.car.z - 4], [board.car.x, board.car.z + 4]], board.car.y + 1.5, 4);
  });

  return {
    element,
    car: middle,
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
      car.setAttribute('aria-label', `Your car: ${name}. Change it.`);
    },
    setScale(next) {
      scale = next;
      model.setScale(scale);
      [speed.min, speed.max] = [`${scale.least}`, `${scale.most}`];
    },
  };
}
