/** The last screen: your road, your car, and the sign that says where to slow down. Make the curve, or see where it was already too late. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import { CURVE_CREDIT, toRoad } from '../../core/road';
import { createSim, driveSeconds, F, gripOn, roughSlowDown, STRIDE, type Drive as Film, type SlowDown } from '../../core/sim';
import type { TableVisit } from '../table/table';
import { button, el, icon } from '../ui/dom';
import { createControl } from './control';
import { courseOn, speedFor, wholeRoad, type Course } from './course';
import { lineFor, type Ending } from './endings';
import { fetchLand } from './hills';
import { createHint } from './hint';
import { fetchNeighbourhood } from './neighbourhood';
import { momentOf, pointOn } from './path';
import { createPlace, type Place } from './place';
import { startRide, type Ride } from './ride';
import { aftermath, arriving, behind, lifted, makeGlider, overPaint, type Frame, type Glider } from './shots';
import { createSpeed } from './speed';

/** `slow` is the table's answer for this visit. Without it the same question is asked again here. */
export type DriveVisit = TableVisit & { slow?: SlowDown };

export interface Drive {
  readonly element: HTMLElement;
  /** Builds this curve's road. Resolves once it can be shown without a stall. */
  prepare(visit: DriveVisit): Promise<void>;
  /** Fades in with the car already rolling. */
  show(): Promise<void>;
  hide(): Promise<void>;
  dispose(): void;
}

export interface DriveOptions {
  onBack(): void;
  /** What "Next curve" does, or null when there isn't one. */
  next(): (() => void) | null;
}

/** Longest to wait for the neighbours and the hills, and for the car's shape, before going without, in ms. */
const PATIENCE = { around: 2500, car: 1500 } as const;
const FADE = 320;
/** Seconds of sliding after the car is out of its lane, and then of nothing, before time turns around. */
const SLIDE = 1.5, STUNNED = 0.45;
/** Seconds to paint the line once everything stands still, and until the buttons come. */
const PAINTING = 1.1, READ = 0.75;
/** Metres between the car's nose and the words. */
const GAP = 1.4;
/** Seconds the car drives on once it's round the curve, and the last part of it, where time slows to a stop. */
const ONWARD = 3.4, SETTLING = 1.6;

const within = <T>(time: number, what: Promise<T>): Promise<T | null> => Promise.race([what, new Promise<null>((done) => setTimeout(() => done(null), time))]);
const smooth = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

/** What is going on. Everything but `drive` runs by itself. */
type Act =
  | { name: 'rest' }
  | { name: 'drive' }
  | { name: 'onward'; passed: number }
  | { name: 'slide'; passed: number; film: Film | null; answer: Promise<number> | null }
  | { name: 'rewind'; film: Film; from: number; to: number; passed: number; seconds: number }
  | { name: 'paint'; s: number; passed: number };

