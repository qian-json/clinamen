/** The middle screen: a curve cut out as a toy, the three things that change the answer, and a sign that is the answer. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import type { OwnCar } from '../../core/cars';
import { toRoad, type RealCurve } from '../../core/road';
import { createSim, kmhToMps, mphToMps, mpsToKmh, mpsToMph, paceFor, roughSlowDown, type Road, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { likelyQuestions, questionOf, settleRoad, wholeRoad } from '../drive/course';
import { fetchNeighbourhood } from '../drive/neighbourhood';
import { climateAt, type Climate } from '../../core/world/climate';
import { pacer } from '../../core/pace';
import { createCredits } from '../ui/credits';
import { button, el, icon } from '../ui/dom';
import { speedNumber, speedUnit, units } from '../units';
import { createHands } from './hands';
import { createLine } from './line';
import type { Scale } from './model/board';
import type { Around } from './model/around';
import { madeUpHouses } from './model/homes';
import { modelInSteps } from './model/model';
import { finish, type Work } from '../../core/world/pieces';
import { reliefAt } from './model/relief';
import { shapeFor, type Shape } from './model/view';
import { createPicker } from './picker';
import type { OnRoad, Step } from '../route/lesson';
import { lineFor, plateFor, roadWords } from './words';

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
  /** The drive is being got ready after a press of Watch it, so the button says it heard. */
  starting(on: boolean): void;
  /** Where the curve is among the ones to slow down for on its road. Null hides it. */
  along(on: OnRoad | null): void;
  /** Takes the keyboard: the arrow that brought this curve, if one did, or else the board. */
  focus(): void;
  dispose(): void;
}

export interface TableOptions {
  onDrive(choice: TableChoice): void;
  /** Drive the whole road as you like, from this curve. Without it there's no button for it. */
  onFree?(choice: TableChoice): void;
  onBack(): void;
  onChange(choice: TableChoice): void;
  /** Go to the curve before this one on its road, or after it. */
  onStep?(by: Step): void;
  /** Nobody on this device has tapped the car yet, so the board says it can be. */
  nudge?: boolean;
  /** The car was tapped for the first time. */
  onCarTapped?(): void;
}

const SCALES: Record<'us' | 'metric', Scale> = {
  us: { least: 10, most: 75, named: 10, tick: 5, unit: 'mph' },
  metric: { least: 20, most: 120, named: 20, tick: 10, unit: 'km/h' },
};
/** Quiet after the last change before the real answer is worked out, and before the little car drives it. In ms. */
const [SETTLED, IDLE] = [140, 1100];
/** Something this tall at the bottom of the screen is a keyboard, in pixels. */
const KEYBOARD = 120;
/** Longest to keep the board back for the considered answer, in ms. */
const THINKING = 900;
/** Too late only this close to the curve, in metres, is as good as never. */
const NEARLY = 2;
/** Longest to wait for the typeface and the car's shape before showing without them, in ms. */
const PATIENCE = 1500;

/** What grows on a road nobody can place, and what stands around one when the map can't be had. */
const ANYWHERE: Climate = { pines: 0.5, dry: 0, trees: 1 };
const NOTHING: Around = { streets: [], buildings: [], woods: 0.35 };

const within = (time: number, what: Promise<unknown>) => Promise.race([what, new Promise((done) => setTimeout(done, time))]);

export const createTable = (options: TableOptions): Table => finish(tableInSteps(options));

