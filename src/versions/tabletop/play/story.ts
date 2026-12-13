/**
 * What's happening on the table: the crash, the hand on the car, the guess, the answer, and the drives
 * somebody made themselves. It owns the car unless somebody is driving. The page listens and puts it into words.
 */
import {
  driveWith, F, mphToMps, ordinaryDriver, startState, STRIDE, stateAt, type Drive, type LastChance, type Road, type Setup,
} from '../../../core/sim';
import { HALF, OTHER } from '../model/land';
import type { Model } from '../model/model';
import { spotAt, spotOn, type Shape } from '../model/place';
import type { Try } from '../model/tries';
import { makeAsker } from './asker';
import { frameAlong, framesOn, join, nearestFrame, poseAt } from './clip';
import { byHand, guessRoom, layBend, layReal, lineUp, personNeeds, takeOver, type Course } from './course';
import { makeDealer, START } from './dealer';
import { makeFans } from './fans';
import { makeGlide } from './glide';
import { makePaint } from './paint';
import { makeRuns } from './runs';
import type { Guess, Phase, Run, Stage, Story } from './types';
import { feet } from './units';
import { gripAt } from './weather';

/** Metres onto the model where the crash starts playing, and the most seconds of it to show before the car is lost. */
const WAITS = 9;
const SHOWN = 4.6;
const LEAVES_HAND = 0.25;
const THREADS = matchMedia('(max-width: 700px)').matches ? 48 : 64;
/** Seconds: the longest to follow the car after a guess, the run back, a look at the last way out, and time to read the verdict. */
const [FOLLOW, RUN_BACK, LOOK, READ] = [2.6, 2.6, 2, 2.6];
/** The car catches a little on the edge of the red, so a hand can feel it. Seconds either side. */
const NOTCH = 0.07;
/** Own flags closer together than this many metres along the road stand in separate rows, this many metres apart. */
const [BESIDE, ROW] = [5, 2.1];

