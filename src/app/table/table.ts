/** The middle screen: a curve cut out as a toy, the three things that change the answer, and a sign that is the answer. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import type { OwnCar } from '../../core/cars';
import { CURVE_CREDIT, toRoad, type RealCurve } from '../../core/road';
import { createSim, extendBack, gripOn, kmhToMps, mphToMps, mpsToKmh, mpsToMph, roughSlowDown, type Road, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { approachTo } from '../drive/approach';
import { fetchNeighbourhood } from '../drive/neighbourhood';
import { button, el, icon } from '../ui/dom';
import { speedNumber, speedUnit, units } from '../units';
import { createHands } from './hands';
import type { Scale } from './model/board';
import { createModel } from './model/model';
import { hillsAt } from './model/relief';
import type { Shape } from './model/view';
import { createPicker } from './picker';
import { lineFor } from './words';

export interface TableVisit {
  curve: RealCurve;
  name: string;
  place?: string;
  /** Metres a second. */
  speed: number;
  surface: SurfaceId;
  car: OwnCar;
  tyres: TyreId;
}
export type TableChoice = Pick<TableVisit, 'speed' | 'surface' | 'car' | 'tyres'>;

export interface Table {
  readonly element: HTMLElement;
  /** Puts this curve on the board. Resolves once it can be shown without a stall. */
  prepare(visit: TableVisit): Promise<void>;
  /** The block rises onto the board. `from` is where in the window the curve was on the map, if known. */
  show(from?: { x: number; y: number }): Promise<void>;
  /** It sinks back to where it came from. */
  hide(): Promise<void>;
  dispose(): void;
}

export interface TableOptions {
  onDrive(choice: TableChoice): void;
  onBack(): void;
  onChange(choice: TableChoice): void;
}

const SCALES: Record<'us' | 'metric', Scale> = {
  us: { least: 10, most: 75, named: 10, tick: 5, unit: 'mph' },
  metric: { least: 20, most: 120, named: 20, tick: 10, unit: 'km/h' },
};
/** Quiet after the last change before the real answer is worked out, and before the little car drives it. In ms. */
const [SETTLED, IDLE] = [140, 1100];
/** Straight road added in front, in metres. On bare ice with worn tyres the sign can be more than half a mile back. */
const FARTHER = 1500;
/** Longest to wait for the typeface and the car's shape before showing without them, in ms. */
const PATIENCE = 1500;

const within = (time: number, what: Promise<unknown>) => Promise.race([what, new Promise((done) => setTimeout(done, time))]);

