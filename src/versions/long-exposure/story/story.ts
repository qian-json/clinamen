/** The whole visit, from the first photograph to the one you keep. */
import { stateAt, type CarState, type Setup } from '../../../core/sim';
import type { RealCurve } from '../../../core/road';
import type { Lab } from '../exposure/lab';
import { before, driveOf, passed } from '../exposure/facts';
import type { Scene } from '../exposure/types';
import { byId } from '../page/dom';
import type { Act, Page } from '../page/page';
import type { Strip } from '../page/strip';
import { makeWheel } from '../page/wheel';
import * as words from '../page/words';
import { craneView } from '../picture/framing';
import type { Slide, Studio } from '../picture/studio';
import { makeHands } from './hands';
import { hangTags } from './labels';
import { FIRST, livelySpeed, madeUp, realPlace, sceneOf, type Place } from './place';
import { makePulling } from './pulling';
import { makeShow, THREAD, type Show } from './show';
import { makeTurn, type Result } from './turn';
import type { Friend, Mode, StripName, Visit } from './types';

export interface Story {
  readonly show: Show;
  readonly visit: Readonly<Visit>;
  /** True once the last chance has been shown. */
  readonly answered: boolean;
  begin(place: Place, setup: Setup, friend: Friend | null): Promise<void>;
  goTo(curve: RealCurve): Promise<void>;
  /** A strip is being pulled, or has come to rest. */
  pull(name: StripName, value: number): void;
  rest(name: StripName, value: number): void;
  /** Says everything again, after the units changed. */
  retell(): void;
  update(dt: number): boolean;
  drawn(): void;
}

/** How long the car takes to drive its light into the photo, and how long the rest of the light takes after that. */
const DRIVES = 1.5, FILLS = 1.1;
/** Seconds a cut stays after it's let go. */
const READ = 6;

