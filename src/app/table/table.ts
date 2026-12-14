/** The middle screen: a curve cut out as a toy, the three things that change the answer, and a sign that is the answer. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import type { OwnCar } from '../../core/cars';
import { toRoad, type RealCurve } from '../../core/road';
import { createSim, kmhToMps, mphToMps, mpsToKmh, mpsToMph, paceFor, roughSlowDown, type Road, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { questionOf, settleRoad, wholeRoad } from '../drive/course';
import { fetchNeighbourhood } from '../drive/neighbourhood';
import { climateAt, type Climate } from '../../core/world/climate';
import { createCredits } from '../ui/credits';
import { button, el, icon } from '../ui/dom';
import { speedNumber, speedUnit, units } from '../units';
import { createHands } from './hands';
import type { Scale } from './model/board';
import type { Around } from './model/around';
import { createModel } from './model/model';
import { reliefAt } from './model/relief';
import { shapeFor, type Shape } from './model/view';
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
/** Something this tall at the bottom of the screen is a keyboard, in pixels. */
const KEYBOARD = 120;
/** Too late only this close to the curve, in metres, is as good as never. */
const NEARLY = 2;
/** Longest to wait for the typeface and the car's shape before showing without them, in ms. */
const PATIENCE = 1500;

/** What grows on a road nobody can place, and what stands around one when the map can't be had. */
const ANYWHERE: Climate = { pines: 0.5, dry: 0, trees: 1 };
const NOTHING: Around = { streets: [], buildings: [], woods: 0.35 };

const within = (time: number, what: Promise<unknown>) => Promise.race([what, new Promise((done) => setTimeout(done, time))]);

