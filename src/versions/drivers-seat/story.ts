import {
  driveSeconds, formatSeconds, formatSpeed, mphToMps, mpsToMph, splice, STRIDE, startState, stateAt,
  type Drive, type Road, type Setup, type Sim,
} from '../../core/sim';
import type { Stage } from '../../core/world';
import { about, easySpeed, frameAt, homeFree, nearestSlide, openCase, sameSetup, solve, type Answer, type Case } from './drive/case';
import { makeFilms, type Film, type Films } from './drive/film';
import { yourHands, type Controls } from './drive/hands';
import { makeTape, type Tape } from './drive/tape';
import { isOff, STOPPING, type Place } from './place';
import type { Ghost } from './roadside/ghost';
import type { Act, Message } from './unit';
import { beforeCurve, far, footwork, gap, inches, onSurface, proof, theGap, whatWentWrong } from './words';

/** What a friend's link asks: their road, their setting, and where they said the last chance was. */
export interface Friend { name: string; metres: number | null }

/** Where things stand, for the link and the sign someone can send. Distances are in metres before the curve. */
export interface Result {
  setup: Setup;
  /** They've seen the answer, so it isn't a secret any more. */
  known: boolean;
  metres: number | null;
  /** Where holding the brake and nothing else is still enough. */
  brakeMetres: number | null;
  guessMetres: number | null;
}

type Mode =
  | 'parked' // waiting for a first tap, for people who asked for less motion
  | 'rolling' // someone is driving, or nobody is and the car does it
  | 'stopping' // off the road, and time is running out
  | 'stopped' // time stands still and can be pulled
  | 'reeling' // time is being pulled for you
  | 'looking' // the answer is on the road in front of you
  | 'watching' // the search's own hands are driving
  | 'clear'; // it's safe, and the car rolls on by itself

export interface Story {
  readonly mode: Mode;
  readonly setup: Setup;
  readonly result: Result;
  readonly road: Road;
  /** How fast time is running. 1 is normal, 0 stopped, less than 0 backwards. */
  readonly pace: number;
  readonly moment: ReturnType<Tape['at']>;
  /** The numbers for this road at this setting. */
  found(): Promise<{ last: number | null; hopeless: number | null; brakes: number | null; tried: number }>;
  /** Moves everything on by one picture. */
  update(dt: number): void;
  /** They touched the steering or the brake. */
  touched(): void;
  /** They tapped while time was being pulled for them, so it gets there at once. */
  hurry(): void;
  speed(mph: number, done: boolean): void;
  grip(grip: number, done: boolean): void;
  /** The lever, from -1 to 1, and the windshield, in seconds. */
  pull(amount: number): void;
  drag(seconds: number): void;
  slide(share: number): void;
  /** A new road, right after the stage has loaded it. `short` leaves out most of the quiet drive up to the curve. */
  begin(road: Road, setup: Setup, friend?: Friend | null, short?: boolean): void;
}

export interface Around {
  stage: Stage;
  place: Place;
  sim: Sim;
  controls: Controls;
  touch: boolean;
  calm: boolean;
  show(message: Message): void;
  time(share: number, words: string): void;
  /** A gust of snow over the glass, to hide a jump. */
  gust(then: () => void): void;
  pickRoad(): void;
  send(): void;
  ghost(): Promise<Ghost>;
  thump(strength: number): void;
  /** How many metres ahead of you a sign beside the road looks biggest without leaving the picture. */
  sight(): number;
  /** The setting changed by itself, so the dials have to follow. */
  dialled(): void;
  /** True on a road from the map, where only the bend is real. */
  real(): boolean;
}

/** Room to react on a second go, in seconds: before the last chance, and before where just braking is enough. */
const ROOM = 3.5, REACT = 2.7;
/** How far ahead of you the ghost drives, in seconds. */
const GHOST = 1.1;
/** Where the car waits when there's no sign to look at, in metres before the curve. */
const VIEW = 66;
/** Seconds of road before the curve on a shorter drive. */
const SHORT = 6.5;
/** How long before the sign the perfect hands are shown from, in seconds. */
const BEFORE = 1.5;
/** Said once about every road from the map. */
const REALLY = 'The bend is real. The scenery isn’t.';
/** Seconds the first hint stays up. */
const HINT = 4;