/** The same, a piece at a time, for a table that's made ahead of time while somebody looks at the map. */
export function* tableInSteps(options: TableOptions): Work<Table> {
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const paper = el('div', 'table-paper');
  const back = button(icon('back'), 'disc table-back', () => options.onBack(), 'Back to the map');
  const name = el('b');
  const place = el('span');
  const line = createLine(() => said && tell({ ...said, jump: false }));
  // The curve plays by itself first. Driving it by hand is one press away there.
  const drive = button('Watch it', 'plate go table-drive', () => {
    // It answers in the same moment, before anything is asked of the drive.
    starting(true);
    options.onDrive(choice());
  });
  const credit = createCredits('table-credit');
  const model = yield* modelInSteps(canvas);
  const hands = createHands(model, canvas, {
    onSpeed(value) {
      state.speed = units.now === 'us' ? mphToMps(value) : kmhToMps(value);
      changed();
    },
    onRoad(id) {
      state.surface = id;
      model.setSurface(id, false);
      changed(0);
    },
    onCar() {
      if (nudging) {
        nudging = false;
        hands.nudge(false);
        options.onCarTapped?.();
      }
      if (picker.element.open) return picker.close();
      picker.open(state.car, state.tyres);
      choosing(true);
    },
  });
  let nudging = !!options.nudge;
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
  // The curves of this road one by one, in the order you'd drive them.
  const step = (by: Step, label: string) => {
    const made = button(icon(by === 'first' ? 'first' : 'back'), `disc table-step${by === 1 ? ' table-onward' : ''}`, () => {
      if (made.getAttribute('aria-disabled') === 'true') return;
      stepped = made;
      options.onStep?.(by);
    }, label);
    return made;
  };
  const [first, before, after] = [step('first', 'First curve on this road'), step(-1, 'Previous curve on this road'), step(1, 'Next curve on this road')];
  const where = el('span', { class: 'table-where', 'aria-live': 'polite' });
  const onRoad = el('div', { class: 'table-road', role: 'group', 'aria-label': 'Curves on this road', hidden: '' }, first, before, where, after);
  /** The arrow that was pressed for the curve on its way, so the keyboard stays on it. */
  let stepped: HTMLButtonElement | null = null;
  const header = el('header', 'table-top', back, el('h2', '', name, place), onRoad);
  const free = options.onFree && button('Free drive', 'plate table-free', () => {
    starting(true);
    options.onFree!(choice());
  });
  const say = el('div', 'table-say', line.element, picker.element, free ? el('div', 'table-go', drive, free) : drive);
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
  // Tabbing out of the panel closes it, as Escape does. Onward, the next stop is Watch it, which comes back with it. A tap elsewhere leaves it open.
  let tabbing = false;
  picker.element.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    tabbing = true;
    setTimeout(() => (tabbing = false));
  });
  picker.element.addEventListener('focusout', (event) => {
    const to = event.relatedTarget as HTMLElement | null;
    if (!tabbing || !to || picker.element.contains(to)) return;
    const onward = !!(picker.element.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING);
    // Once the focus has landed, so the browser doesn't move it again.
    setTimeout(() => {
      picker.close();
      choosing(false);
      (onward ? drive : to).focus();
    });
  });
  function starting(on: boolean): void {
    element.classList.toggle('starting', on);
    drive.setAttribute('aria-busy', `${on}`);
  }

  /** Escape closes what's open on the board before it leaves the board. */
  function escape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || element.hidden || !(picker.element.open || line.open)) return;
    event.preventDefault();
    if (picker.element.open) return picker.close();
    line.close();
    if (said) tell({ ...said, jump: false });
  }
  element.addEventListener('keydown', escape);
  // Also when the focus was left somewhere outside, after a tap on the board itself.
  const outside = (event: KeyboardEvent) => !element.contains(event.target as Node) && escape(event);
  document.addEventListener('keydown', outside);

  let state: TableVisit;
  let road: Road | null = null;
  let shape: Shape = 'wide';
  let visit = 0;
  let shown = false;
  let [settle, idle] = [0, 0];
  let looking: AbortController | null = null;

  const choice = (): TableChoice => ({ speed: state.speed, surface: state.surface, car: state.car, tyres: state.tyres });
  const setupFor = (surface: SurfaceId) => questionOf(state.curve, state, surface).setup;

  interface Told {
    answer: SlowDown;
    dry: SlowDown;
    /** It's the considered one. */
    full: boolean;
    jump: boolean;
  }
  let said: Told | null = null;

  /** Put an answer on the board and in the line. */
  function tell(told: Told): void {
    if (!road) return;
    said = told;
    const { answer, dry, full, jump } = told;
    const { start: curve } = road.curve;
    const backOf = ({ start }: SlowDown) => (start === null ? null : Math.max(0, curve - start));
    const back = backOf(answer);
    const { speed, left, before } = plateFor(answer, state.curve.left);
    const late = answer.tooLate === null ? 0 : curve - answer.tooLate;
    const red = late >= NEARLY;
    const parts = answer.kind === 'slow' ? answer.parts : null;
    line.say(lineFor(answer, { back: back ?? 0, red, dry, speed: state.speed, surface: state.surface }), parts, back ?? 0);
    model.setAnswer({
      // On ice the quick answer can be well off about where it's too late, so the red waits for the considered one.
      back, late: red && (state.surface !== 'ice' || full) ? late : 0, dry: state.surface === 'dry' ? null : backOf(dry),
      speed: speedNumber(speed), unit: speedUnit(), left, before,
      ends: line.open && parts ? { notice: back! - parts.notice, slowing: parts.after + parts.spare, spare: parts.after } : null,
    }, jump);
  }

  /** The considered answers for today and for a dry road, or null when something else was asked since. */
  async function consider(asked: Road): Promise<[SlowDown, SlowDown] | null> {
    const best = await sim.slowDown(asked, setupFor(state.surface));
    const dry = best && (await sim.slowDown(asked, setupFor('dry')));
    return best && dry && asked === road ? [best, dry] : null;
  }

  /** The quick answer right away, and the considered one after `quiet` ms without a change. */
  function answer(jump = false, quiet = SETTLED): void {
    if (!road) return;
    clearTimeout(settle);
    clearTimeout(idle);
    const asked = road;
    tell({ answer: roughSlowDown(road, setupFor(state.surface)), dry: roughSlowDown(road, setupFor('dry')), full: false, jump });
    settle = window.setTimeout(async () => {
      const best = await consider(asked);
      if (best) settled(asked, ...best, false);
    }, quiet);
  }

  function settled(asked: Road, best: SlowDown, dry: SlowDown, jump: boolean): void {
    tell({ answer: best, dry, full: true, jump });
    // The answers the knob and the dial will want next are worked out off the page meanwhile.
    void sim.roughAhead(asked, likelyQuestions(state.curve, state, state.surface));
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      // Nobody could drive this one, so the little car doesn't either.
      if (!shown || best.kind === 'unsure') return;
      const pace = paceFor(asked, setupFor(state.surface), best);
      model.demo({ back: best.start === null ? 0 : asked.curve.start - best.start, pace: (s) => pace(asked.curve.start + s) });
    }, IDLE);
  }

  function refresh(): void {
    hands.show(units.now === 'us' ? mpsToMph(state.speed) : mpsToKmh(state.speed), state.surface, state.car.name);
  }
  function changed(quiet?: number): void {
    refresh();
    answer(false, quiet);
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
    // Words right across the bottom leave no corner, so the board sits in the middle of what's above them.
    if (say.offsetWidth > w * 0.6) return model.setFree([left + 0.012, (top + 4) / h, right - 0.012, (say.offsetTop - 12) / h], undefined, glide);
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
      said = null;
      line.close();
      [name.textContent, place.textContent] = [next.name, next.place ?? ''];
      element.hidden = false;
      element.classList.toggle('out', !shown);
      element.classList.toggle('bends-left', next.curve.left);
      const { clientWidth: w, clientHeight: h } = element;
      shape = shapeFor(w, h);
      road = null;
      // It's often asked in the same moment as something that moves, so it goes a piece at a time, between pictures.
      const pace = pacer();
      await pace();
      if (mine !== visit) return;
      const real = toRoad(next.curve);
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
      await pace();
      if (mine !== visit) return;
      measure();
      model.setSurface(next.surface, true);
      await pace();
      if (mine !== visit) return;
      layOut();
      clearTimeout(settle);
      const [asked, quick] = [road, said];
      const considered = consider(asked).then((best) => {
        // Unless it takes too long, nobody ever sees the quick one.
        if (best && said === quick) settled(asked, ...best, !shown);
      });
      // The real neighbours take a moment, and may never come. They pop up when they do.
      const high = at ? reliefAt(at).then((relief) => {
        if (!relief || mine !== visit) return;
        model.setHills(relief.hills);
        model.setClimate(climateAt(at.lat, at.lon, relief.altitude), middle);
      }) : Promise.resolve();
      void Promise.all([fetchNeighbourhood(next.curve, real, signal), within(PATIENCE, high)]).then(async ([found]) => {
        const made = found && (await madeUpHouses(next.curve, found));
        if (signal.aborted) return;
        around = made ? { streets: found.streets, buildings: [...found.buildings, ...made], woods: found.woods } : NOTHING;
        model.setAround(around);
      });
      if (car?.name !== next.car.name) await within(PATIENCE, model.setCar(next.car));
      if (mine !== visit) return;
      await Promise.all([within(PATIENCE * 2, model.warm()), within(THINKING, considered)]);
    },
    async show(from) {
      shown = true;
      hands.nudge(nudging);
      element.hidden = false;
      element.classList.remove('out');
      layOut();
      await model.rise(from);
      if (!shown || !road) return;
      // The little car waits until it's all there.
      if (said?.full) settled(road, said.answer, said.dry, false);
      else answer();
    },
    starting,
    along(on) {
      onRoad.hidden = !on || !options.onStep;
      if (!on) return;
      const text = roadWords(on);
      if (where.textContent !== text) where.textContent = text;
      // From one that needs nothing itself (at 0), there's still a first one to go back to.
      first.setAttribute('aria-disabled', `${on.at === 1}`);
      before.setAttribute('aria-disabled', `${on.at === 1}`);
      after.setAttribute('aria-disabled', `${on.at === on.of}`);
    },
    focus() {
      const to = stepped && !onRoad.hidden && stepped.getAttribute('aria-disabled') !== 'true' ? stepped : element;
      stepped = null;
      to.focus({ preventScroll: true });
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
      document.removeEventListener('keydown', outside);
      sim.dispose();
      model.dispose();
      element.remove();
    },
  };
}