export function makeStory(studio: Studio, lab: Lab, page: Page, strips: Record<StripName, Strip>, calm: () => boolean): Story {
  const show = makeShow(studio, calm, page.frame), { knobs, motion, turned } = show;
  const visit: Visit = {
    mode: 'opening', place: madeUp(FIRST.radius, FIRST), setup: FIRST, friend: null, guess: null, drove: null, goal: 0, cutting: false, cuts: false, untouched: 0, count: 0,
  };
  let drift = 0;
  const lines = studio.grid.moments * studio.grid.tries;
  /** Cuts the opening short. */
  let hurry = (): void => {};

  const pulling = makePulling(studio, lab, page, show, visit);
  const turn = makeTurn(studio, show, makeWheel(byId('pad'), byId('ring')), byId('gauge'), ended);
  const tags = hangTags(studio, page, show);
  const hands = makeHands(studio, page, show, visit, {
    hurry: () => (visit.mode === 'reveal' ? answer() : hurry()),
    guessed: () => page.offer({ text: 'This was the last chance', run: () => void reveal(true) }),
    folded: () => {
      settle();
      offerLook();
    },
  });

  function enter(mode: Mode): void {
    visit.mode = mode;
    visit.untouched = 0;
    page.mode(mode);
  }
  const putCar = (t: number): void => {
    visit.goal = knobs.t = t;
  };
  const crashedAt = (): number => (show.exposure.drive.frames - 1) * show.exposure.drive.dt;

  // ---- the first photograph of a road ----

  /** Only the car's own lights, which are known at once, so the first light can start before the rest is worked out. */
  function firstLight(scene: Scene): Slide {
    const drive = driveOf(scene), { grid } = studio, end = drive.leftLaneAt ?? 5;
    return studio.slide({
      ...scene, drive, grid, rough: true,
      chance: { t: null, way: null, ways: [], hopelessFrom: null, curveAt: 0, leavesAt: drive.leftLaneAt, tried: 0 },
      timing: { moments: Float32Array.from({ length: grid.moments }, (_, k) => (end * k) / (grid.moments - 1)), edge: -1, person: end, end, shutter: end + 7.5 },
      lines: new Float32Array((grid.points + 1) * 4 * grid.moments * grid.tries),
      ordinary: new Uint8Array(grid.moments), perfect: new Uint8Array(grid.moments),
    });
  }

  async function begin(place: Place, setup: Setup, friend: Friend | null): Promise<void> {
    const mine = ++visit.count;
    Object.assign(visit, { place, setup, friend, guess: null, drove: null, cutting: false });
    hands.moved = false;
    pulling.forget();
    studio.setGrip(setup.grip);
    studio.showYours(null);
    const scene = sceneOf(place, setup), developing = lab.develop(scene, {});
    // The words are known at once, so they're there while the place is still being built.
    page.mode('opening');
    page.offer(null);
    page.say(words.opening(scene, lines, friend?.name));
    if (!(await studio.place(place.whole, !place.real)) || mine !== visit.count) return;

    motion.stop();
    Object.assign(turned, { turn: 0, tilt: 0, near: 1 });
    Object.assign(knobs, { lift: 0, open: calm() ? 1 : 0.17, tries: 0, drive: 1, yours: 0, flash: 0, band: 0, thread: 0, sliced: 0, focus: 0, place: calm() ? 1 : 0.35 });
    const first = firstLight(scene);
    show.cutTo(first);
    enter('opening');
    page.credit(!!place.real);
    strips.speed.set(setup.speed);
    strips.grip.set(setup.grip);
    strips.radius.set(place.road.curve.radius);
    strips.radius.element.hidden = !!place.real;
    void motion.to({ place: 1 }, 1.6);
    const arrives = Math.min(1, (crashedAt() + 0.1) / first.exposure.timing.shutter);
    const opened = Promise.race([motion.to({ open: arrives }, DRIVES), new Promise<void>((done) => (hurry = done))]);

    const exposure = await developing;
    if (!exposure || mine !== visit.count) return;
    // It slips in unseen: there's no light in the tries yet.
    const full = studio.slide(exposure);
    show.cutTo(full);
    studio.drop(first);
    void motion.to({ tries: 1 }, 1.2);
    await opened;
    if (mine !== visit.count) return;
    void motion.to({ open: 1 }, FILLS);
    // The flash goes off at the very end, the way photographers freeze a car at the tip of its own trail.
    void motion.to({ flash: 2.2 }, 0.07).then(() => motion.to({ flash: 1 }, 0.5));
    putCar(crashedAt());
    enter('guess');
    page.offer(null, { text: 'Just show me', run: () => void reveal(false) });
    pulling.gather(full, null);
  }

  async function goTo(curve: RealCurve): Promise<void> {
    const { grip } = FIRST, setup = { speed: livelySpeed(curve.radius, grip), grip };
    page.say(null);
    page.offer(null);
    turn.stop();
    await motion.to({ place: 0, tries: 0, drive: 0, yours: 0, flash: 0 }, 0.5);
    await begin(realPlace(curve, setup), setup, null);
  }

  // ---- the answer ----

  async function reveal(guessed: boolean): Promise<void> {
    if (visit.mode !== 'guess') return;
    const mine = visit.count;
    enter('reveal');
    visit.guess = guessed ? before(show.exposure, visit.goal) : null;
    page.offer(null);
    page.say(words.lifting);
    // Time lifts out of the picture. Then a cut falls through it, from the crash to the last line that stays, and the
    // lines of perfect hands take their own colour.
    const going = (): boolean => mine === visit.count && visit.mode === 'reveal';
    void motion.to({ t: show.end }, 1);
    await motion.to({ lift: 1 }, 2.5);
    if (!going()) return;
    if (show.facts.crashes) {
      void motion.to({ sliced: 1, focus: 0.55 }, 0.3);
      await motion.to({ t: show.edge }, 1.5);
      if (!going()) return;
      void motion.to({ sliced: 0, focus: 0, thread: THREAD }, 0.7);
      await motion.to({ band: 1 }, 0.9);
      if (!going()) return;
    }
    answer();
  }

  /** Says it. Also cuts the reveal short for someone who can't wait. */
  function answer(): void {
    motion.stop();
    putCar(show.edge);
    enter('look');
    void motion.to({ lift: 1, sliced: 0, focus: 0, band: 1, thread: THREAD }, 0.5);
    page.say(words.answer(show.facts, visit.guess, visit.friend));
    offerLook(false);
  }

  function offerLook(flat = knobs.lift < 0.5): void {
    page.offer({ text: 'Take the wheel', run: () => void wheel() }, { text: flat ? 'Lift time up' : 'Lay it flat', run: () => void fold(flat) });
  }
  /** Back to the answer, once nobody's cutting through time any more. */
  function settle(): void {
    page.say(words.settled(show.facts, visit.guess));
    if (knobs.sliced > 0) void motion.to({ sliced: 0, focus: 0, thread: THREAD }, 0.7);
  }
  async function fold(up: boolean): Promise<void> {
    visit.untouched = 0;
    settle();
    void motion.to({ lift: up ? 1 : 0, sliced: 0, focus: 0, band: 1, thread: THREAD }, 1.9);
    await motion.wait(0.95);
    if (visit.mode === 'look') offerLook(!up);
  }

  // ---- your turn ----

  async function wheel(at?: number): Promise<void> {
    const { exposure, edge } = show;
    // Where a person has to start braking. Or the moment they were looking at, if there was still a way out.
    const fair = Math.min(edge - 1, passed(exposure.drive, exposure.road.curve.start - show.facts.person) - 0.4);
    const from = Math.max(0, at ?? (knobs.sliced > 0.5 && visit.goal <= edge ? visit.goal : fair));
    enter('wheel');
    page.say(words.takeOver(matchMedia('(hover: hover)').matches));
    page.offer(null, { text: 'Back to the picture', run: () => void back() });
    // Keys are for driving now, so they shouldn't land on a button.
    studio.canvas.focus({ preventScroll: true });
    putCar(from);
    turn.start(from);
    void motion.to({ lift: 0, tries: 0, drive: 0, band: 0, thread: 0, sliced: 0, focus: 0, yours: 1.1, flash: 0.12 }, 1.5);
    await motion.eye(() => turn.view(), 1.7);
  }

  /** Where the car is shown after your drive: where it came to rest, or still on its way round if you made it. */
  function endOf({ whole, stayed }: Result): CarState {
    const last = (whole.frames - 1) * whole.dt, seen = stayed ? Math.min(last, passed(whole, show.exposure.road.curve.start + 22)) : last;
    return stateAt(whole, seen / whole.dt);
  }

  function ended(result: Result): void {
    const { whole, stayed, began, run } = result, { exposure, edge } = show;
    visit.drove = result;
    enter('after');
    page.say(words.drove(show.facts, run, stayed, visit.place.real?.leftHand ?? false));
    void motion.to({ tries: 0.07, drive: 0.35, yours: 3, flash: 0.8, band: 0, thread: 0 }, 1.8);
    const seen = stayed || whole.leftLaneAt === null ? endOf(result) : stateAt(whole, whole.leftLaneAt / whole.dt);
    void motion.eye(() => craneView(exposure, seen, show.shape()), 2.4);

    const again: Act = { text: 'Try again', run: () => void wheel(began) }, picture: Act = { text: 'See the whole picture', run: () => void back() };
    const sooner: Act = { text: 'Start a second sooner', run: () => void wheel(began - 1) }, hardest: Act = { text: 'Try it from the last chance', run: () => void wheel(edge) };
    const harder = show.facts.crashes && exposure.chance.t !== null && began < edge - 0.3;
    if (stayed) page.offer(picture, harder ? hardest : again);
    else page.offer(again, ...(began > 0.4 ? [sooner] : []), picture);
  }

  async function back(): Promise<void> {
    turn.stop();
    enter('look');
    putCar(show.edge);
    void motion.to({ lift: 1, tries: 1, drive: 1, yours: visit.drove ? 1.3 : 0, flash: 1, band: 1, thread: THREAD }, 2.2);
    page.say(words.settled(show.facts, visit.guess));
    offerLook(false);
    await motion.eye(() => show.rest(), 2.2);
  }

  // ---- every picture ----

  /** Left alone, the sculpture turns very slowly, then comes to rest. */
  function drifts(dt: number): boolean {
    const idle = (visit.untouched += dt);
    if (visit.mode !== 'look' || knobs.lift < 0.9 || calm() || idle < 1.5 || idle > 24) return false;
    const pace = Math.min(1, (idle - 1.5) / 3) * Math.min(1, (24 - idle) / 4);
    turned.turn += dt * 0.035 * pace * Math.cos((drift += dt * 0.22));
    return true;
  }
  /** The flat photo has to show the car while it's dragged back, and after the answer also where a person has to brake and your guess. */
  function reach(): Show['reach'] {
    if (visit.mode !== 'guess' && visit.mode !== 'look') return null;
    const { facts } = show, car = show.carAt(knobs.t).s;
    if (visit.mode === 'guess') return { s: car, strips: false };
    const back = Math.max(visit.guess ?? 0, facts.crashes && facts.person <= facts.room ? facts.person : 0);
    return { s: Math.min(car, facts.road.curve.start - back), strips: true };
  }
  /** A cut that's been let go stays a moment to be read. Then the answer comes back. */
  function heals(): boolean {
    if (visit.mode !== 'look' || visit.cutting || knobs.sliced < 1) return false;
    if (visit.untouched > READ) {
      visit.untouched = 0;
      settle();
    }
    return true;
  }
  /** Until someone takes hold of the car, it rolls back a little now and then and returns, to show that it can. */
  function beckons(): boolean {
    if (visit.mode !== 'guess' || hands.moved || calm()) return false;
    const at = visit.untouched % 5.5 - 1.4;
    visit.goal = crashedAt() - (at > 0 && at < 1.7 ? 0.9 * Math.sin((Math.PI * at) / 1.7) ** 2 : 0);
    return true;
  }
  /** The car goes where it's pulled, a touch behind the finger. When nobody's cutting, it rides on the edge of the sculpture. */
  function follows(dt: number): boolean {
    if (visit.mode !== 'guess' && visit.mode !== 'look') return false;
    const riding = visit.mode === 'look' && !visit.cutting && knobs.sliced < 0.01;
    if (riding) visit.goal = show.edge;
    const gap = visit.goal - knobs.t;
    if (Math.abs(gap) < 0.002) return false;
    knobs.t += gap * (calm() || (riding && Math.abs(gap) < 0.2) ? 1 : 1 - Math.exp(-dt * 16));
    return true;
  }

  return {
    show, visit, begin, goTo,
    get answered() { return visit.mode === 'look' || visit.mode === 'wheel' || visit.mode === 'after'; },
    pull: pulling.pull,
    rest: (name, value) => void pulling.rest(name, value),
    retell() {
      for (const strip of Object.values(strips)) strip.refresh();
      if (visit.mode === 'guess' || visit.mode === 'opening') page.say(words.opening({ ...visit.place, setup: visit.setup }, lines, visit.friend?.name));
      if (visit.mode === 'look') page.say(words.settled(show.facts, visit.guess));
    },

    update(dt) {
      if (!show.ready) return false;
      const busy = [turn.on, drifts(dt), hands.update(dt), heals(), beckons(), follows(dt)];
      page.hint(visit.mode === 'look' && knobs.lift > 0.9 && !visit.cuts && visit.untouched > 1);
      if (turn.on) turn.update(dt);
      if (turn.moving) page.say(null);
      // While the shutter is open the car really drives, and its lights draw the first lines.
      if (visit.mode === 'opening') knobs.t = Math.min(crashedAt(), knobs.open * show.exposure.timing.shutter);
      busy.push(show.apply(dt, !turn.on && visit.mode !== 'after'));
      if (turn.on) {
        if (!motion.travelling) Object.assign(studio.view, turn.view());
      } else {
        const mine = visit.mode === 'after' && visit.drove, car = mine ? endOf(mine) : show.carAt(knobs.t);
        studio.park(car, mine ? 0 : knobs.t, { brake: Math.min(1, car.brake * 5), head: 0.7, beam: 0.8 });
      }
      show.reach = reach();
      page.side(show.wordsLeft || knobs.lift < 0.5 ? 'left' : 'right');
      tags.light(visit, hands.moved);
      return busy.some(Boolean);
    },
    drawn() {
      if (show.ready) tags.hang(visit, hands.moved);
    },
  };
}
