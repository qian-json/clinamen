/** The last screen: your road, your car, and the sign that says where to slow down. Make the curve, or see where it was already too late. */
import '@fontsource-variable/overpass/wght.css';
import './style.css';
import { toRoad, type RealCurve } from '../../core/road';
import {
  createSim, driveSeconds, roughSlowDown, startState, SURFACES,
  type CarState, type Drive as Film, type Hopeless, type Road, type Setup, type SlowDown, type SurfaceId,
} from '../../core/sim';
import { madeInPieces } from '../../core/world/pieces';
import { madeUpHouses } from '../table/model/homes';
import type { TableVisit } from '../table/table';
import { createCredits } from '../ui/credits';
import { distance, speed as speedOf } from '../units';
import { button, el, icon } from '../ui/dom';
import { createControl } from './control';
import { courseOn, cutFrom, questionOf, settleRoad, startOf, unseen, wholeRoad, type Course } from './course';
import { createFree, type Free } from './free';
import { ahead as roadTo, along, freeRoadAt, type FreeRoad } from './freeRoad';
import { startFreeRide, type FreeRide } from './freeRide';
import { lineFor, type Ending } from './endings';
import { fetchLand } from './hills';
import { createHint } from './hint';
import { fetchNeighbourhood, unpavedAt, type Neighbourhood } from './neighbourhood';
import { momentOf, pointOn } from './path';
import { makePlace, type Place } from './place';
import { leftAlone, startRide, type Ride } from './ride';
import { aftermath, arriving, behind, lifted, makeGlider, overPaint, type Frame, type Glider } from './shots';
import { createSpeed } from './speed';