export function createStory(model: Model): Story {
  const sim = makeAsker();
  const dealer = makeDealer();
  const paint = makePaint();
  const listeners: (() => void)[] = [];
  let course: Course = { kind: 'bend', radius: START.radius };
  let shape: Shape = 'wide';
  let { mph, degrees } = START;
  let base: Road = layBend(START.radius);
  let road = base;
  let setup: Setup = { speed: mphToMps(mph), grip: gripAt(degrees) };
  let crash: Drive = { dt: 0.02, frames: 1, data: new Float32Array(STRIDE), leftLaneAt: null, saved: true };
  let shown: [number, number] = [0, 0];
  let answer: LastChance | null = null;
  let answering: Promise<LastChance | null> = Promise.resolve(null);
  let phase: Phase = 'rest';
  let stage: Stage = 'ask';
  let known = false;
  let clock = 0;
  let guess: Guess | null = null;
  let last: Story['last'] = null;
  const misses: number[] = [];
  const runs = makeRuns();
  const fans = makeFans(model.threads);

  /** Frame of the crash the hand wants, and the one the car is at. */
  let [goal, frame] = [0, 0];
  let grip = { x: 0, y: 0 };
  let heldFrom = 0;
  /** What's playing after letting go. */
  let film: { drive: Drive; at: number; end: number; speed: number } | null = null;
  const glide = makeGlide();
  let placed = { x: 0, y: 0, psi: 0 };
  let onSnow: Drive | null = null;
  let asked = -1;
  /** Which of their own drives are lying on the model. */
  let laidRuns = '';
  let warmed = false;
  let growNext = false;
  let settling = 0;

  const tell = () => listeners.forEach((run) => run());
  const spot = (t: number): number => crash.data[Math.max(0, Math.min(crash.frames - 1, Math.round(t / crash.dt))) * STRIDE + F.s] - road.curve.start;
  const crashes = () => crash.leftLaneAt !== null;
  const away = () => phase === 'waiting' || phase === 'driving';

  function place(drive: Drive, at: number): void {
    if (onSnow !== drive) model.setDrive((onSnow = drive));
    const pose = poseAt(drive, at);
    placed = { x: pose.x + glide.off.x, y: pose.y + glide.off.y, psi: pose.psi + glide.off.psi };
    model.setCar({ ...pose, ...placed }, at + 1);
  }

  /** Lay out as much extra road as what's shown now needs. */
  function cover(jump = false): void {
    const { entry, piece, most } = model.block;
    const count = (metres: number) => Math.max(0, Math.ceil((metres - (road.curve.start - entry)) / piece));
    let [joined, apart] = [0, false];
    // The words about driving stand where the little trees would be.
    model.clearVerge(away());
    if (away()) {
      joined = count(road.curve.start - takeOver(road, course, setup).s + 9);
    } else if (crashes() && stage !== 'all') {
      joined = count(guessRoom(road, setup));
    } else if (crashes()) {
      // Everything somebody could point at stays joined. Past that, a long stretch up to the sign is left out.
      joined = count(Math.max(byHand(road, setup), guess?.before ?? 0, ...runs.list.map((run) => run.braked ?? 0)) + 5);
      const all = count(personNeeds(road, setup) + 7);
      apart = all - joined > 2 && joined < most;
      if (!apart) joined = Math.max(joined, all);
    }
    model.lay({ joined, apart }, jump);
    shown = framesOn(model.block, model.laid.joined, crash, 2.2);
  }

  /** Metres along the road where the sign stands: where a person has to start, or on the last piece when that's farther back. */
  function signSpot(): number {
    const { entry, piece } = model.block;
    const { joined, apart } = model.laid;
    if (apart) return entry - (joined + 0.5) * piece;
    return Math.max(entry - joined * piece + 3, road.curve.start - personNeeds(road, setup));
  }

  /** Aim the red at the best answer so far. */
  function aimPaint(found: LastChance | null): void {
    if (stage === 'ask' || stage === 'try' || !crashes()) {
      paint.clear();
      return clean();
    }
    const to = spot(crash.leftLaneAt!);
    if (!found) return paint.aim({ from: to, proven: to, to });
    const start = -road.curve.start;
    const proven = found.hopelessFrom === null ? to : found.hopelessFrom === 0 && found.t === null ? start : spot(found.hopelessFrom);
    paint.aim({ from: found.t === null ? start : spot(found.t), proven, to });
  }

  /** Show the red and the blue line as far as they are, or take them off while somebody drives. */
  function repaint(): void {
    const { from, proven, to } = paint.shown;
    model.setLost(from, proven, to);
    model.setMark(stage === 'found' || stage === 'answer' || stage === 'all' ? from : null);
  }
  function clean(): void {
    model.setLost(1e3, 1e3, 1e3);
    model.setMark(null);
  }

  /** The sign for a person, the flag for the guess, and one for each drive of their own. */
  function plant(): void {
    const { scale, other, entry, piece } = model.block;
    const person = personNeeds(road, setup);
    const there = stage === 'all' && crashes() && person > 0;
    if (there) {
      const s = signSpot();
      const at = spotOn(model.block, model.laid, s, -other * (HALF + 2.4 * scale ** 0.7));
      model.sign.say(feet(person).toUpperCase(), road.curve.left);
      model.sign.plant({ ...at, height: 0.4, piece: s < entry ? Math.floor((entry - s) / piece) : -1 });
    } else {
      model.sign.plant(null);
    }
    if (!guess || stage === 'ask' || away()) {
      model.flag.plant(null);
    } else {
      const at = spotAt(model.block, road.curve.start - guess.before, -other * (HALF + 1.5));
      model.flag.plant({ ...at, height: model.heightAt(at.x, at.y) * 0.8 });
    }
    layRuns(stage === 'all' && !away() ? runs.list : []);
  }

  /** Put these drives on the model: a thread for each, and a flag where it began to slow. The latest stands out. */
  function layRuns(list: readonly Run[]): void {
    const { other, entry, piece, scale } = model.block;
    const taken: { s: number; row: number }[] = [];
    // On a road that runs up the screen, paper on the left of the stick stays off the lanes.
    const left = model.block.shape === 'tall' && other === 1;
    model.tries.plant(list.flatMap(({ number, cause, braked }): Try[] => {
      if (braked === null) return [];
      const s = Math.max(entry - model.laid.joined * piece + 2, road.curve.start - braked);
      let row = 0;
      while (taken.some((one) => one.row === row && Math.abs(one.s - s) < BESIDE * scale)) row++;
      taken.push({ s, row });
      const at = spotAt(model.block, s, other * (HALF + OTHER + 1.5 + (row % 3) * ROW));
      return [{ number, kept: cause === 'kept', x: at.x, y: at.y, height: 0.5 }];
    }), left);
    const key = list.map(({ number }) => number).join();
    if (!key) model.runs.hide();
    if (key === laidRuns) return;
    laidRuns = key;
    if (!key) return;
    model.runs.show(list.map(({ drive }) => drive), true);
    model.runs.pick(list.length - 1);
  }

  function setStage(next: Stage): void {
    stage = next;
    clock = 0;
    known ||= next !== 'ask';
    if (next === 'ask') {
      model.threads.hide();
      paint.clear();
    }
    if (next === 'paint') {
      film = null;
      phase = 'going';
      fans.rewind();
      frame = crash.leftLaneAt! / crash.dt;
      glide.from(placed, poseAt(crash, frame));
      model.threads.pick(-1);
      aimPaint(answer);
      paint.run(RUN_BACK);
    }
    if (next === 'found' || (next === 'all' && !film && phase !== 'held')) takeLastWay();
    if (next === 'all') {
      aimPaint(answer);
      cover();
    }
    repaint();
    plant();
    model.setHint(next === 'ask' && phase === 'rest' && crashes());
    model.wake();
    tell();
  }

  /** Work out the crash again after anything changed. `rough` while something is still moving. */
  function rework(rough: boolean, sameCurve = false): void {
    setup = { speed: mphToMps(mph), grip: gripAt(degrees) };
    const laid = lineUp(base, course, setup);
    const turned = (road = layRoad(laid.road));
    crash = driveWith(turned, startState(turned, setup, laid.from), setup, ordinaryDriver);
    answer = last = film = null;
    guess = null;
    fans.forget();
    phase = 'rest';
    if (!sameCurve) runs.clear();
    laidRuns = '';
    model.runs.hide();
    if (stage !== 'ask') stage = 'all';
    model.threads.hide();
    cover(!rough);
    plant();
    frame = goal = shown[1];
    glide.from(placed, poseAt(crash, frame));
    place(crash, frame);
    model.setHint(stage === 'ask' && !rough && crashes());
    clearTimeout(settling);
    const [mine, mySetup] = [crash, setup];
    if (!crashes()) {
      aimPaint(null);
    } else if (rough) {
      if (stage !== 'ask') void sim.roughChance(turned, mine, mySetup).then((found) => void (found && mine === crash && !answer && aimPaint(found)));
      settling = window.setTimeout(answerNow, 160);
    } else {
      answerNow();
    }
    tell();
  }

  function answerNow(): void {
    const mine = crash;
    answering = sim.lastChance(road, mine, setup).then((found) => {
      if (mine !== crash) return null;
      if (found) {
        answer = found;
        aimPaint(found);
        model.wake();
        tell();
        // The threads come from a second worker. Fetch it now, so it's there when somebody lets go.
        if (!warmed) void sim.futures(road, stateAt(mine, 0), setup, 1, []);
        warmed = true;
      }
      return found;
    });
  }

  let laidFor = '';
  let laidBase: Road | null = null;
  /** Build the block for this road, unless it's the one already on the table. Gives back the road as it lies there. */
  function layRoad(about: Road): Road {
    const key = `${shape} ${about.curve.start}`;
    if (laidBase !== base || laidFor !== key) {
      laidBase = base;
      laidFor = key;
      onSnow = null;
      const real = course.kind === 'real' ? course.curve : null;
      model.setRoad(about, shape, !!real, !!real?.leftHand, real ? real.name : 'Toy curve');
    }
    return model.block.road;
  }

  /** Ask for threads from where the car is. */
  async function spread(at: number, grow: boolean): Promise<Drive[] | null> {
    const mine = crash;
    const drives = await sim.futures(road, stateAt(mine, at), setup, THREADS, answer?.ways ?? []);
    if (!drives || mine !== crash) return null;
    model.threads.show(drives, grow);
    model.wake();
    return drives;
  }

  /** Work out the threads for the run back, while there's something else to look at. */
  function layFans(): Promise<void> {
    const early = Math.max(shown[0], (answer?.t ?? 0) / crash.dt);
    return fans.lay(crash.leftLaneAt! / crash.dt, early, (at) => sim.futures(road, stateAt(crash, at), setup, THREADS, answer?.ways ?? []));
  }

  /** The car runs back along its own tracks, and the red comes out from under it. */
  function runBack(): void {
    frame = Math.max(shown[0], frameAlong(crash, road.curve.start + paint.shown.from));
    place(crash, frame);
    fans.follow(frame);
  }

  /** From the last chance, the car takes the way out that the search found there. */
  function takeLastWay(): void {
    if (answer?.t == null || !answer.way) {
      phase = 'rest';
      frame = goal = Math.max(shown[0], Math.min(shown[1], frame));
      return;
    }
    const at = Math.round(answer.t / crash.dt);
    if (!fans.finish()) void spread(at, false);
    play(join(crash, at, answer.way), 1.35);
    phase = 'going';
  }

  /** Play a drive from where the car joined it. It stops a length short of the edge, so it never hangs over the wood. */
  function play({ drive, from }: { drive: Drive; from: number }, speed: number): void {
    const end = framesOn(model.block, model.laid.joined, drive, 5 * model.block.scale)[1];
    film = { drive, at: from, end: Math.max(from, end), speed };
    glide.from(placed, poseAt(drive, from));
  }

  function follow(): void {
    // Only ask when the car moved, and let the engine drop what it can't keep up with.
    const at = Math.round(frame);
    if (stage !== 'all' || at === asked || !crashes()) return;
    asked = at;
    const grow = growNext;
    growNext = false;
    void spread(at, grow);
  }

  async function go(): Promise<void> {
    const at = Math.round(frame);
    const mine = crash;
    phase = 'going';
    film = null;
    const t = at * crash.dt;
    const first = stage === 'ask';
    if (first) {
      guess = { t, before: -spot(t) };
      setStage('try');
    }
    tell();
    if (!answer) await answering;
    if (mine !== crash || phase !== 'going') return;
    const drives = await spread(at, first || !model.threads.shown);
    if (!drives || mine !== crash || phase !== 'going') return;
    if (first && answer) misses.push((t - (answer.t ?? 0)) / Math.max(0.5, (answer.leavesAt ?? t) - (answer.t ?? 0)));
    const ways = answer?.ways.length ?? 0;
    // The last of the exact ways out goes first: it sets off soonest. With none left, take the one that held on longest.
    let pick = -1;
    for (let i = 0; i < ways; i++) if (drives[i]?.saved) pick = i;
    if (pick < 0) pick = drives.findIndex((d) => d.saved);
    const saved = pick >= 0;
    if (!saved) pick = drives.reduce((best, d, i) => ((d.leftLaneAt ?? 99) > (drives[best].leftLaneAt ?? 99) ? i : best), 0);
    model.threads.pick(pick);
    play(join(crash, at, drives[pick]), saved ? 1.6 : 1.1);
    last = { t, saved };
    if (first) void layFans();
    model.wake();
    tell();
  }

  function skip(): boolean {
    if (stage === 'ask' || stage === 'all' || !answer) return false;
    setStage('all');
    return true;
  }

  function hold(): void {
    if (phase !== 'held') {
      skip();
      phase = 'held';
      growNext = !model.threads.shown;
      asked = -1;
      glide.from(placed, poseAt(crash, frame));
      model.setHint(false);
      model.threads.pick(-1);
      tell();
    }
    model.wake();
  }

  /** The moment the hand wants, or the edge of the red when it's close enough to catch. */
  function catchEdge(at: number): number {
    const edge = stage === 'all' && answer?.t != null ? answer.t / crash.dt : null;
    return edge !== null && Math.abs(at - edge) * crash.dt < NOTCH ? edge : at;
  }

  /** Move the reveal along. */
  function tellOn(seconds: number): boolean {
    if (stage === 'ask' || stage === 'all' || phase === 'held') return false;
    clock += film || stage !== 'try' ? seconds : 0;
    if (stage === 'try' && film && (clock > FOLLOW || (film.at >= film.end && clock > 1.2))) setStage('paint');
    else if (stage === 'paint' && !paint.running) setStage('found');
    else if (stage === 'found' && clock > LOOK) setStage('answer');
    else if (stage === 'answer' && clock > READ) setStage('all');
    return true;
  }

  model.onFrame((seconds) => {
    let busy = glide.step(seconds);

    if (phase === 'watch') {
      frame = Math.min(shown[1], frame + (seconds * 1.25) / crash.dt);
      if (frame >= shown[1]) {
        phase = 'rest';
        goal = frame;
        if (stage === 'ask' && crashes()) model.setHint(true);
        tell();
      }
      place(crash, frame);
      busy = true;
    } else if (phase === 'held') {
      const gap = goal - frame;
      if (Math.abs(gap) > 0.05 || busy) {
        frame += gap * (1 - Math.exp(-seconds * 26));
        place(crash, frame);
        follow();
        tell();
        busy = true;
      }
    } else if (phase === 'going' && film) {
      film.at = Math.min(film.end, film.at + (seconds * film.speed) / film.drive.dt);
      place(film.drive, film.at);
      if (film.at >= film.end && stage === 'all') {
        phase = 'rest';
        tell();
      }
      busy = true;
    } else if (phase === 'rest' && busy) {
      if (film) place(film.drive, film.at);
      else place(crash, frame);
    }

    const next = dealer.step(seconds);
    if (next) {
      [mph, degrees] = [next.mph, next.degrees];
      model.setSpeed(mph);
      model.setWeather(degrees, gripAt(degrees));
      if (course.kind === 'bend' && next.radius !== course.radius) base = layBend((course = { kind: 'bend', radius: next.radius }).radius);
      rework(!next.done);
      if (next.done) story.watch();
      busy = true;
    }
    if (tellOn(seconds)) busy = true;
    if (paint.step(seconds)) {
      if (stage === 'paint') runBack();
      if (!away()) repaint();
      busy = true;
    }
    return busy;
  });

  const story: Story = {
    get phase() { return phase; },
    get stage() { return stage; },
    get course() { return course; },
    get road() { return road; },
    get setup() { return setup; },
    get mph() { return mph; },
    get degrees() { return degrees; },
    get crash() { return crash; },
    get answer() { return answer; },
    get crashes() { return crashes(); },
    get person() { return personNeeds(road, setup); },
    get guess() { return guess; },
    get known() { return known; },
    get misses() { return misses; },
    get dealt() { return dealer.changed; },
    get runs() { return runs.list; },
    get kept() { return runs.kept; },
    get lost() { return runs.lost; },
    get sure() { return runs.sure; },
    get cut() { return model.laid.apart ? personNeeds(road, setup) - (road.curve.start - signSpot()) : 0; },
    get where() { return placed; },
    get last() { return last; },
    get now() { return frame * crash.dt; },
    before: (t) => -spot(t),
    setShape(next) {
      if (next === shape) return;
      shape = next;
      rework(false, true);
    },
    setCourse(next) {
      const fresh = next.kind !== course.kind || next.kind === 'real';
      course = next;
      base = next.kind === 'bend' ? layBend(next.radius) : layReal(next.curve);
      if (fresh) {
        dealer.forget();
        stage = 'ask';
        paint.clear();
        clean();
      }
      rework(!fresh);
    },
    setSpeed(next) {
      mph = next;
      model.setSpeed(mph);
      rework(true);
    },
    setDegrees(next) {
      degrees = next;
      model.setWeather(degrees, gripAt(degrees));
      rework(true);
    },
    deal() {
      dealer.deal({ mph, degrees, radius: course.kind === 'bend' ? course.radius : null }, crashes());
      setStage('ask');
      clean();
    },
    wait(on) {
      if (on === (phase === 'waiting') || phase === 'driving') return;
      if (on) skip();
      film = null;
      model.threads.hide();
      phase = on ? 'waiting' : 'rest';
      model.setHint(!on && stage === 'ask' && crashes());
      cover();
      plant();
      glide.stop();
      frame = goal = shown[1];
      if (on) {
        clean();
        model.setCar((placed = takeOver(road, course, setup)), 0);
      } else {
        place(crash, frame);
        repaint();
      }
      tell();
    },
    watch(jump = false) {
      film = null;
      phase = 'watch';
      frame = jump ? shown[1] : Math.min(shown[1], Math.max(shown[0] + WAITS / setup.speed / crash.dt, ((crash.leftLaneAt ?? 0) - SHOWN) / crash.dt));
      placed = poseAt(crash, frame);
      glide.stop();
      model.threads.hide();
      model.setHint(false);
      place(crash, frame);
      tell();
    },
    grab(x, y) {
      frame = film || phase !== 'watch' ? nearestFrame(crash, shown, placed.x, placed.y) : frame;
      film = null;
      goal = frame;
      heldFrom = frame;
      const pose = poseAt(crash, frame);
      grip = { x: x - pose.x, y: y - pose.y };
      // Grabbed far from its path, as after a drive that got away: bring the car to the hand.
      if (Math.hypot(placed.x - pose.x, placed.y - pose.y) > 4) grip = { x: 0, y: 0 };
      hold();
    },
    pull(x, y) {
      goal = catchEdge(nearestFrame(crash, shown, x - grip.x, y - grip.y));
      model.wake();
    },
    holdAt(t) {
      if (phase !== 'held') {
        frame = film ? nearestFrame(crash, shown, placed.x, placed.y) : frame;
        film = null;
        heldFrom = frame;
      }
      goal = catchEdge(Math.max(shown[0], Math.min(shown[1], t / crash.dt)));
      hold();
    },
    letGo(lostGrip = false) {
      if (phase !== 'held') return;
      frame = goal;
      // A tap isn't a guess.
      if (stage === 'ask' && (lostGrip || Math.abs(goal - heldFrom) * crash.dt < LEAVES_HAND)) {
        phase = 'rest';
        frame = goal = shown[1];
        glide.from(placed, poseAt(crash, frame));
        model.setHint(crashes());
        model.wake();
        tell();
      } else if (!crashes()) {
        phase = 'watch';
        model.wake();
        tell();
      } else {
        void go();
      }
    },
    reveal() {
      if (stage !== 'ask' || !crashes()) return;
      void answering.then(async () => {
        if (stage !== 'ask' || !answer) return;
        await layFans();
        if (stage === 'ask' && phase !== 'held' && answer) setStage('paint');
      });
    },
    skip,
    lend() {
      skip();
      film = null;
      phase = 'driving';
      model.threads.hide();
      model.setHint(false);
      clean();
      cover(true);
      plant();
      tell();
      return { road, setup, state: takeOver(road, course, setup) };
    },
    addRun(run) {
      // The news is how that went, not where the car was let go before.
      last = null;
      layRuns([runs.add(run)]);
      tell();
    },
    takeBack() {
      phase = 'rest';
      film = onSnow = null;
      cover();
      frame = goal = shown[1];
      glide.stop();
      place(crash, frame);
      repaint();
      laidRuns = '';
      plant();
      model.setHint(stage === 'ask' && crashes());
      tell();
    },
    range: () => [shown[0] * crash.dt, shown[1] * crash.dt],
    onChange: (run) => void listeners.push(run),
  };
  return story;
}