export function makeStory(around: Around): Story {
  const { stage, place, sim, controls } = around;
  const setup: Setup = { speed: mphToMps(35), grip: 0.12 };
  let whole = place.road, it: Case = openCase(whole, setup), answer: Answer | null = null;
  let asked = 0, answered = 0, waiting: (() => void) | null = null;

  let tape = makeTape(it.road, setup.grip), moment = tape.at(0), mode: Mode = 'rolling', now = 0, want = 0, pace = 1, lever = 0, pulled = false;
  let reel: { from: number; to: number; at: number; seconds: number; meanwhile?(): void; then(): void } | null = null;
  let pause: { left: number; then(): void } | null = null, seam: { x: number; y: number; psi: number; steer: number; u: number } | null = null;

  let friend: Friend | null = null, guess: number | null = null, known = false;
  /** This drive: when it was taken over, how many there have been, and what the hands and feet did. */
  let from = 0, tries = 0, braked: number | null = null, steered = 0, letGo = false;
  let since = 0, hinted = false, aimed = false, checked = 0;
  let films: { of: Answer; made: Promise<Films | null> } | null = null, showing: Film | null = null, foot = '', footAt = 0, watched = false;
  let ghost: Ghost | null = null, ghostWay: Drive | null = null, ghostNow = 0;

  const hands = () => yourHands(it.road, setup.grip, controls);
  const before = (s: number) => it.road.curve.start - s;

  // ---- the answer ----
  function ask(exact: boolean) {
    const mine = it, stamp = ++asked;
    void solve(sim, mine, exact).then((found) => {
      // A quick answer for where the dial just was still shows. It carries its own setting, so nothing gets mixed up.
      if (!found || stamp < answered || mine.road !== it.road || (exact && mine !== it)) return;
      answered = stamp;
      answer = found;
      if (mode === 'looking') {
        look();
        if (exact) settle();
      }
      waiting?.();
      waiting = null;
    });
  }

  /** Waits until the search has the full answer for this drive. */
  function once(then: () => void) {
    if (!sameSetup(it.setup, setup)) {
      const next = openCase(whole, setup);
      if (next.road.curve.start !== it.road.curve.start) place.about(next.road);
      else next.road = it.road;
      it = next;
      ask(true);
    } else if (answer?.of !== it && asked === answered) ask(true);
    if (answer?.of === it && answer.exact) return then();
    waiting = () => once(then);
    around.show({ say: 'Working it out.', more: 'Trying thousands of ways to drive it.' });
  }

  const marked = () => ({
    last: answer?.last ?? null, hopeless: answer?.hopeless ?? null, brakes: answer?.brakes?.s ?? null, guess,
    friend: friend && friend.metres !== null ? it.road.curve.start - friend.metres : null,
  });
  const plan = (you = guess) => {
    const marks = marked();
    return { road: it.road, ...marks, guess: you, friend: friend && marks.friend !== null ? { s: marks.friend, name: friend.name } : null };
  };

  const DRIVE: Act = { label: 'Drive it', main: true, run: () => again() }, FOLLOW: Act = { label: 'Follow a ghost car', run: () => void follow() };
  const WATCH: Act = { label: 'Watch perfect hands', run: () => watch(false) };
  const SHOW: Act = { label: 'Show the last chance', main: true, run: () => reveal() }, REAL: Act = { label: 'Drive a real road', run: around.pickRoad };

  /** Seeing it done comes first. After that, doing it. */
  const choices = (): Act[] => (watched ? [DRIVE, WATCH] : [{ ...WATCH, main: true }, { ...DRIVE, main: false }]);

  /** What the screen says while the answer stands on the road. Every number comes with the setting it was found for. */
  function look() {
    if (!answer) return;
    place.mark(marked(), friend?.name);
    const { speed, grip } = answer.of.setup, { last, hopeless, exact, tried } = answer, at = `${formatSpeed(speed)} ${onSurface(grip)}`;
    if (!answer.of.slides) return holds(at);
    if (last === null && !exact) return around.show({ say: 'Working it out.', more: 'Trying thousands of ways to drive it.' });
    if (last === null) {
      return around.show({ say: 'No last chance here.', more: it.from < 2
        ? `Our piece of this road starts ${far(it.road.curve.start)} before the curve. At ${formatSpeed(speed)} that isn’t enough to slow down in. Come in slower.`
        : `At ${formatSpeed(speed)} we tried ${tried.toLocaleString('en-US')} ways on this stretch of road and none worked. Come in slower.`, acts: [DRIVE] });
    }
    const metres = before(last), limit = hopeless === null ? '' : ` ${proof(before(hopeless))}`;
    if (guess === null) {
      const where = metres > 1.5 ? 'Before the curve' : beforeCurve(metres).replace(/^./, (c) => c.toUpperCase());
      return around.show({ say: `Last chance: ${metres > 1.5 ? far(metres) : metres < -1.5 ? 'in the curve' : 'the first bit of curve'}`, more: `${where}, at ${at}.${limit}`, plan: plan(), acts: choices() });
    }
    const theirs = friend && friend.metres !== null ? ` ${friend.name} said ${beforeCurve(friend.metres)}.` : '';
    around.show({ say: theGap(before(guess), metres), more: `The last chance was ${beforeCurve(metres)}.${theirs || limit}`, plan: plan(), acts: choices() });
  }

  const holds = (at: string) => {
    const icier = nearestSlide(whole, setup);
    around.show({
      say: 'No slide this time.', more: `${at} gets around this curve.`,
      acts: icier
        ? [{ label: icier.grip < setup.grip ? 'Make it icier' : 'Make it faster', main: true, run: () => change(icier) }, { label: 'Again', run: restart }]
        : [{ label: 'Again', main: true, run: restart }],
    });
  };

  /** Where to sit so that something beside the road stands large in the headlights. */
  const facing = (s: number) => tape.when(s - around.sight());

  /**
   * The answer, as a trip. It starts at their mark and rolls backwards up the road, counting, and it keeps going.
   * It stops at the last chance, and then goes on to where an ordinary foot on the brake would have had to start.
   */
  function reveal() {
    once(() => {
      known = true;
      const { last, hopeless, brakes } = answer!, mark = guess;
      rejoin(() => {
        place.verse(setup, it.from, around.real() ? whole.name : undefined);
        place.mark(marked(), friend?.name);
        place.showMarks(true);
        if (last === null) return reelTo(tape.when(before(VIEW)), 1.6, arrive);
        const second = () => {
          if (!brakes) return;
          pause = { left: 4.2, then: () => reelTo(facing(brakes.s), 1.2 + (last - brakes.s) / 11, () => {
            mode = 'looking';
            around.show({
              say: 'Just braking? Start here.', more: `Holding the brake and nothing else takes ${far(before(brakes.s))}. Only perfect hands can wait until ${far(before(last))}.`,
              plan: plan(), acts: choices(),
            });
          }) };
        };
        const stop = () => {
          arrive();
          // Both worked out while nothing moves, in case they ask.
          void around.ghost();
          void rehearse();
          second();
        };
        if (mark === null || mark < last + 3) return reelTo(facing(last), 2.4, stop);
        reelTo(facing(mark), 1.5, () => {
          around.show({ say: 'You said here.', more: `${beforeCurve(before(mark)).replace(/^./, (c) => c.toUpperCase())}.`, ahead: true });
          pause = { left: 1.3, then: () => reelTo(facing(last), Math.max(3, Math.min(8, 2.6 + (mark - last) / 12)), stop, () => {
            const here = moment.s + around.sight();
            if (mark - here < 1.5) return;
            around.show({ say: `${far(mark - here)} back`, more: hopeless !== null && here > hopeless ? 'Still too late, for any car.' : 'No way out found from here either.', big: true, ahead: true, quiet: true });
          }) };
        });
      });
    });
  }

  const arrive = () => {
    mode = 'looking';
    look();
  };

  /** After a dial is let go, the car rolls to where the sign stands right in front of it. */
  function settle() {
    if (!answer || answer.last === null || guess !== null) return;
    const to = facing(answer.last);
    reelTo(to, Math.min(1.4, 0.4 + Math.abs(now - to) * 0.35), arrive);
  }

  // ---- moving through time ----
  function reelTo(t: number, seconds: number, then: () => void, meanwhile?: () => void) {
    mode = 'reeling';
    pause = null;
    stage.freeze(true);
    reel = { from: now, to: t, at: 0, seconds: around.calm ? 0.01 : seconds, then, meanwhile };
  }

  /** Puts the drive the answer is about on the tape, from the same place on the road. What differs fades out on the way. */
  function rejoin(then: () => void) {
    const { x, y, psi, steer, u, s } = moment, next = makeTape(it.road, it.setup.grip);
    next.load(it.drive);
    const t = next.when(s), there = next.at(t), apart = Math.hypot(x - there.x, y - there.y);
    const gap = { x: x - there.x, y: y - there.y, psi: psi - there.psi, steer: steer - there.steer, u: u - there.u };
    const swap = () => {
      tape = next;
      now = want = t;
      stage.setDrive(it.drive);
      then();
    };
    mode = 'reeling';
    reel = pause = seam = null;
    if (apart > 5) return around.gust(swap);
    seam = gap;
    swap();
  }

  function launch(t: number) {
    Object.assign(controls, { taken: true, cruise: setup.speed, brake: 0 });
    tape.takeOver(t, hands());
    stage.cutAfter(t);
    stage.freeze(false);
    now = from = t;
    pace = around.calm ? 1 : 0.15;
    aimed = letGo = false;
    hinted = true;
    braked = null;
    steered = checked = 0;
    tries++;
    mode = 'rolling';
  }

  function tryHere() {
    if (!known) guess = tape.at(now).s;
    launch(now);
  }

  /** Go at it again with a fair run-up. */
  function again() {
    once(() => rejoin(() => {
      const last = answer!.last, brakes = answer!.brakes?.s;
      const t = last === null ? tape.when(before(VIEW * 2)) : Math.min(tape.when(last) - ROOM, brakes === undefined ? Infinity : tape.when(brakes) - REACT);
      place.mark(marked(), friend?.name);
      place.showMarks(known);
      reelTo(Math.max(0, t), Math.min(1.6, 0.4 + Math.abs(now - t) * 0.25), () => launch(Math.max(0, t)));
    }));
  }

  /** A car that does nothing but brake where that's still enough, for someone to copy. Or the search's way, where braking never is. */
  async function follow() {
    const mine = answer;
    if (!mine || mine.last === null) return;
    pause = null;
    around.show({ say: 'Here it comes.', more: 'Watch its tail lights, and brake when it does.', plan: plan() });
    ghost = await around.ghost();
    if (answer !== mine) return;
    const { drive } = mine.of;
    ghostWay = mine.brakes ? splice(drive, frameAt(drive, mine.brakes.s), mine.brakes.drive) : splice(drive, frameAt(drive, mine.last), mine.way!);
    ghostNow = 0;
    again();
  }

  // ---- watching it done ----
  function rehearse(): Promise<Films | null> {
    const mine = answer!;
    if (films?.of !== mine) films = { of: mine, made: makeFilms(sim, mine) };
    return films.made;
  }

  /** The search's own way out, from your seat. Or the same hands a car length later. */
  function watch(late: boolean) {
    once(async () => {
      const mine = answer!, both = await rehearse();
      if (answer !== mine || !both) return;
      const film = late ? both.late! : both.made;
      pause = ghostWay = null;
      rejoin(() => {
        place.showMarks(true);
        const t = Math.max(0, film.from - BEFORE);
        reelTo(t, Math.min(1.8, 0.5 + Math.abs(now - t) * 0.25), () => {
          tape.load(film.drive);
          stage.cutAfter(t);
          Object.assign(controls, { taken: true, cruise: null, brake: 0 });
          pace = around.calm ? 1 : 0.15;
          showing = film;
          foot = '';
          footAt = 0;
          watched = true;
          mode = 'watching';
        });
      });
    });
  }

  /** One more picture of the film. Where it comes closest to the line, time slows down enough to see it. */
  function play(dt: number) {
    const film = showing!, close = film.drive.leftLaneAt === null && Math.abs(now - film.closestAt) < 0.7;
    const goal = close && !around.calm ? 0.4 : 1;
    pace += (goal - pace) * (1 - Math.exp(-4 * dt));
    now = Math.min(film.until, tape.seconds, now + dt * pace);
    moment = tape.at(now);
    stage.addMoment(moment);
    const { road, setup: on } = it, room = film.room(now), out = film.drive.leftLaneAt;
    // Told a little at a time, so the words can be read.
    if ((footAt -= dt) <= 0) {
      const next = footwork(moment, on.grip);
      if (next !== foot) [foot, footAt] = [next, 0.7];
    }
    const skip: Act[] = out === null ? [{ label: 'Skip', run: () => around.gust(() => made(film)) }] : [];
    if (now < film.from) around.show({ say: 'Hands off.', more: `The computer takes over ${out === null ? 'at' : 'just past'} the sign.`, ahead: true, acts: skip });
    else around.show({ say: room > 0 ? `${inches(room)} left`.replace('under', 'Under') : 'Over the line', more: `To the edge of your lane. ${foot}`, big: true, quiet: true, ahead: true, acts: skip });
    if (out === null) return void (now >= film.until && made(film));
    if (now > out && isOff(road, moment.n, moment.u, now - out)) slideOff(out);
    else if (now >= Math.min(film.until, tape.seconds)) tooLate();
  }

  /** It held. The car rolls on by itself while the screen says by how much. */
  function made(film: Film) {
    if (showing !== film) return;
    const mine = answer!;
    showing = null;
    controls.cruise = easySpeed(it.road, setup);
    now = film.until;
    tape.takeOver(now, hands());
    moment = tape.at(now);
    mode = 'clear';
    void rehearse().then((both) => {
      if (mode !== 'clear' || answer !== mine) return;
      const say = `Made it, with ${inches(film.closest)} to spare.`;
      if (!both?.late) return around.show({ say, more: 'It took every move of the wheel and the brake just right.', plan: plan(null), acts: [DRIVE] });
      around.show({
        say, more: `Now the same hands, starting ${both.by === null ? 'one car length' : far(both.by)} later.`,
        plan: plan(null), acts: [{ label: 'Show me', main: true, run: () => watch(true) }, { ...DRIVE, main: false }],
      });
    });
  }

  function tooLate() {
    void rehearse().then((both) => {
      if (!both) return;
      showing = null;
      mode = 'stopped';
      want = now;
      stage.freeze(true);
      around.show({
        say: both.by === null ? 'One car length later.' : `${far(both.by)} later.`,
        more: `Same hands, same ice. We tried ${both.tried.toLocaleString('en-US')} other ways from there and none worked.`,
        plan: plan(null), acts: [{ ...DRIVE, label: 'Your turn' }, { label: 'Watch again', run: () => watch(false) }],
      });
    });
  }

  // ---- what happens on the road ----
  function stopped() {
    if (showing) return tooLate();
    mode = 'stopped';
    want = now;
    if (tries === 0) {
      pulled = false;
      around.show({
        say: 'When could you still have saved it?',
        more: around.touch ? 'Drag the windshield to pull time back to the last moment.' : 'Pull the lever, or drag the windshield, back to the last moment.',
        time: true,
      });
      around.time(1, formatSeconds(now));
      return;
    }
    if (braked !== null) place.flag(it.road.curve.start - braked, false);
    once(() => {
      const { last, hopeless, brakes } = answer!, of = (s: number | null | undefined) => (s == null ? null : before(s));
      const wrong = whatWentWrong({ from: before(tape.at(from).s), braked, steered: steered > 0.5, letGo, last: of(last), hopeless: of(hopeless), brakes: of(brakes?.s), known });
      ghostWay = null;
      if (known) return around.show({ ...wrong, plan: plan(braked === null ? null : it.road.curve.start - braked), acts: [{ ...DRIVE, label: 'Try again' }, FOLLOW] });
      around.show({ ...wrong, time: true, acts: [SHOW, { label: 'Go back further', run: () => reelTo(from, 0.9, () => {
        mode = 'stopped';
        want = now;
        pulled = true;
        tell();
      }) }] });
    });
  }

  /** The screen while time is being pulled. */
  function tell() {
    const left = Math.max(0, (tape.leftLaneAt ?? now) - now), where = beforeCurve(before(tape.at(now).s)).replace(/^./, (c) => c.toUpperCase());
    // After a try, only the part before it is still the same drive.
    const same = !tries || now < from + 0.05, can = left > 0.05 && same;
    around.show({
      say: left > 0.05 ? `${left.toFixed(1)} s before you slid off` : 'Already off the road',
      more: !same ? 'Keep going, back past your last try.' : !can ? 'Keep pulling.' : tries ? `${where}.` : `${where}. Is this the last moment?`,
      time: true, quiet: true,
      acts: can ? [{ label: 'Drive from here', main: true, run: tryHere }] : known ? [{ ...DRIVE, label: 'Try again' }] : tries ? [{ ...SHOW, main: false }] : [],
    });
  }

  /** Slow enough now. The car takes itself around the curve while the screen says how it went. */
  function cleared() {
    mode = 'clear';
    controls.cruise = easySpeed(it.road, setup);
    ghostWay = null;
    place.homeAhead(moment.s);
    const mine = braked;
    if (mine !== null) place.flag(it.road.curve.start - mine, true);
    const { slides } = sameSetup(it.setup, setup) ? it : openCase(whole, setup);
    if (!slides) return holds(`${formatSpeed(setup.speed)} ${onSurface(setup.grip)}`);
    if (known) {
      return once(() => {
        const { last, brakes } = answer!, room = mine === null || last === null ? 0 : gap(mine, before(last));
        const beat = brakes !== null && mine !== null && gap(before(brakes.s), mine) > 0, more = room > 0 ? ` Perfect hands could wait ${room} ft longer.` : ' That’s as late as it gets.';
        around.show({
          say: beat ? 'Later than just braking.' : 'You made it.',
          more: mine === null ? 'You never even braked.' : `You braked ${far(mine)} out.${more}`,
          plan: mine === null ? undefined : plan(it.road.curve.start - mine),
          acts: room > 0 ? [{ label: 'Brake later', main: true, run: again }, WATCH] : [{ ...REAL, main: true }, { label: 'Again', run: again }],
        });
      });
    }
    if (mine !== null) guess = it.road.curve.start - mine;
    const spot = mine === null ? 'You never even braked. An ordinary driver slides off here.' : `You braked ${beforeCurve(mine)}.`;
    if (tries === 0) {
      return around.show({
        say: 'You made it.', more: mine === null ? spot : `${spot} What if you hadn’t?`,
        acts: [{ label: 'See what happens', main: true, run: () => around.gust(skipAhead) }, { ...SHOW, main: false }],
      });
    }
    around.show({ say: 'You made it.', more: mine === null ? spot : `${spot} How much later could you have left it?`, acts: [SHOW, REAL] });
  }

  /** The same drive with nobody braking, already at the end of it. */
  function skipAhead() {
    if (!sameSetup(it.setup, setup)) it = openCase(whole, setup);
    const { drive, road } = it, left = drive.leftLaneAt!, until = Math.min(drive.frames, Math.round((left + 1.1) / drive.dt));
    place.about(road);
    place.verse(setup, it.from, around.real() ? whole.name : undefined);
    guess = null;
    tries = 0;
    tape = makeTape(road, setup.grip);
    tape.load({ ...drive, frames: until, data: drive.data.slice(0, until * STRIDE) });
    stage.setDrive(tape.asDrive());
    stage.freeze(true);
    now = tape.seconds;
    place.aimPunch(stateAt(drive, Math.max(0, (left - 2) / drive.dt)), setup);
    stopped();
  }

  function restart() {
    around.gust(() => story.begin(whole, { ...setup }, friend));
  }
  /** Another setting, and straight back on the road. */
  function change(next: Setup) {
    Object.assign(setup, next);
    around.dialled();
    around.gust(() => story.begin(whole, { ...setup }, friend, true));
  }

  // ---- turning the dials ----
  /** Works the drive out again for new settings. The car stays where it is, and the signs slide along the road past it. */
  function retune(done: boolean, cut = false) {
    let next = done ? openCase(whole, setup) : it;
    if (done && next.road.curve.start !== it.road.curve.start) {
      // At another speed, another bend can be the one that throws the car off. Then the story is about that one.
      if (!cut) return around.gust(() => retune(true, true));
      place.about(next.road);
    } else next = { ...next, road: it.road };
    it = about(next.road, setup, cut ? next.from : Math.min(next.from, moment.s));
    guess = null;
    reel = pause = seam = ghostWay = showing = null;
    tape = makeTape(it.road, setup.grip);
    tape.load(it.drive);
    stage.setDrive(null);
    stage.freeze(false);
    place.unflag();
    place.hideVerse();
    place.showMarks(true);
    now = want = tape.when(cut ? before(VIEW) : moment.s);
    mode = 'looking';
    look();
    ask(done);
  }

  function dialled(done: boolean) {
    if (mode === 'rolling' || mode === 'parked') return tries ? undefined : place.reword(setup);
    if (mode === 'stopping') return;
    // Before they've guessed, a new setting means driving it. The answer stays a secret.
    if (!known) return void (done && around.gust(() => story.begin(whole, { ...setup }, friend, true)));
    if (mode === 'clear' || mode === 'stopped' || mode === 'watching') return void (done && around.gust(() => retune(true, true)));
    retune(done);
  }

  const story: Story = {
    get mode() { return mode; },
    get setup() { return setup; },
    get road() { return it.road; },
    get pace() { return pace; },
    get moment() { return moment; },
    get result() {
      return { setup: { ...setup }, known, metres: known && answer?.last != null ? before(answer.last) : null, brakeMetres: known && answer?.brakes ? before(answer.brakes.s) : null, guessMetres: guess === null ? null : before(guess) };
    },

    begin(next, settings, challenger = null, short = false) {
      Object.assign(setup, settings);
      whole = next;
      it = openCase(next, setup);
      if (short) it = about(it.road, setup, Math.max(it.from, before(SHORT * setup.speed)));
      friend = challenger;
      place.use(it.road);
      stage.setGrip(setup.grip);
      stage.setDrive(null);
      stage.freeze(false);
      Object.assign(controls, { steer: 0, brake: 0, gas: 0, taken: false, cruise: setup.speed });
      tape = makeTape(it.road, setup.grip);
      tape.start(startState(it.road, setup, it.from), hands());
      answer = guess = braked = waiting = null;
      reel = pause = seam = ghostWay = showing = null;
      now = from = tries = steered = checked = 0;
      aimed = hinted = known = letGo = watched = false;
      pace = 1;
      moment = tape.at(0);
      place.verse(setup, it.from, around.real() ? whole.name : undefined);
      stage.view.settle();
      mode = around.calm ? 'parked' : 'rolling';
      if (mode === 'parked') around.show({ say: 'Ready when you are.', more: 'Nothing moves until you start.', acts: [{ label: 'Start driving', main: true, run: () => { mode = 'rolling'; hint(); } }] });
      else hint();
    },

    async found() {
      const there = answer?.of === it && answer.exact ? answer : await solve(sim, it, true), of = (s: number | null | undefined) => (s == null ? null : before(s));
      return { last: of(there?.last), hopeless: of(there?.hopeless), brakes: of(there?.brakes?.s), tried: there?.tried ?? 0 };
    },

    touched() {
      if (mode !== 'rolling' || controls.taken) return;
      controls.taken = true;
      since = Math.max(since, HINT - 1.2);
    },
    hurry() {
      if (mode === 'reeling' && reel) reel.at = 1;
      else if (pause) pause.left = 0;
    },

    speed(mph, done) {
      setup.speed = mphToMps(mph);
      if (mode === 'rolling' && controls.cruise !== null) controls.cruise = setup.speed;
      dialled(done);
    },
    grip(grip, done) {
      setup.grip = grip;
      stage.setGrip(grip, 0.25);
      if (mode === 'rolling') tape.change({ grip }, hands());
      dialled(done);
    },
    pull(amount) {
      lever = amount;
    },
    drag(seconds) {
      if (mode !== 'stopped') return;
      want = Math.max(0, Math.min(tape.seconds, want + seconds));
      pulled = true;
    },
    slide(share) {
      if (mode !== 'stopped') return;
      want = share * tape.seconds;
      pulled = true;
    },

    update(dt) {
      const was = now;
      if (mode === 'rolling' || mode === 'clear') roll(dt);
      else if (mode === 'stopping') runOut(dt);
      else if (mode === 'watching') play(dt);
      else if (mode === 'stopped') {
        if (lever) {
          want = Math.max(0, Math.min(tape.seconds, want - Math.sign(lever) * lever * lever * 4.2 * dt));
          pulled = true;
        }
        now += (want - now) * (1 - Math.exp(-16 * dt));
        if (Math.abs(want - now) < 0.002) now = want;
        if (pulled) {
          if (now !== was) tell();
          around.time(now / Math.max(0.01, tape.seconds), `${Math.max(0, (tape.leftLaneAt ?? now) - now).toFixed(1)} seconds before you slid off`);
        }
      } else if (mode === 'reeling' && reel) wind(dt);
      if (mode === 'stopped' || mode === 'reeling' || mode === 'looking' || mode === 'parked') {
        pace = dt && mode !== 'looking' ? (now - was) / dt : 0;
        if (pause && !reel && (pause.left -= dt) <= 0) {
          const { then } = pause;
          pause = null;
          then();
        }
        moment = tape.at(now);
        if (seam) blend(reel ? 1 - ease(reel.at) : 1);
        stage.setTime(now);
      }
      place.update(dt);
      haunt(dt);
    },
  };

  const ease = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

  function blend(share: number) {
    const { x, y, psi, steer, u } = seam!;
    moment.x += x * share;
    moment.y += y * share;
    moment.psi += psi * share;
    moment.steer += steer * share;
    moment.u += u * share;
  }

  function wind(dt: number) {
    const mine = reel!;
    mine.at = Math.min(1, mine.at + dt / mine.seconds);
    now = mine.from + (mine.to - mine.from) * ease(mine.at);
    mine.meanwhile?.();
    if (mine.at < 1) return;
    reel = seam = null;
    moment = tape.at(now);
    stage.freeze(false);
    mine.then();
  }

  /** Someone is driving. */
  function roll(dt: number) {
    pace = Math.min(1, pace + dt / 0.9);
    steady(dt * pace);
    tape.drive(dt * pace);
    now = tape.seconds;
    moment = tape.at(now);
    stage.addMoment(moment);
    if (mode === 'clear') return;
    const { s, n, u } = moment, { road } = it;
    steered = Math.max(steered, Math.abs(controls.steer));
    // Their foot, not the car's brakes, which ease off by themselves in a turn.
    if (controls.brake > 0.02) {
      braked ??= before(s);
      letGo = false;
    } else if (braked !== null) {
      // A tap that barely slowed the car doesn't count as braking.
      if (u > 0.94 * setup.speed) braked = null;
      else letGo = true;
    }
    if (!aimed && s > road.curve.start - 22) {
      aimed = true;
      place.aimPunch(moment, setup);
      // The search gets a head start, so the answer is there by the time they ask.
      if (sameSetup(it.setup, setup) && answer?.of !== it && asked === answered) ask(true);
    }
    if (tries) report();
    else if (!hinted && (since += dt) > HINT) {
      hinted = true;
      around.show({ say: road.name ?? 'Night drive', more: around.real() ? REALLY : 'Snow tonight. It all feels fine.', ahead: true });
    }
    if ((checked += dt) > 0.15) {
      checked = 0;
      // Only once they've slowed down. Before that, the car is about to show them what the curve does.
      if (controls.cruise === null && tape.leftLaneAt === null && homeFree(road, setup, moment)) return cleared();
    }
    if (tape.outcome === 'saved') return cleared();
    if (tape.outcome !== 'lost' || !isOff(road, n, u, now - tape.leftLaneAt!)) return;
    slideOff(tape.leftLaneAt!);
  }

  function slideOff(left: number) {
    mode = 'stopping';
    place.aimPunch(tape.at(Math.max(0, left - 0.02)), setup);
    since = 0;
    stage.freeze(true);
    around.thump(0.6);
  }

  /** The distance, live, where the hint used to be. */
  function report() {
    const left = before(moment.s);
    around.show({
      say: left > 1.5 ? `${far(left)} to the curve` : 'In the curve',
      more: braked !== null ? `You braked ${beforeCurve(braked)}. Keep holding.` : ghostWay ? 'Brake when the ghost does.' : around.touch ? 'Brake with the pedal.' : 'Hold to brake.',
      ahead: true, quiet: true,
    });
  }

  /** Off the road: time slows down to nothing in front of the last board. */
  function runOut(dt: number) {
    since += dt;
    const left = Math.max(0, 1 - since / STOPPING.seconds);
    pace = left ** (STOPPING.seconds / STOPPING.drive - 1);
    tape.drive(dt * pace);
    now = showing ? Math.min(tape.seconds, now + dt * pace) : tape.seconds;
    moment = tape.at(now);
    stage.addMoment(moment);
    place.holdPunch(moment, STOPPING.drive * left ** (STOPPING.seconds / STOPPING.drive));
    if (left > 0) return;
    pace = 0;
    stopped();
  }

  /** Keeps the car at the speed on the dial while it's being turned, and stops it before the road ends. */
  function steady(dt: number) {
    const { road } = it, end = (road.n - 1) * road.ds;
    if (mode === 'clear') {
      if (moment.s > end - 20 - (moment.u * moment.u) / (1.4 * setup.grip * 9.81)) controls.brake = 1;
      return;
    }
    if (controls.gas > 0) {
      // The first time down the road, the gas moves the speed it keeps. After that it's just gas, so a try stays the same drive.
      if (tries) return;
      setup.speed = Math.min(mphToMps(60), Math.max(setup.speed, moment.u) + 2.4 * dt);
      controls.cruise = setup.speed;
      place.reword(setup);
    }
    if (controls.cruise === null || tape.leftLaneAt !== null) return;
    const short = setup.speed - moment.u;
    if (Math.abs(short) > 0.25 && now - from > 0.1 && moment.s < road.curve.start) tape.change({ speed: moment.u + Math.sign(short) * Math.min(Math.abs(short), 7 * dt) }, hands());
  }

  /** The ghost drives a moment ahead of you, on a way that works. */
  function haunt(dt: number) {
    if (!ghost) return;
    let goal = 0;
    if (ghostWay && mode === 'rolling' && now + GHOST < driveSeconds(ghostWay)) {
      const state = stateAt(ghostWay, (now + GHOST) / ghostWay.dt);
      ghost.pose(state);
      goal = Math.max(0, Math.min(1, (Math.hypot(state.x - moment.x, state.y - moment.y) - 6) / 5));
    }
    ghostNow += (goal - ghostNow) * (1 - Math.exp(-5 * dt));
    ghost.show(ghostNow);
  }

  function hint() {
    since = 0;
    const how = around.touch ? 'Anywhere on the glass. The brake is on the right.' : 'Hold to brake. The arrow keys work too.';
    const real = around.real();
    around.show({ say: friend ? `${friend.name} sent you this road.` : real ? whole.name ?? 'A real road' : around.touch ? 'Slide to steer.' : 'Move to steer.', more: real && !friend ? REALLY : how, ahead: true });
  }

  return story;
}

/** "35 mph" for a speed in m/s, whole and sensible, for starting a real road at. */
export const usualSpeed = (limit: number | undefined): number => mphToMps(Math.max(25, Math.min(50, Math.round(mpsToMph(limit ?? mphToMps(35)) / 5) * 5)));