/** `slow` is the table's answer for this visit. Without it the same question is asked again here. */
export type DriveVisit = TableVisit & { slow?: SlowDown; /** Free drive: the whole road this curve is on, as far and as fast as they like. */ free?: boolean };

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
  /** Where the curve is on its road, in a few words, or nothing. */
  where?(): string;
  /** They went on to another of the five roads in here, so the table should follow. */
  onSurface?(surface: SurfaceId): void;
  /** Whether leaving the road ends a free drive, as they last set it, and their new choice. */
  crashes?(): boolean;
  onCrashes?(on: boolean): void;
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
/** Free drive starts this far before the curve it came from, in metres, and puts the car back this many seconds before a crash. */
const RUN_UP = 450, BACK = 3.5;
/** Metres of road built ahead of where free drive starts before it shows. The rest is built while driving. */
const FIRST = 1200;
/** After a turn in the road, the wheel has to be let go for this long, in ms, before the next one. Keys take a moment to come back up. */
const LET_GO = 400;
/** With crashes off, ms off the road before the way back is offered. */
const OFFER = 1500;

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
  const back = button(icon('back'), 'disc drive-back', () => options.onBack(), 'Back to the table');
  const speed = createSpeed(), hint = createHint(), ahead = el('p', { class: 'drive-ahead', 'aria-hidden': 'true' });
  const count = el('p', { class: 'drive-count' });
  // Free drive's one setting: whether leaving the road ends the run.
  const crashSwitch = el('input', { type: 'checkbox', role: 'switch', id: 'drive-crashes', 'aria-describedby': 'drive-crashes-note' });
  const switchNote = el('span', { class: 'drive-switch-note', id: 'drive-crashes-note' });
  const noteSwitch = () => (switchNote.textContent = crashSwitch.checked ? 'Leaving the road ends the run' : 'Leave the road and keep driving');
  const settings = el('div', { class: 'drive-settings', role: 'group', 'aria-label': 'Free drive settings', hidden: '' },
    el('label', { class: 'drive-switch', for: 'drive-crashes' }, crashSwitch, el('span', 'drive-switch-name', 'Crashes'), switchNote));
  const gear = button(icon('settings'), 'disc drive-gear', () => openSettings(settings.hidden !== false), 'Free drive settings');
  gear.setAttribute('aria-expanded', 'false');
  const line = el('p', { class: 'drive-line', role: 'status' }), buttons = el('div', 'drive-buttons');
  const element = el('section', { class: 'drive out', 'aria-label': 'The drive' },
    canvas, pad, ring, hint.element, back, gear, settings, speed.element, ahead, count, el('div', 'drive-end', line, buttons), createCredits('drive-credit'));
  element.hidden = true;

  const sim = createSim();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const frame: Frame = { tall: false, shake: 0 };
  // The first touch starts the car, or takes it over from whoever is showing how.
  const control = createControl(pad, ring, () => {
    hint.hide();
    if (act.name === 'drive') say(null);
    if (lesson) braked = ride && course?.slow.kind === 'slow' && ride.state.s < course.slow.start ? -Infinity : null;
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
  /** The place on its way, the first time, and whether this drive was thrown away. */
  let placing: Promise<void> | null = null, gone = false;
  /** This drive is the one that shows how it's done. */
  let lesson = false;
  /**
   * Metres before the sign where they first braked, below 0 past it. -Infinity until they do, and null when the braking
   * wasn't theirs to begin with, because they took over from the one showing how once the sign was behind them.
   */
  let braked: number | null = null;
  /** Free drive: the road ahead and its answers, the car on it, and how it has gone so far. */
  let free: Free | null = null, freeRide: FreeRide | null = null;
  let made = 0, crashes = 0;
  /** When the car last turned around, in ms, or 0. */
  let turned = 0;
  /** Builds the rest of free drive's road, once it's showing, and how much of it the stage has so far, in metres. */
  let rest: (() => void) | null = null, built = Infinity;
  /** With crashes off: since when the car has been off the road, in ms, and whether the way back is on offer. */
  let offSince = 0, offering = false;

  // ---- free drive's settings ----
  function openSettings(open: boolean): void {
    settings.hidden = !open;
    gear.setAttribute('aria-expanded', `${open}`);
    if (open) crashSwitch.focus({ preventScroll: true });
  }
  // Keys in here are for the switch, not the car, and Escape closes it without leaving the drive.
  for (const type of ['keydown', 'keyup'] as const) settings.addEventListener(type, (event) => {
    event.stopPropagation();
    if (type === 'keydown' && event.key === 'Escape') {
      openSettings(false);
      gear.focus();
    }
  });
  element.addEventListener('pointerdown', (event) => {
    const at = event.target as Node;
    if (!settings.hidden && !settings.contains(at) && !gear.contains(at)) openSettings(false);
  }, true);
  crashSwitch.addEventListener('change', () => {
    const on = crashSwitch.checked;
    noteSwitch();
    options.onCrashes?.(on);
    if (freeRide) freeRide.judging = on;
    if (on && offering) offer(false);
    tally();
  });
  /** The quiet way back to the road, for when crashes are off and the car is somewhere it can't easily leave. */
  function offer(on: boolean): void {
    if (offering === on) return;
    offering = on;
    say(null, ...(on ? [button('Back on the road', 'plate drive-quiet', () => (offer(false), backOnRoad()))] : []));
  }

  // ---- one drive, from rolling up to the sign to its end ----
  function roll(show: boolean): void {
    if (free) return rollFree();
    if (!place || !glider || !course) return;
    lesson = show;
    // A long way down from the sign starts the car past it, already slowed, so there's no braking of theirs to tell.
    braked = show || (course.slow.kind === 'slow' && course.from >= course.slow.start) ? null : -Infinity;
    ride = startRide(course, show, leftHand);
    const on = options.where?.() ?? '';
    if (count.textContent !== on) count.textContent = on;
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
    control.start();
    if (show) {
      hint.hide();
      say(null, button('Drive it', 'plate drive-quiet', () => roll(false)), button('Skip', 'plate drive-quiet', skip));
    } else {
      hint.show(speedOf(course.setup.speed));
      say(null, button('Watch', 'plate drive-quiet', () => roll(true)));
    }
    signAhead(ride.state.s);
    place.stage.redraw();
  }

  /** Free drive from where it starts, or from `from`, standing there until the first touch. */
  function rollFree(from?: CarState): void {
    if (!place || !glider || !free) return;
    const { road } = free.road, setup = free.setup;
    const start = from ?? startState(road, { ...setup, speed: 0 }, Math.max(0, free.road.from - RUN_UP));
    if (freeRide) made += freeRide.made;
    ahead.textContent = '';
    ride = freeRide = startFreeRide(road, setup, start, () => free?.road.curves ?? [], leftHand, (s) => free?.fine(s) ?? Infinity, (x, y, near) => place?.stage.heightAt(x, y, near) ?? 0);
    freeRide.judging = crashSwitch.checked;
    [offSince, offering] = [0, false];
    element.classList.add('free');
    course = free.course;
    say(null);
    place.stage.freeze(true);
    place.tidy();
    place.late(null);
    markAhead(start.s, true);
    place.show(ride.state);
    place.stage.view.settle();
    glider.cut(from || calm.matches ? behind(frame) : arriving(frame));
    if (!from && !calm.matches) glider.glide(behind(frame), 2.1);
    speed.read(Math.hypot(start.u, start.v), Infinity);
    element.dataset.act = 'drive';
    act = { name: 'drive' };
    control.start();
    hint.show('gas');
    tally();
    place.stage.redraw();
  }

  function freeDriving(dt: number): void {
    const { state } = freeRide!;
    control.update(dt);
    freeRide!.move(control.pull, dt);
    place!.show(state, true);
    frame.shake = calm.matches ? 0 : place!.shake;
    speed.read(Math.hypot(state.u, state.v), free!.most(state.s));
    markAhead(state.s);
    tally();
    // After a turn the wheel has to come back before the next one, or a long press would turn it straight back.
    if (turned && performance.now() - turned > LET_GO && Math.abs(control.pull.x) < 0.5) turned = 0;
    if (freeRide!.turning >= 1 && !turned) return turnAround();
    if (freeRide!.atEnd && state.u < 0.3 && !line.textContent) say('End of the road.');
    // Standing still, the way to turn around shows where the sign distance goes.
    if (free!.road.back && state.u < 0.3 && freeRide!.started) ahead.textContent = matchMedia('(pointer: coarse)').matches ? 'Hold your thumb to one side to turn around' : 'Hold ← or → to turn around';
    else if (ahead.textContent) ahead.textContent = '';
    // With crashes off, a while off the road offers the way back, and it goes once they're back on.
    if (!freeRide!.judging) {
      offSince = freeRide!.off ? offSince || performance.now() : 0;
      if (offSince && performance.now() - offSince > OFFER) offer(true);
      else if (!offSince && offering) offer(false);
    }
    if (freeRide!.outcome !== 'lost') return;
    control.stop();
    hint.hide();
    crashes++;
    course = free!.crashAt(state.s);
    slideOff();
  }

  /** A turn in the road: the same road the other way, in the other lane, standing until the next touch. */
  function turnAround(): void {
    const { x, y } = freeRide!.state;
    if (!free!.turn()) return;
    const { road } = free!.road, s = along(road, x, y);
    course = free!.course;
    say(null);
    rollFree(startState(road, { ...free!.setup, speed: 0 }, s));
    turned = performance.now();
  }

  /** The signs for the curves ahead, when they've changed. */
  function markAhead(s: number, again = false): void {
    const list = free!.marks(s, again, built);
    if (list) place!.marks(free!.course, list);
  }

  /** How it's gone so far, quietly in a corner. */
  function tally(): void {
    const round = made + (freeRide?.made ?? 0);
    const parts = [round ? `${round} ${round === 1 ? 'curve' : 'curves'}` : '', crashes && crashSwitch.checked ? `${crashes} ${crashes === 1 ? 'crash' : 'crashes'}` : ''];
    const text = parts.filter(Boolean).join(' · ');
    if (count.textContent !== text) count.textContent = text;
  }

  /** A few seconds before it went wrong, standing still until they touch something. */
  function backOnRoad(): void {
    const film = freeRide!.record(), state = momentOf(film, Math.max(0, (film.leftLaneAt ?? driveSeconds(film)) - BACK));
    course = free!.course;
    rollFree({ ...state, t: 0 });
  }

  /** Another of the five roads, while driving free. */
  async function freeSurface(next: SurfaceId): Promise<void> {
    if (!free || !freeRide || !place || act.name !== 'drive' || next === free.setup.surface) return;
    free.surface(next);
    course = free.course;
    await place.change(free.course, next);
    if (!free || !freeRide) return;
    freeRide.switchTo(free.course.road, free.setup);
    markAhead(freeRide.state.s, true);
    options.onSurface?.(next);
  }
  // Keys 1 to 5 are the five roads, as on the dial.
  const keys = new AbortController();
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    const pick = /^Digit([1-5])$/.exec(event.code);
    if (!pick || !showing || !free || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    void freeSurface(SURFACES[Number(pick[1]) - 1].id);
  }, { signal: keys.signal });

  function skip(): void {
    if (act.name !== 'drive' || !ride) return;
    ride.skip((state) => place!.stage.addMoment(state));
    place!.show(ride.state);
    place!.stage.view.settle();
    glider!.cut(behind(frame));
    say(null);
  }

  function driving(dt: number): void {
    if (freeRide) return freeDriving(dt);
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
    if (braked === -Infinity && state.brake > 0.05 && slow.kind === 'slow' && !freeRide) braked = slow.start - state.s;
    place!.show(state, true);
    frame.shake = calm.matches ? 0 : place!.shake;
    speed.read(Math.hypot(state.u, state.v), slow.kind === 'slow' && state.s > slow.start ? most(state.s) : Infinity);
    signAhead(state.s);
  }

  /** How far it is to the sign, while it's ahead. */
  function signAhead(s: number): void {
    const { slow, from } = course!, left = slow.kind === 'slow' ? slow.start - s : -1;
    // A long way from the sign starts past it, and says so until the car moves.
    // Once it rounds to nothing the car is at the sign, which says so itself.
    const text = left > 0 ? (distance(left) === distance(0) ? '' : `Sign in ${distance(left)}`) : left < 0 && from > slow.start! && !ride?.started ? `Sign ${distance(-left)} back` : '';
    if (ahead.textContent !== text) ahead.textContent = text;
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
    if (free) {
      if (ending !== 'crashed') act = { name: 'rest' };
      element.dataset.act = ending === 'crashed' ? 'late' : 'ended';
      return say(lineFor(ending, ride!.state.u, false, null), button('Back on the road', 'plate go drive-main', backOnRoad));
    }
    const { entry, state } = ride!, { slow, road } = course!, next = options.next();
    const made = ending === 'made' || ending === 'shown' || ending === 'gotAway' || ending === 'comfort';
    if (!made && ending !== 'crashed') act = { name: 'rest' };
    element.dataset.act = made ? 'made' : ending === 'crashed' ? 'late' : 'ended';

    const choices: [string, () => void][] = [];
    if (ending === 'gotAway' && worse) choices.push([`Try ${worse.surface}`, () => void tryWorse()]);
    if (choices.length === 0 || !next) choices.push([ending === 'shown' ? 'Drive it' : 'Again', () => roll(false)]);
    if (!made && ending !== 'stuck' && slow.kind === 'slow') choices.push(['Watch', () => roll(true)]);
    // There's always a way on, and once you've made it, it comes first.
    if (next) choices[ending === 'made' || ending === 'comfort' ? 'unshift' : 'push'](['Next curve', next]);
    say(lineFor(ending, entry ?? state.u, state.s < road.curve.start, worse?.surface ?? null, slow.kind === 'slow' ? braked : null), ...choices.map(([name, go], i) => button(name, i ? 'plate drive-quiet' : 'plate go drive-main', go)));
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
    roll(true);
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

  /** The whole road for free drive. Without the map it's the curve's own piece of road. */
  async function prepareFree(next: DriveVisit, mine: number, signal: AbortSignal): Promise<void> {
    const { curve, car, surface } = next, { at } = curve, building = place!;
    // Everything that doesn't need the road comes meanwhile.
    const others = Promise.all([
      at ? within(PATIENCE.around, fetchLand(at)) : null,
      within(PATIENCE.car, building.setCar(car)),
      within(PATIENCE.car, document.fonts.load('850 100px "Overpass Variable"')),
    ]);
    const found = (await freeRoadAt(curve, signal)) ?? ownRoad(curve);
    if (mine !== visit || !place) return;
    const [neighbours, [land]] = await Promise.all([
      within(PATIENCE.around, fetchNeighbourhood(curve, found.road, signal).then((around) => around && withHouses(curve, around, found.road))),
      others,
    ]);
    if (mine !== visit) return;
    free = createFree(found, next, surface, sim);
    course = free.course;
    const seed = [...(curve.id ?? next.name)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
    const around = { neighbours, land, at, leftHand };
    // The road ahead first, so it's quick to start. The rest comes once they're driving.
    const first = roadTo(course.road, found.from - RUN_UP + FIRST);
    built = first.n * first.ds;
    if (!(await place.load({ ...course, road: first }, surface, { ...around, whole: course.road }, seed)) || mine !== visit) return;
    rest = first === course.road ? null : () => {
      const going = free;
      void building.load(going!.course, surface, { ...around, keepView: true }, seed).then((done) => {
        if (!done || free !== going) return;
        built = Infinity;
        if (freeRide) markAhead(freeRide.state.s, true);
      });
    };
    say('End of the road.', button('Back on the road', 'plate go drive-main', () => {}));
    hint.show('gas');
    element.classList.add('ready');
    await rehearse(place, course, surface);
    say(null);
    hint.hide();
  }

  return {
    element,
    async prepare(next) {
      free?.dispose();
      free = freeRide = null;
      element.classList.remove('free');
      openSettings(false);
      crashSwitch.checked = options.crashes?.() ?? true;
      noteSwitch();
      rest = null;
      built = Infinity;
      made = crashes = 0;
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
        // The first time, it's made a piece at a time, so the table someone is looking at meanwhile keeps moving.
        placing ??= madeInPieces(makePlace(canvas, car)).then((made) => {
          if (gone) return made.dispose();
          place = made;
          glider = makeGlider(made.stage.view);
          made.stage.onFrame(step);
        }, (error) => {
          placing = null;
          throw error;
        });
        await placing;
        if (mine !== visit || !place) return;
      }
      if (next.free) return prepareFree(next, mine, signal);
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
      say('Made it.', button('Again', 'plate go drive-main', () => {}), button('Watch', 'plate drive-quiet', () => {}));
      hint.show(speedOf(planned.setup.speed));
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
      // A curve is shown first: most people only want to see where to slow down. A key or a touch takes the wheel.
      roll(true);
      element.classList.remove('out', 'ready');
      element.inert = false;
      await new Promise((done) => setTimeout(done, FADE));
      // Free drive's road, all of it, while they're getting going.
      rest?.();
      rest = null;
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
      gone = true;
      visit++;
      showing = false;
      looking?.abort();
      stop();
      sizes.disconnect();
      keys.abort();
      free?.dispose();
      control.dispose();
      sim.dispose();
      place?.dispose();
      place = glider = course = null;
      element.remove();
    },
  };
}

/** A curve's own piece of road, as free drive's road when the map can't be had. */
function ownRoad(curve: RealCurve): FreeRoad {
  const road = wholeRoad(curve), { start, end } = road.curve;
  return { road, real: curve, name: curve.name, leftHand: !!curve.leftHand, from: start, back: null, curves: [{ real: curve, start, end, radius: curve.radius, left: curve.left, onLong: (s) => s }] };
}

/**
 * With the houses that the board makes up for a town where the map has none. The board works on the curve's own road. `on`
 * is another road the neighbourhood was found along, as in free drive, whose curve is the same one: the houses are moved
 * from one to the other.
 */
async function withHouses(curve: RealCurve, found: Neighbourhood, on?: Road): Promise<Neighbourhood> {
  const own = wholeRoad(curve), a = pointOn(own, own.curve.start), b = on ? pointOn(on, on.curve.start) : a;
  const move = (dx: number, dy: number) => (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  const [there, back] = [move(b.x - a.x, b.y - a.y), move(a.x - b.x, a.y - b.y)];
  const asked = on ? { ...found, streets: found.streets.map((street) => ({ ...street, line: street.line.map(back) })), buildings: found.buildings.map((one) => ({ ...one, corners: one.corners.map(back) })) } : found;
  const more = await madeUpHouses(curve, asked).catch(() => []);
  return more.length ? { ...found, buildings: [...found.buildings, ...more.map((one) => ({ ...one, corners: one.corners.map(there) }))] } : found;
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