export function createDrive(options: DriveOptions): Drive {
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const pad = el('div', { class: 'drive-pad', hidden: '' }), ring = el('div', { class: 'drive-ring', hidden: '' }, el('i'));
  const back = button(icon('back'), 'drive-back', () => options.onBack(), 'Back to the table');
  const speed = createSpeed(), hint = createHint();
  const line = el('p', { class: 'drive-line', role: 'status' }), buttons = el('div', 'drive-buttons');
  const credit = el('a', { class: 'drive-credit', href: CURVE_CREDIT.url, target: '_blank', rel: 'noopener' }, CURVE_CREDIT.text);
  const element = el('section', { class: 'drive out', 'aria-label': 'Drive it' },
    canvas, pad, ring, hint.element, back, speed.element, el('div', 'drive-end', line, buttons), credit);
  element.hidden = true;

  const sim = createSim();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const frame: Frame = { tall: false };
  const control = createControl(pad, ring, () => {
    hint.hide();
    ride?.take();
    lesson = false;
  });

  let place: Place | null = null, glider: Glider | null = null;
  let course: Course | null = null, ride: Ride | null = null;
  let act: Act = { name: 'rest' };
  let showing = false, visit = 0, looking: AbortController | null = null;
  /** This drive is the one that shows how it's done. */
  let lesson = false;

  // ---- one drive, from rolling up to the sign to its end ----
  function roll(show: boolean): void {
    if (!place || !glider || !course) return;
    lesson = show;
    ride = startRide(course, show);
    say(null);
    place.stage.freeze(true);
    place.stage.setDrive(null);
    place.stage.cutAfter(-1);
    place.late(null);
    place.tint(1);
    place.show(ride.state);
    place.stage.view.settle();
    glider.cut(calm.matches ? behind(frame) : arriving(frame));
    if (!calm.matches) glider.glide(behind(frame), 2.1);
    speed.read(ride.state.u, Infinity);
    element.dataset.act = 'drive';
    act = { name: 'drive' };
    control.start();
    if (show) hint.hide();
    else hint.show();
    place.stage.redraw();
  }

  function driving(dt: number): void {
    control.update(dt);
    ride!.move(control.pull, dt);
    follow();
    if (ride!.outcome === 'driving') return;
    control.stop();
    hint.hide();
    if (ride!.outcome === 'lost') return slideOff();
    if (ride!.outcome === 'stopped') return end('stopped');
    act = { name: 'onward', passed: 0 };
    if (!calm.matches) glider!.glide(lifted(frame), 2.4);
    end(lesson ? 'shown' : 'made');
  }

  /** The car and its marks where the ride is now. */
  function follow(): void {
    const { state } = ride!;
    place!.stage.addMoment(state);
    place!.show(state);
    speed.read(Math.hypot(state.u, state.v), state.s > course!.slow.start! ? speedFor(course!, state.s) : Infinity);
  }

  // ---- off the road, and back to where it was too late ----
  function slideOff(): void {
    const { road, setup } = course!, film = ride!.record();
    element.dataset.act = 'slide';
    const answer = film.leftLaneAt === null ? null : sim.lastChance(road, film, setup).then((found) => {
      // From `hopelessFrom` on it's proven that nobody could have stayed on the road, so that's the spot where the words are true.
      const t = found && (found.hopelessFrom ?? found.t);
      return t ?? passing(film, course!.slow.tooLate ?? 0);
    });
    act = { name: 'slide', passed: 0, film: null, answer };
    const out = momentOf(film, film.leftLaneAt ?? driveSeconds(film));
    const spot = { x: out.x, y: out.y, h: place!.stage.heightAt(out.x, out.y, out.s), heading: pointOn(road, out.s).psi };
    if (!calm.matches) glider!.glide(aftermath(spot, frame), 1.7);
  }

  function sliding(now: Extract<Act, { name: 'slide' }>, dt: number): void {
    now.passed += dt;
    const still = now.passed > SLIDE || ride!.over;
    // The last bit goes slower and slower, until it hangs there.
    if (!still) {
      ride!.move(control.pull, dt, Math.min(1, 0.12 + (SLIDE - now.passed) / 0.5));
      follow();
      return;
    }
    if (now.film) return;
    const film = (now.film = ride!.record()), mine = act;
    if (!now.answer) return end(film.leftLaneAt === null ? 'spun' : 'off');
    void Promise.all([within(6000, now.answer), new Promise((done) => setTimeout(done, STUNNED * 1000))]).then(([t]) => {
      if (act !== mine) return;
      const from = driveSeconds(film), to = Math.max(0, Math.min(from, t ?? passing(film, course!.slow.tooLate ?? 0)));
      const seconds = calm.matches ? 0.01 : Math.min(3.6, 1.5 + (from - to) * 0.26);
      act = { name: 'rewind', film, from, to, passed: 0, seconds };
      element.dataset.act = 'rewind';
      const shot = overPaint(frame, place!.car.measures.nose);
      if (calm.matches) glider!.cut(shot);
      else glider!.glide(shot, seconds + 0.2, true);
      place!.stage.redraw();
    });
  }

  function rewinding(now: Extract<Act, { name: 'rewind' }>, dt: number): void {
    now.passed += dt;
    const part = Math.min(1, now.passed / now.seconds);
    const moment = momentOf(now.film, now.from + (now.to - now.from) * smooth(part));
    place!.show(moment);
    place!.tint(1 - part);
    speed.read(Math.hypot(moment.u, moment.v), speedFor(course!, moment.s));
    if (part < 1) return;
    act = { name: 'paint', s: moment.s + place!.car.measures.nose + GAP, passed: 0 };
    element.dataset.act = 'late';
  }

  function painting(now: Extract<Act, { name: 'paint' }>, dt: number): boolean {
    const before = now.passed;
    now.passed += dt;
    place!.late(now.s, calm.matches ? 1 : Math.min(1, now.passed / PAINTING));
    if (before < READ && now.passed >= READ) end('crashed');
    return now.passed < PAINTING;
  }

  /** The car drives on by itself, and then time runs out softly. */
  function onward(now: Extract<Act, { name: 'onward' }>, dt: number): boolean {
    now.passed += dt;
    const left = ONWARD - now.passed, wide = Math.abs(ride!.state.n) > 1.2;
    if (left <= 0 || ride!.over || wide) {
      // Only the weather goes on.
      place!.stage.freeze(false);
      return false;
    }
    ride!.move(control.pull, dt, Math.min(1, left / SETTLING));
    follow();
    return true;
  }

  // ---- the words at the end ----
  function end(ending: Ending): void {
    const { entry, state } = ride!, { slow, road } = course!, next = options.next();
    const made = ending === 'made' || ending === 'shown';
    if (!made && ending !== 'crashed') act = { name: 'rest' };
    element.dataset.act = made ? 'made' : ending === 'crashed' ? 'late' : 'ended';

    const choices: [string, () => void][] = [[ending === 'shown' ? 'Your turn' : 'Again', () => roll(false)]];
    if (made && next) choices.push(['Next curve', next]);
    if (!made && slow.kind === 'slow') choices.push(['Show me', () => roll(true)]);
    // Once you've made it, going on comes first.
    if (ending === 'made') choices.reverse();
    say(lineFor(ending, entry ?? state.u, slow.speed, state.s < road.curve.start), ...choices.map(([name, go], i) => button(name, i ? 'drive-quiet' : 'drive-main', go)));
  }

  function say(text: string | null, ...choices: HTMLElement[]): void {
    line.textContent = text ?? '';
    buttons.replaceChildren(...choices);
    const [first] = choices;
    // Once it has come up, and not in the middle of a picture.
    if (first) void control.released().then(() => setTimeout(() => first.isConnected && showing && first.focus({ preventScroll: true }), 350));
  }

  function step(dt: number): boolean {
    if (!showing || !ride || act.name === 'rest') return false;
    if (act.name === 'drive') driving(dt);
    else if (act.name === 'slide') sliding(act, dt);
    else if (act.name === 'rewind') rewinding(act, dt);
    else if (!(act.name === 'paint' ? painting(act, dt) : onward(act, dt))) act = { name: 'rest' };
    return true;
  }

  const sizes = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = element;
    if (w && h) frame.tall = h > w;
  });
  sizes.observe(element);

  function stop(): void {
    act = { name: 'rest' };
    ride = null;
    place?.stage.freeze(true);
    control.stop();
    hint.hide();
    say(null);
  }

  return {
    element,
    async prepare(next) {
      const mine = ++visit;
      looking?.abort();
      const { signal } = (looking = new AbortController());
      stop();
      showing = false;
      // It gets ready out of sight, at its real size.
      element.classList.add('out');
      element.hidden = false;
      frame.tall = element.clientHeight > element.clientWidth;
      const { curve, car, surface } = next;
      const setup = { speed: next.speed, grip: gripOn(surface, next.tyres), car: car.spec, surface };
      const whole = wholeRoad(curve), at = curve.at;
      if (!place) {
        place = createPlace(canvas, car);
        glider = makeGlider(place.stage.view);
        place.stage.onFrame(step);
      }
      const [slow, neighbours, land] = await Promise.all([
        next.slow ?? sim.slowDown(whole, setup),
        within(PATIENCE.around, fetchNeighbourhood(curve, toRoad(curve), whole, signal)),
        at ? within(PATIENCE.around, fetchLand(at)) : null,
        within(PATIENCE.car, place.setCar(car)),
        within(PATIENCE.car, document.fonts.load('850 100px "Overpass Variable"')),
      ]);
      if (mine !== visit) return;
      const planned = courseOn(whole, setup, slow ?? roughSlowDown(whole, setup));
      const seed = [...(curve.id ?? next.name)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
      if (!(await place.load(planned, surface, { neighbours, land, at }, seed)) || mine !== visit) return;
      course = planned;
      // The words too: setting them for the first time takes the browser longer than one picture lasts.
      say('Made it.', button('Again', 'drive-main', () => {}), button('Show me', 'drive-quiet', () => {}));
      await rehearse(place, planned);
      say(null);
    },
    async show() {
      if (!course) return;
      showing = true;
      element.hidden = false;
      roll(false);
      element.classList.remove('out');
      await new Promise((done) => setTimeout(done, FADE));
    },
    async hide() {
      showing = false;
      const mine = ++visit;
      looking?.abort();
      element.classList.add('out');
      await new Promise((done) => setTimeout(done, FADE));
      // Somebody may have asked for another curve meanwhile.
      if (showing || mine !== visit) return;
      stop();
      place?.clear();
      course = null;
      element.hidden = true;
    },
    dispose() {
      visit++;
      showing = false;
      looking?.abort();
      stop();
      sizes.disconnect();
      control.dispose();
      sim.dispose();
      place?.dispose();
      place = glider = course = null;
      element.remove();
    },
  };
}

/** Draws the first picture and the last one out of sight, so the graphics chip has met everything before it counts. */
async function rehearse(place: Place, course: Course): Promise<void> {
  const { stage } = place;
  const drawn = () => new Promise<void>((done) => {
    const stop = stage.onDrawn(() => (stop(), done()));
    stage.redraw();
    // A hidden tab draws nothing, and nobody is looking at it either.
    setTimeout(() => (stop(), done()), 1500);
  });
  place.show(startRide(course, false).state);
  stage.view.cut(behind({ tall: false }));
  place.late(course.from + 12, 1);
  for (let i = 0; i < 3; i++) await drawn();
  place.late(null);
  await drawn();
}

/** When a drive went by a spot on the road, in seconds. */
function passing({ data, frames, dt }: Film, s: number): number {
  let i = 0;
  while (i < frames - 1 && data[i * STRIDE + F.s] < s) i++;
  return i * dt;
}