export function createTable(options: TableOptions): Table {
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const paper = el('div', 'table-paper');
  const back = button(icon('back'), 'table-back', () => options.onBack(), 'Back to the map');
  const name = el('b');
  const place = el('span');
  const line = el('p', { class: 'table-line', role: 'status' });
  const drive = button('Drive it', 'table-drive', () => options.onDrive(choice()));
  const credit = el('a', { class: 'table-credit', href: CURVE_CREDIT.url, target: '_blank', rel: 'noopener' }, CURVE_CREDIT.text);
  const say = el('div', 'table-say', line, drive);
  const model = createModel(canvas);
  const hands = createHands(model, canvas, {
    onSpeed(value) {
      state.speed = units.now === 'us' ? mphToMps(value) : kmhToMps(value);
      changed();
    },
    onRoad(id) {
      state.surface = id;
      model.setSurface(id, false);
      changed();
    },
    onCar: () => picker.open(state.car, state.tyres),
  });
  const sim = createSim();
  const picker = createPicker((car) => {
    state.car = car;
    void model.setCar(car);
    changed();
  }, (tyres) => {
    state.tyres = tyres;
    changed();
  });
  const element = el('section', { class: 'table', 'aria-label': 'Where to slow down' },
    paper, canvas, el('header', 'table-top', back, el('h2', '', name, place)), hands.element, say, credit, picker.element);
  element.hidden = true;

  let state: TableVisit;
  let road: Road | null = null;
  let shape: Shape = 'wide';
  let visit = 0;
  let shown = false;
  let [settle, idle] = [0, 0];
  let looking: AbortController | null = null;

  const choice = (): TableChoice => ({ speed: state.speed, surface: state.surface, car: state.car, tyres: state.tyres });
  const setupFor = (surface: SurfaceId) => ({ speed: state.speed, grip: gripOn(surface, state.tyres), car: state.car.spec, surface });

  /** Put an answer on the board and in the line. */
  function tell(answer: SlowDown, dry: SlowDown, jump: boolean): void {
    if (!road) return;
    const { start: curve } = road.curve;
    const backOf = ({ start }: SlowDown) => (start === null ? null : Math.max(0, curve - start));
    const sign = backOf(answer);
    model.setAnswer({ back: sign, dry: state.surface === 'dry' ? null : backOf(dry), speed: speedNumber(Math.max(0, answer.speed - 0.2)), unit: speedUnit() }, jump);
    const text = lineFor(answer, sign ?? 0, state.speed);
    if (line.textContent !== text) line.textContent = text;
  }

  function answer(jump = false): void {
    if (!road) return;
    clearTimeout(settle);
    clearTimeout(idle);
    const asked = road;
    const rough = [roughSlowDown(road, setupFor(state.surface)), roughSlowDown(road, setupFor('dry'))] as const;
    tell(...rough, jump);
    settle = window.setTimeout(async () => {
      const best = await sim.slowDown(asked, setupFor(state.surface));
      const dry = best && (await sim.slowDown(asked, setupFor('dry')));
      if (!best || !dry || asked !== road) return;
      tell(best, dry, false);
      idle = window.setTimeout(() => {
        if (!shown || picker.element.open) return;
        model.demo({ back: best.start === null ? 0 : asked.curve.start - best.start, speed: state.speed, slow: Math.min(state.speed, best.speed) });
      }, IDLE);
    }, SETTLED);
  }

  function refresh(): void {
    hands.show(units.now === 'us' ? mpsToMph(state.speed) : mpsToKmh(state.speed), state.surface, state.car.name);
  }
  function changed(): void {
    refresh();
    answer();
    options.onChange(choice());
  }

  /** Give the board all the room the words leave. */
  function layOut(): void {
    const { clientWidth: w, clientHeight: h } = element;
    if (!w || !h) return;
    const next: Shape = h > w ? 'tall' : 'wide';
    if (next !== shape && road) {
      shape = next;
      put();
    }
    const top = back.offsetTop + back.offsetHeight;
    if (shape === 'tall') return model.setFree([0.005, (top + 4) / h, 0.995, (say.offsetTop - 8) / h]);
    // The words take the corner the board leaves free: a right bend leaves the left one, and a left bend the right one.
    const side = state.curve.left ? 'right' : 'left';
    const inner = side === 'left' ? say.offsetLeft + say.offsetWidth + 16 : say.offsetLeft - 16;
    model.setFree([0.012, Math.min(0.14, (top + 2) / h), 0.988, 0.985], { side, inner: inner / w, top: (say.offsetTop - 12) / h });
  }
  let around: Parameters<typeof model.setRoad>[3] = null;
  const put = () => void (road && model.setRoad(road, shape, !!state.curve.leftHand, around));

  function measure(): void {
    hands.setScale(SCALES[units.now]);
    if (!road) return;
    refresh();
    answer(true);
  }
  const sizes = new ResizeObserver(() => {
    if (element.hidden) return;
    layOut();
    model.resize();
  });
  sizes.observe(element);
  units.listeners.add(measure);
  measure();
  model.onRise((part) => {
    paper.style.opacity = `${Math.min(1, part / 0.55)}`;
    element.classList.toggle('there', part > 0.75);
  });
  let tint = '';
  model.onDrawn(() => {
    const next = `#${model.paper.getHexString()}`;
    if (next !== tint) paper.style.backgroundColor = tint = next;
  });

  return {
    element,
    async prepare(next) {
      const mine = ++visit;
      looking?.abort();
      looking = new AbortController();
      const { signal } = looking;
      const car = state?.car;
      state = { ...next };
      [name.textContent, place.textContent] = [next.name, next.place ?? ''];
      element.hidden = false;
      element.classList.toggle('out', !shown);
      element.classList.toggle('bends-left', next.curve.left);
      const { clientWidth: w, clientHeight: h } = element;
      shape = h > w ? 'tall' : 'wide';
      const real = toRoad(next.curve);
      road = extendBack(approachTo(real), FARTHER);
      around = null;
      // The board has words and numbers printed on it, so the typeface has to be here first.
      await within(PATIENCE, document.fonts.load('700 20px "Overpass Variable"'));
      if (mine !== visit) return;
      put();
      measure();
      model.setSurface(next.surface, true);
      layOut();
      // The real neighbours take a moment, and may never come. They pop up when they do.
      const drawn = road;
      void fetchNeighbourhood(next.curve, real, drawn, signal).then((found) => {
        if (!found || signal.aborted || road !== drawn) return;
        around = { streets: found.streets, buildings: found.buildings, woods: found.woods };
        model.setAround(around);
      });
      if (next.curve.at) void hillsAt(next.curve.at).then((hills) => {
        if (hills !== null && road === drawn) model.setHills(hills);
      });
      if (car?.name !== next.car.name) await within(PATIENCE, model.setCar(next.car));
      if (mine !== visit) return;
      await within(PATIENCE * 2, model.warm());
    },
    async show(from) {
      shown = true;
      element.hidden = false;
      element.classList.remove('out');
      layOut();
      await model.rise(from);
      if (shown) answer();
    },
    async hide() {
      shown = false;
      clearTimeout(idle);
      picker.close();
      await model.sink();
      if (!shown) element.hidden = true;
    },
    dispose() {
      visit++;
      road = null;
      clearTimeout(settle);
      clearTimeout(idle);
      looking?.abort();
      sizes.disconnect();
      units.listeners.delete(measure);
      sim.dispose();
      model.dispose();
      element.remove();
    },
  };
}