export function createTable(options: TableOptions): Table {
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const paper = el('div', 'table-paper');
  const back = button(icon('back'), 'table-back', () => options.onBack(), 'Back to the map');
  const name = el('b');
  const place = el('span');
  const line = el('p', { class: 'table-line', role: 'status' });
  const drive = button('Drive it', 'table-drive', () => options.onDrive(choice()));
  const credit = createCredits('table-credit');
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
    onCar() {
      if (picker.element.open) return picker.close();
      picker.open(state.car, state.tyres);
      choosing(true);
    },
  });
  const sim = createSim();
  const picker = createPicker({
    onCar(car) {
      state.car = car;
      void model.setCar(car);
      changed();
    },
    onTyres(tyres) {
      state.tyres = tyres;
      changed();
    },
    onFinding(on) {
      finding = on;
      makeWay();
      if (on) return;
      // Some phones push the page up to show what's being typed.
      scrollTo(0, 0);
      layOut(true);
    },
  });
  const header = el('header', 'table-top', back, el('h2', '', name, place));
  const say = el('div', 'table-say', line, picker.element, drive);
  /** Lies inside the part of the screen that no notch or home bar covers. */
  const safe = el('div', 'table-safe');
  const element = el('section', { class: 'table', 'aria-label': 'Where to slow down' },
    paper, canvas, header, hands.element, say, credit, safe);
  element.hidden = true;

  /** A keyboard lies over the page without making it smaller. The panel rises to stand on top of it, and the board stays put. */
  let finding = false;
  const seen = window.visualViewport;
  function makeWay(): void {
    const keys = seen && seen.scale < 1.05 ? innerHeight - seen.offsetTop - seen.height : 0;
    const typing = finding && keys > KEYBOARD;
    element.classList.toggle('typing', typing);
    element.style.setProperty('--keys', `${typing ? keys : 0}px`);
    element.style.setProperty('--room', `${typing ? seen!.height : element.clientHeight}px`);
  }
  seen?.addEventListener('resize', makeWay);
  seen?.addEventListener('scroll', makeWay);

  /** The panel takes the button's place under the answer, and the board moves over to make room. */
  function choosing(on: boolean): void {
    element.classList.toggle('choosing', on);
    layOut(true);
  }
  picker.element.addEventListener('close', () => choosing(false));
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !picker.element.open) return;
    event.preventDefault();
    picker.close();
  });

  let state: TableVisit;
  let road: Road | null = null;
  let shape: Shape = 'wide';
  let visit = 0;
  let shown = false;
  let [settle, idle] = [0, 0];
  let looking: AbortController | null = null;

  const choice = (): TableChoice => ({ speed: state.speed, surface: state.surface, car: state.car, tyres: state.tyres });
  const setupFor = (surface: SurfaceId) => questionOf(state.curve, state, surface).setup;

  /** Put an answer on the board and in the line. `full` when it's the considered one. */
  function tell(answer: SlowDown, dry: SlowDown, full: boolean, jump: boolean): void {
    if (!road) return;
    const { start: curve } = road.curve;
    const backOf = ({ start }: SlowDown) => (start === null ? null : Math.max(0, curve - start));
    const sign = backOf(answer);
    // On a winding road the sign can be about a bend that comes first.
    const first = answer.kind === 'slow' ? answer.bend : undefined;
    // On ice the quick answer can be well off about where it's too late, so the red waits for the considered one.
    const late = answer.tooLate === null || (state.surface === 'ice' && !full) ? 0 : curve - answer.tooLate;
    model.setAnswer({
      back: sign, late: late < NEARLY ? 0 : late, dry: state.surface === 'dry' ? null : backOf(dry),
      speed: speedNumber(first?.speed ?? answer.speed), unit: speedUnit(), left: first?.left ?? state.curve.left,
    }, jump);
    const text = lineFor(answer, sign ?? 0, state.speed);
    if (line.textContent !== text) line.textContent = text;
  }

  function answer(jump = false): void {
    if (!road) return;
    clearTimeout(settle);
    clearTimeout(idle);
    const asked = road;
    const rough = [roughSlowDown(road, setupFor(state.surface)), roughSlowDown(road, setupFor('dry'))] as const;
    tell(...rough, false, jump);
    settle = window.setTimeout(async () => {
      const best = await sim.slowDown(asked, setupFor(state.surface));
      const dry = best && (await sim.slowDown(asked, setupFor('dry')));
      if (!best || !dry || asked !== road) return;
      tell(best, dry, true, false);
      idle = window.setTimeout(() => {
        // Nobody could drive this one, so the little car doesn't either.
        if (!shown || best.kind === 'unsure') return;
        const pace = paceFor(asked, setupFor(state.surface), best);
        model.demo({ back: best.start === null ? 0 : asked.curve.start - best.start, pace: (s) => pace(asked.curve.start + s) });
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

  /** Give the board all the room the words leave. With `glide` it moves there. */
  function layOut(glide = false): void {
    const { clientWidth: w, clientHeight: h } = element;
    // Nobody looks at the board while they type, and it would only jump about.
    if (!w || !h || !state || finding) return;
    const next = shapeFor(w, h);
    if (next !== shape && road) {
      shape = next;
      put();
    }
    const top = header.offsetTop + header.offsetHeight;
    const [left, right, bottom] = [safe.offsetLeft / w, (safe.offsetLeft + safe.offsetWidth) / w, (safe.offsetTop + safe.offsetHeight) / h];
    if (shape === 'tall') return model.setFree([left + 0.005, (top + 4) / h, right - 0.005, (say.offsetTop - 8) / h], undefined, glide);
    // The words take the corner the board leaves free: a right bend leaves the left one, and a left bend the right one.
    const side = state.curve.left ? 'right' : 'left';
    const inner = side === 'left' ? say.offsetLeft + say.offsetWidth + 16 : say.offsetLeft - 16;
    model.setFree([left + 0.012, Math.min(0.14, (top + 2) / h), right - 0.012, Math.min(0.985, bottom)], { side, inner: inner / w, top: (say.offsetTop - 12) / h }, glide);
  }
  let around: Around | null = null;
  const put = () => void (road && model.setRoad(road, state.curve.start, shape, !!state.curve.leftHand, around));

  function measure(): void {
    hands.setScale(SCALES[units.now]);
    if (!road) return;
    refresh();
    answer(true);
  }
  const sizes = new ResizeObserver(() => {
    if (element.hidden || finding) return;
    layOut();
    model.resize();
  });
  sizes.observe(element);
  // The panel grows while cars are being found.
  const panel = new ResizeObserver(() => picker.element.open && layOut(true));
  panel.observe(picker.element);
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
      shape = shapeFor(w, h);
      const real = toRoad(next.curve);
      road = null;
      const { at } = next.curve;
      // Two yellow lines are an American thing.
      const middle = !next.curve.leftHand && (!at || at.lon < -30) ? 'yellow' : 'white';
      model.setClimate(at ? climateAt(at.lat, at.lon) : ANYWHERE, middle);
      around = null;
      // The board has words and numbers printed on it, so the typeface has to be here first.
      await Promise.all([within(PATIENCE, document.fonts.load('700 20px "Overpass Variable"')), settleRoad(next.curve)]);
      if (mine !== visit) return;
      road = wholeRoad(next.curve);
      put();
      measure();
      model.setSurface(next.surface, true);
      layOut();
      // The real neighbours take a moment, and may never come. They pop up when they do.
      const high = at ? reliefAt(at).then((relief) => {
        if (!relief || mine !== visit) return;
        model.setHills(relief.hills);
        model.setClimate(climateAt(at.lat, at.lon, relief.altitude), middle);
      }) : Promise.resolve();
      void Promise.all([fetchNeighbourhood(next.curve, real, signal), within(PATIENCE, high)]).then(([found]) => {
        if (signal.aborted) return;
        around = found ? { streets: found.streets, buildings: found.buildings, woods: found.woods } : NOTHING;
        model.setAround(around);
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
      panel.disconnect();
      seen?.removeEventListener('resize', makeWay);
      seen?.removeEventListener('scroll', makeWay);
      units.listeners.delete(measure);
      sim.dispose();
      model.dispose();
      element.remove();
    },
  };
}
