/** The last screen: your road, your car, and the sign that says where to slow down. Make the curve, or see where it was already too late. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import { toRoad, type RealCurve } from '../../core/road';
import {
  createSim, driveSeconds, roughSlowDown, SURFACES,
  type Drive as Film, type Hopeless, type Road, type Setup, type SlowDown, type SurfaceId,
} from '../../core/sim';
import { madeUpHouses } from '../table/model/homes';
import type { TableVisit } from '../table/table';
import { createCredits } from '../ui/credits';
import { button, el, icon } from '../ui/dom';
import { createControl } from './control';
import { courseOn, cutFrom, questionOf, settleRoad, startOf, unseen, type Course } from './course';
import { lineFor, type Ending } from './endings';
import { fetchLand } from './hills';
import { createHint } from './hint';
import { fetchNeighbourhood, unpavedAt, type Neighbourhood } from './neighbourhood';
import { momentOf, pointOn } from './path';
import { createPlace, type Place } from './place';
import { leftAlone, startRide, type Ride } from './ride';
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
  /** They went on to another of the five roads in here, so the table should follow. */
  onSurface?(surface: SurfaceId): void;
}

/** Longest to wait for the neighbours and the hills, for the car's shape, and for what the road is made of, before going without, in ms. */
const PATIENCE = { around: 2500, car: 1500, road: 1500 } as const;
const FADE = 320;
/**
 * Once the car is out of its lane it goes on until anybody can see what happened: this many metres clear of the road, turned
 * this far around beside it, or standing still. But no longer than `longest` seconds. Then time runs out over `fading`
 * seconds, and nothing moves for `stunned` ones before it turns around.
 */
const SLIDE = { clear: 3, spun: 1.4, still: 0.8, longest: 2.5, fading: 0.5, stunned: 0.45 } as const;
/** Longest the car hangs there while the proof is worked out, in ms. It takes a few hundredths of a second, if that. */
const PROOF = 4000;
/** Somebody who comes to the curve with this share of the speed they set out with ignored the sign. */
const IGNORED = 0.93;
/** Seconds to paint the line once everything stands still, and until the buttons come. */
const PAINTING = 1.1, READ = 0.75;
/** Metres between the car's nose and the words. */
const GAP = 1.4;
/** Seconds the car drives on once it's round the curve, and the last part of it, where time slows to a stop. */
const ONWARD = 3.4, SETTLING = 1.6;

const within = <T>(time: number, what: Promise<T>): Promise<T | null> => Promise.race([what, new Promise<null>((done) => setTimeout(() => done(null), time))]);
/** One of the five roads, and where to slow down on it. */
interface Day { surface: SurfaceId; setup: Setup; slow: SlowDown }

const smooth = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

/** What is going on. Everything but `drive` runs by itself. */
type Act =
  | { name: 'rest' }
  | { name: 'drive' }
  | { name: 'onward'; passed: number }
  | { name: 'slide'; passed: number; /** When it had gone far enough. */ enough: number | null; film: Film | null; proof: Promise<Hopeless | null> | null }
  | { name: 'rewind'; film: Film; from: number; to: number; passed: number; seconds: number }
  | { name: 'paint'; s: number; passed: number };

export function createDrive(options: DriveOptions): Drive {
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const pad = el('div', { class: 'drive-pad', hidden: '' }), ring = el('div', { class: 'drive-ring', hidden: '' }, el('i'));
  const back = button(icon('back'), 'drive-back', () => options.onBack(), 'Back to the table');
  const speed = createSpeed(), hint = createHint();
  const line = el('p', { class: 'drive-line', role: 'status' }), buttons = el('div', 'drive-buttons');
  const element = el('section', { class: 'drive out', 'aria-label': 'Drive it' },
    canvas, pad, ring, hint.element, back, speed.element, el('div', 'drive-end', line, buttons), createCredits('drive-credit'));
  element.hidden = true;

  const sim = createSim();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const frame: Frame = { tall: false, shake: 0 };
  const control = createControl(pad, ring, () => {
    hint.hide();
    ride?.take();
    lesson = false;
  });

  let place: Place | null = null, glider: Glider | null = null;
  let course: Course | null = null, ride: Ride | null = null;
  let act: Act = { name: 'rest' };
  /** The mildest road worse than this one that would throw off somebody who ignores the sign at this speed. */
  let worse: { surface: SurfaceId; course: Course } | null = null;
  let leftHand = false;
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
    place.tidy();
    place.late(null);
    place.tint(1);
    place.show(ride.state);
    place.stage.view.settle();
    glider.cut(calm.matches ? behind(frame) : arriving(frame));
    if (!calm.matches) glider.glide(behind(frame), 2.1);
    speed.read(ride.state.u, Infinity);
    element.dataset.act = 'drive';
    act = { name: 'drive' };
    // Somebody who's being shown how can tap to get to the curve.
    control.start(show ? skip : undefined);
    if (show) {
      hint.hide();
      say(null, button('Skip', 'drive-quiet', skip));
    } else hint.show();
    place.stage.redraw();
  }

  function skip(): void {
    if (act.name !== 'drive' || !ride) return;
    ride.skip((state) => place!.stage.addMoment(state));
    place!.show(ride.state);
    place!.stage.view.settle();
    glider!.cut(behind(frame));
    say(null);
  }

  function driving(dt: number): void {
    control.update(dt);
    ride!.move(control.pull, dt);
    follow();
    if (ride!.outcome === 'driving') return;
    control.stop();
    hint.hide();
    if (ride!.outcome === 'lost') return slideOff();
    if (ride!.outcome === 'stopped') return end(ride!.stuck ? 'stuck' : 'stopped');
    act = { name: 'onward', passed: 0 };
    if (!calm.matches) glider!.glide(lifted(frame), 2.4);
    end(lesson ? 'shown' : gotAway());
  }

  /** How it went for somebody who's round the curve: by the sign, or lucky with the road, or somewhere the sign only asks for comfort. */
  function gotAway(): Ending {
    const { setup, slow, road } = course!;
    if (slow.kind !== 'slow' || ride!.entry! <= IGNORED * setup.speed) return 'made';
    if (worse) return 'gotAway';
    // Where there's red on the road the sign means it, and they were only good at the wheel.
    return slow.tooLate < road.curve.start ? 'made' : 'comfort';
  }

  /** The car and its marks where the ride is now. */
  function follow(): void {
    const { state } = ride!, { slow, most } = course!;
    place!.show(state, true);
    frame.shake = calm.matches ? 0 : place!.shake;
    speed.read(Math.hypot(state.u, state.v), slow.kind === 'slow' && state.s > slow.start ? most(state.s) : Infinity);
  }

  // ---- off the road, and back to where it was too late ----
  function slideOff(): void {
    const { road, setup } = course!, film = ride!.record();
    element.dataset.act = 'slide';
    // Their own doing, at a speed that was fine there, isn't what this is about.
    const proof = film.leftLaneAt === null || ride!.steeredOff ? null : within(PROOF, sim.hopeless(road, film, setup));
    act = { name: 'slide', passed: 0, enough: null, film: null, proof };
    const out = momentOf(film, film.leftLaneAt ?? driveSeconds(film));
    const spot = { x: out.x, y: out.y, h: place!.stage.heightAt(out.x, out.y, out.s), heading: pointOn(road, out.s).psi };
    if (!calm.matches) glider!.glide(aftermath(spot, frame), 1.7);
  }

  function sliding(now: Extract<Act, { name: 'slide' }>, dt: number): void {
    now.passed += dt;
    const { state, over } = ride!, clear = place!.clearOf(state);
    const turned = Math.abs(Math.atan2(state.v, state.u)) > SLIDE.spun && clear > -1;
    if (now.passed > SLIDE.longest || clear > SLIDE.clear || turned || Math.hypot(state.u, state.v) < SLIDE.still) now.enough ??= now.passed;
    // The last bit goes slower and slower, until it hangs there.
    const left = now.enough === null ? 1 : 1 - (now.passed - now.enough) / SLIDE.fading;
    if (left > 0 && !over) {
      ride!.move(control.pull, dt, left);
      follow();
      return;
    }
    if (now.film) return;
    const film = (now.film = ride!.record()), mine = act;
    frame.shake = 0;
    if (!now.proof) return end(ride!.steeredOff ? (film.leftLaneAt === null ? 'spun' : 'steered') : 'spun');
    void Promise.all([now.proof, new Promise((done) => setTimeout(done, SLIDE.stunned * 1000))]).then(([proven]) => {
      if (act !== mine) return;
      // Only what's proven gets painted on the road.
      if (proven?.t == null) return end('off');
      const from = driveSeconds(film), to = Math.min(from, proven.t);
      const seconds = calm.matches ? 0.01 : Math.min(3.6, 1.5 + (from - to) * 0.26);
      act = { name: 'rewind', film, from, to, passed: 0, seconds };
      element.dataset.act = 'rewind';
      const shot = overPaint(frame, place!.car.measures.nose, leftHand);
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
    speed.read(Math.hypot(moment.u, moment.v), course!.most(moment.s));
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
    const { state, clearUntil, over } = ride!, left = Math.min(ONWARD - now.passed, (clearUntil - state.s) / Math.max(2, state.u));
    if (left <= 0.02 || over) {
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
    const made = ending === 'made' || ending === 'shown' || ending === 'gotAway' || ending === 'comfort';
    if (!made && ending !== 'crashed') act = { name: 'rest' };
    element.dataset.act = made ? 'made' : ending === 'crashed' ? 'late' : 'ended';

    const choices: [string, () => void][] = [];
    if (ending === 'gotAway' && worse) choices.push([`Try ${worse.surface}`, () => void tryWorse()]);
    if (choices.length === 0 || !next) choices.push([ending === 'shown' ? 'Your turn' : 'Again', () => roll(false)]);
    if (!made && ending !== 'stuck' && slow.kind === 'slow') choices.push(['Show me', () => roll(true)]);
    // There's always a way on, and once you've made it, it comes first.
    if (next) choices[ending === 'made' || ending === 'comfort' ? 'unshift' : 'push'](['Next curve', next]);
    say(lineFor(ending, entry ?? state.u, state.s < road.curve.start, worse?.surface ?? null), ...choices.map(([name, go], i) => button(name, i ? 'drive-quiet' : 'drive-main', go)));
  }

  /** The season turns around them, and they're back before the sign, which now stands where this road needs it. */
  async function tryWorse(): Promise<void> {
    if (!worse || !place) return;
    const next = worse, mine = visit;
    worse = null;
    say(null);
    await place.change(next.course, next.surface);
    if (mine !== visit || !showing) return;
    ({ course } = next);
    options.onSurface?.(next.surface);
    roll(false);
  }

  function say(text: string | null, ...choices: HTMLElement[]): void {
    line.textContent = text ?? '';
    buttons.replaceChildren(...choices);
    const [first] = choices;
    // Once it has come up, and not in the middle of a picture.
    if (first && act.name !== 'drive') void control.released().then(() => setTimeout(() => first.isConnected && showing && first.focus({ preventScroll: true }), 350));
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

  /** The mildest of the slipperier roads that throws off somebody who holds this speed. Null when this one does, or none would. */
  async function worseThan(road: Road, today: Day, dayOf: (surface: SurfaceId) => Setup, unpaved: Promise<boolean | null>): Promise<Day | null> {
    if (today.slow.kind !== 'slow') return null;
    const ends = async ({ setup, slow }: Day) => (await sim.ignoring(road, [setup], startOf(road, setup, slow)))?.[0];
    if ((await ends(today)) === 'crash') return null;
    for (const { id, grip } of SURFACES) {
      if (grip >= SURFACES.find((one) => one.id === today.surface)!.grip) continue;
      // Nobody finds gravel on a road that's paved.
      if (id === 'gravel' && !(await unpaved)) continue;
      const setup = dayOf(id), slow = await sim.slowDown(road, setup);
      if (!slow || slow.kind !== 'slow') continue;
      const day = { surface: id, setup, slow };
      if ((await ends(day)) === 'crash') return day;
    }
    return null;
  }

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
      worse = null;
      // It gets ready out of sight, at its real size.
      element.classList.remove('ready');
      element.classList.add('out');
      element.inert = true;
      element.hidden = false;
      frame.tall = element.clientHeight > element.clientWidth;
      const { curve, car, surface } = next, { at } = curve;
      leftHand = !!curve.leftHand;
      if (!place) {
        place = createPlace(canvas, car);
        glider = makeGlider(place.stage.view);
        place.stage.onFrame(step);
      }
      const dayOf = (on: SurfaceId): Setup => questionOf(curve, next, on).setup;
      const unpaved = within(PATIENCE.road, unpavedAt(curve, toRoad(curve)).catch(() => false));
      const days = settleRoad(curve).then(async (road) => {
        const setup = dayOf(surface);
        const today: Day = { surface, setup, slow: next.slow ?? (await sim.slowDown(road, setup)) ?? roughSlowDown(road, setup) };
        return { road, today, worst: mine === visit ? await worseThan(road, today, dayOf, unpaved) : null };
      });
      const [{ road: whole, today, worst }, neighbours, land] = await Promise.all([
        days,
        within(PATIENCE.around, fetchNeighbourhood(curve, toRoad(curve), signal).then((found) => found && withHouses(curve, found))),
        at ? within(PATIENCE.around, fetchLand(at)) : null,
        within(PATIENCE.car, place.setCar(car)),
        within(PATIENCE.car, document.fonts.load('850 100px "Overpass Variable"')),
      ]);
      if (mine !== visit) return;
      const cut = unseen(whole, worst ? [today, worst] : [today]), road = cutFrom(whole, cut);
      const planned = courseOn(road, today.setup, today.slow, cut), other = worst && courseOn(road, worst.setup, worst.slow, cut);
      const seed = [...(curve.id ?? next.name)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
      if (!(await place.load(planned, surface, { neighbours, land, at, leftHand }, seed)) || mine !== visit) return;
      course = planned;
      // The words promise a crash, so it has to be the one they'd really see.
      worse = worst && other && leftAlone(other) === 'lost' ? { surface: worst.surface, course: other } : null;
      // The words too: setting them for the first time takes the browser longer than one picture lasts.
      say('Made it.', button('Again', 'drive-main', () => {}), button('Show me', 'drive-quiet', () => {}));
      hint.show();
      speed.read(planned.setup.speed, Infinity);
      element.classList.add('ready');
      await rehearse(place, planned, surface, worse?.surface);
      say(null);
      hint.hide();
    },
    async show() {
      if (!course) return;
      showing = true;
      element.hidden = false;
      roll(false);
      element.classList.remove('out', 'ready');
      element.inert = false;
      await new Promise((done) => setTimeout(done, FADE));
    },
    async hide() {
      showing = false;
      const mine = ++visit;
      looking?.abort();
      element.classList.remove('ready');
      element.classList.add('out');
      element.inert = true;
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

/** With the houses that the board makes up for a town where the map has none. */
async function withHouses(curve: RealCurve, found: Neighbourhood): Promise<Neighbourhood> {
  const more = await madeUpHouses(curve, found).catch(() => []);
  return more.length ? { ...found, buildings: [...found.buildings, ...more] } : found;
}

/** Draws the first picture and the last one out of sight, so the graphics chip has met everything before it counts. */
async function rehearse(place: Place, course: Course, surface: SurfaceId, next?: SurfaceId): Promise<void> {
  const { stage } = place;
  const drawn = () => new Promise<void>((done) => {
    const stop = stage.onDrawn(() => (stop(), done()));
    stage.redraw();
    // A hidden tab draws nothing, and nobody is looking at it either.
    setTimeout(() => (stop(), done()), 1500);
  });
  const frame: Frame = { tall: false, shake: 0 };
  place.show(startRide(course, false).state);
  stage.view.cut(behind(frame));
  place.late(course.from + 12, 1);
  for (let i = 0; i < 3; i++) await drawn();
  stage.view.cut(arriving(frame));
  if (next) {
    // Halfway between two seasons the ground needs a shader of its own.
    stage.setSurface(next, 60);
    for (let i = 0; i < 2; i++) await drawn();
    stage.setSurface(surface, 0);
  }
  place.late(null);
  await drawn();
}
