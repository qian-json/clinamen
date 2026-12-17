import { DT } from './car';
import { holdSpeed, Ride, startState, type Ask } from './drive';
import { carefulDriver, ordinaryDriver, type Driver } from './driver';
import { sensibleDriver } from './goodRun';
import { CAR, machineFor, type Machine } from './machine';
import { extendBack } from './road';
import {
  bendAhead, bendBehind, CALM, curveSpeed, easily, gentleGas, hard, limitsBefore, NOTICE, onSign, pedalRoom, pedalsFor, READY, slowFrom, spare, straightOn, type Slowing,
} from './sensible';
import { leastGrip } from './surfaces';
import { gradeAt, laneAt, nearestIndex, trackOf, withoutClimbs, type Track } from './track';
import { F, type EarlierBend, type Ending, type Parts, type Road, type Setup, type SlowDown } from './types';
import { G, mphToMps } from './units';

/**
 * Where an ordinary driver should start to slow down for the road's curve.
 *
 * The formulas in sensible.ts give an answer straight away. It's the earlier of two spots:
 * - a normal day: they notice, then brake the way people usually brake
 * - a bad day: the road is as slippery as that surface gets, they act 2.5 seconds after the spot, and then stamp on it
 * Both count every bend and every way down between the spot and the curve. The full answer then lets the simulated car
 * drive it, and asks for more care where it doesn't stay in its lane.
 */

/** Nobody needs the whole 2.5 seconds to lose one mile an hour. It grows to that over this much extra speed, as a share. */
const SMALL = 0.2;

/** Below this, m/s, it isn't a speed for a curve any more. Only a steep hill of wet ice asks for it. */
const CRAWL = 2;

/** How careful to be. */
interface Care {
  /** Share of the usual speed, in earlier bends and, when signs have no steps, in our own curve. */
  bends: number;
  own: number;
  /** Steps on the sign to go below the usual one for our own curve. */
  lower: number;
  /** Share of the braking a bad day allows. */
  brakes: number;
}
const USUAL_CARE: Care = { bends: 1, own: 1, lower: 0, brakes: 0.85 };

/** What the formulas make of it, with the working the simulation needs to check it. */
interface Formula {
  answer: SlowDown;
  /** Metres covered before the late driver acts. */
  late: number;
  /** The speed they can be held to at the curve, m/s. A bit over the sign's when it's hardly worth slowing down. */
  arrive: number;
  most: Float64Array;
}

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

function formulaFor(real: Road, setup: Setup, machine: Machine, care = USUAL_CARE): Formula {
  const track = trackOf(withoutClimbs(real));
  const { speed } = setup;
  const { start } = track.road.curve;
  const { like, most: allowed } = curveSpeed(track, setup);
  const { step } = setup;
  const usual = step ? onSign({ like, most: allowed }, step) : like;
  const sign = step ? Math.max(step, (atLeastTen(track.road, setup, usual) ? 2 * step : usual) - care.lower * step) : care.own * like;
  // Anything up to the sign's speed is fine, and so is what a sensible driver would like when the sign rounds that down.
  // The hair is for a speed that's the sign's own, but came from another unit.
  const limit = (care.lower > 0 ? sign : Math.max(sign, care.own * like)) + 1e-6;
  const curve = speed > limit ? Math.min(speed, sign) : speed;
  const most = limitsBefore(track, setup, curve, care.bends);
  const say = (answer: SlowDown, late = 0, arrive = curve): Formula => ({ answer, late, arrive, most });
  // What a sign would say, but never less than someone does who's fine already.
  const shown = Number.isFinite(limit) ? Math.max(sign, Math.min(speed, limit)) : speed;
  const unsure = say({ ...UNSURE, speed: shown });
  if (tooTight(track, machine)) return say({ ...UNSURE, speed: shown, why: 'notFound' });
  if (like < CRAWL) return unsure;

  const calm = CALM * speed;
  const worst = hard(leastGrip(setup), machine, care.brakes);
  // How far they come down, and so how much warning they need, depends on the slowest thing that's in the way.
  const last = slowFrom(track, most, speed, worst, calm + NOTICE * speed);
  // On a steep way down a hair less grip can double the distance. An answer that hangs on that isn't one.
  const shaky = track.hilly ? slowFrom(track, most, speed, hard(leastGrip(setup), machine, 0.88 * care.brakes), 0) : last;
  if (!last || !shaky || start - shaky.at > 1.6 * (start - last.at) + 100) return unsure;
  if (last.because === null && speed <= limit) return say({ kind: 'fine', speed: shown, start: null, tooLate: null });

  // When a sign rounds its speed down, it asks at first for a bit more than it needs to. The distance grows in smoothly.
  const part = smooth((speed / Math.min(limit, last.because === null ? Infinity : Math.sqrt(most[last.because])) - 1) / SMALL);
  const late = NOTICE * speed * part;
  const ready = (pedalRoom(speed) + READY * curve) * part;
  const arrive = last.because === null ? limit + (curve - limit) * part : curve;
  const eased = arrive > curve ? most.slice().fill(arrive * arrive, nearestIndex(track.road, start)) : most;
  const bad = slowFrom(track, eased, speed, worst, calm + late + ready);
  const normal = slowFrom(track, eased, speed, easily(setup, machine), calm + late + ready);
  if (!bad || !normal) return unsure;
  const by = normal.at - READY * curve * part < bad.at - ready ? normal : bad;
  const from = Math.min(normal.at - READY * curve * part, bad.at - ready) - late;
  const bend: EarlierBend | null = by.because === null ? null : bendBehind(track, limitsBefore(track, setup, curve, care.bends, 0), by.because, most[by.because], speed);
  const off = goesOff(real, setup, from);
  const tooLate = off === Infinity ? start : Math.max(from, Math.min(lastStamp(track, setup, machine, curve, from), off, start - LEAST));
  const target = bend?.start ?? start;
  // The rest of the way is for a worse day. On a dry road comfort asks for the most, and there's no rest.
  const braking = bend ? roomToSlow(track, target, speed, bend.speed, easily(setup, machine)) : start - normal.at + READY * curve * part;
  const slowing = Math.max(0, Math.min(target - from - late, braking));
  const parts: Parts = { notice: late, slowing, spare: target - from - late - slowing, after: start - target };
  return say({ kind: 'slow', speed: curve, start: from, tooLate, ...(bend ? { bend } : {}), parts, care: care.bends }, late, arrive);
}

/**
 * Is the lane drawn tighter than this car can turn at any speed? On the inside of some hairpins the map's line is that
 * sharp. The real road isn't, and what it's like we don't know. A wide lane makes up for some of it, down to TURNS.
 */
function tooTight({ road }: Track, { wheelbase }: Machine): boolean {
  const tightest = (TURNS * wheelbase) / Math.tan(CAR.maxSteer);
  for (let i = nearestIndex(road, road.curve.start); i <= nearestIndex(road, road.curve.end); i++) {
    if (Math.abs(road.kappa[i]) * tightest > 1) return true;
  }
  return false;
}
/** Share of the car's own tightest turn. */
const TURNS = 0.8;

/** Do the tyres have plenty left in this tight bend? Then it's the room that's missing, and not the grip. */
const holdsEasily = (road: Road, speed: number, grip: number): boolean =>
  laneAt(road, road.curve.start) > road.lane && speed ** 2 / road.curve.radius < 0.5 * grip * G;

/** Metres it takes to get from one speed to another just before a spot, the way people usually brake. */
function roomToSlow(track: Track, spot: number, from: number, to: number, slow: Slowing): number {
  const { ds } = track.road;
  let speed2 = to * to;
  let metres = 0;
  while (speed2 < from * from && metres < spot) {
    metres += ds;
    speed2 += 2 * Math.max(0.1, slow(gradeAt(track, spot - metres), speed2, 0)) * ds;
  }
  return metres + READY * to;
}

/**
 * Nobody believes a 5 mph sign. So before one goes up, the simulated car drives the curve at 10 on a bad day, and only
 * when that fails it's 5. A short bend leaves more room than the formula for a steady one knows about.
 */
function atLeastTen(road: Road, setup: Setup, sign: number): boolean {
  const { step } = setup;
  if (!step || sign > 1.01 * step || 2 * step > 1.01 * TEN) return false;
  const day = { ...setup, speed: 2 * step, grip: leastGrip(setup) };
  const steady: SlowDown = { kind: 'fine', speed: day.speed, start: null, tooLate: null };
  return drives(road, day, sensibleDriver({ ...setup, speed: day.speed }, steady), road.curve.start - 15, ELBOW) === null;
}
const TEN = mphToMps(10);

/**
 * About where stamping on the brake stops working, on a normal day. Someone who holds their speed from `from` on has to
 * get through every bend before that spot as well.
 */
function lastStamp(track: Track, setup: Setup, machine: Machine, curve: number, from: number): number {
  const { speed, grip } = setup;
  const { road } = track;
  const { start } = road.curve;
  const first = nearestIndex(road, start);
  // Someone this late uses nearly all the grip in an earlier bend, not the share a sensible driver would.
  const most = road.kappa.map((bend, i) => (i >= first ? curve * curve : i * road.ds < from ? Infinity : (NEARLY_ALL * grip * G) / Math.max(1e-6, Math.abs(bend))));
  const stamped = slowFrom(track, most, speed, hard(grip, machine), Math.max(0, start - from));
  if (!stamped) return -Infinity;
  return Math.min(start, stamped.at - pedalRoom(speed) + (stamped.because === null ? straightOn(track, machine) : 0));
}
const NEARLY_ALL = 0.9;
/** The curve's own start says there's no need to slow. When there is, it's at least this much sooner, metres. */
const LEAST = 3;

/**
 * Where a car that holds its speed first goes off, in metres along the road, or Infinity when it stays in its lane to the
 * end of the curve. A climb takes grip that a bend needs, so that's tried with the climbs and without. It sets off where a real drive with its sign at `from` does. It's only worth driving
 * when a bend leaves any doubt, so this stays quick enough for the instant answer.
 */
function goesOff(road: Road, setup: Setup, from: number): number {
  const track = trackOf(road);
  const { start, end, radius } = road.curve;
  const sure = (first: number, last: number): boolean => {
    for (let i = nearestIndex(road, first); i <= nearestIndex(road, last); i++) {
      if (setup.speed ** 2 * Math.abs(road.kappa[i]) + G * Math.abs(gradeAt(track, i * road.ds)) > SURELY * setup.grip * G) return false;
    }
    return true;
  };
  const begin = setsOff(road, setup, from);
  if (sure(begin, start)) {
    if (sure(start, end)) return Infinity;
    if (setup.speed ** 2 > 1.1 * setup.grip * G * radius) return start;
  }
  const plain = withoutClimbs(road);
  const off = holdsSpeed(road, setup, begin, true).off;
  return plain === road ? off : Math.min(off, holdsSpeed(plain, setup, begin, true).off);
}

/** Does someone who holds their speed, and never slows on purpose, stay in their lane on a usual day and on the worst? */
const holdsFine = (road: Road, setup: Setup): boolean =>
  goesOff(road, setup, Infinity) === Infinity && goesOff(road, { ...setup, grip: leastGrip(setup) }, Infinity) === Infinity;

/** More care for our own curve: a sign at least a step under the one asked about, or a bit less of the speed it likes. */
const sooner = (care: Care, { speed }: SlowDown, setup: Setup): Care =>
  setup.step
    ? { ...care, lower: care.lower + 1 + Math.max(0, Math.floor((speed - setup.speed) / setup.step + 1e-6)) }
    : { ...care, own: 0.9 * care.own };

/** Is there a sign below this one, under the speed they come with? Not below one step, nor below a crawl. */
const lower = ({ speed }: SlowDown, setup: Setup): boolean => speed > (setup.step ?? CRAWL) * 1.01 && setup.speed > (setup.step ?? CRAWL) * 1.01;

/** Share of the grip that holds a lane without a try. On loose gravel a car can run wide from about half. */
const SURELY = 0.45;

/**
 * The answer by formula alone, for while a knob turns. Usually a few milliseconds, but tens on a long icy road, so every
 * answer is kept: a knob turned back and forth asks the same questions again. `keepRough` fills it in from elsewhere.
 */
export function roughSlowDown(road: Road, setup: Setup): SlowDown {
  const steps = roughInSteps(road, setup);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same in pieces, one formula at a time, for a page that has to go on drawing meanwhile. */
export function* roughInSteps(road: Road, setup: Setup): Generator<void, SlowDown, void> {
  const kept = roughKept(road), key = setupKey(setup);
  let answer = kept.get(key);
  if (!answer) keepRough(road, setup, (answer = yield* roughFor(road, setup)));
  return answer;
}

/** Rough answers worked out so far, for each road, by what was asked. A road nobody holds on to lets go of its own. */
const roughs = new WeakMap<Road, Map<string, SlowDown>>();
/** More than enough for every speed on the knob on all five roads, and a couple of cars. */
const KEPT = 800;
const specs = new WeakMap<object, string>();
const setupKey = ({ speed, grip, car, surface, step, least }: Setup): string => {
  let spec = car ? specs.get(car) : '';
  if (spec === undefined) specs.set(car!, (spec = JSON.stringify(car)));
  return `${speed} ${grip} ${surface} ${step} ${least} ${spec}`;
};
function roughKept(road: Road): Map<string, SlowDown> {
  let kept = roughs.get(road);
  if (!kept) roughs.set(road, (kept = new Map()));
  return kept;
}

/** Remembers a rough answer that was worked out somewhere else, such as in a worker, so asking for it again is instant. */
export function keepRough(road: Road, setup: Setup, answer: SlowDown): void {
  const kept = roughKept(road);
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
  kept.set(setupKey(setup), answer);
}

/** Whether `roughSlowDown` already knows this one. */
export const knowsRough = (road: Road, setup: Setup): boolean => !!roughs.get(road)?.has(setupKey(setup));

function* roughFor(road: Road, setup: Setup): Generator<void, SlowDown, void> {
  const byFormula = (asked: Setup): SlowDown =>
    formulaFor(road, asked, machineFor(setup.car, setup.surface)).answer;
  let answer = byFormula(setup);
  // `fine` has to be true for someone who just holds the speed, on a usual day and on the worst one.
  for (let care = sooner(USUAL_CARE, answer, setup); answer.kind === 'fine'; care = sooner(care, answer, setup)) {
    yield;
    if (holdsFine(road, setup)) break;
    if (!lower(answer, setup)) {
      answer = { ...UNSURE, speed: answer.speed };
      break;
    }
    yield;
    answer = formulaFor(road, setup, machineFor(setup.car, setup.surface), care).answer;
  }
  if (answer.kind !== 'unsure') return answer;
  let worksAt: number | null = null;
  for (const speed of slowerSpeeds(setup)) {
    yield;
    if (byFormula({ ...setup, speed }).kind === 'unsure') continue;
    worksAt = speed;
    break;
  }
  yield;
  const nobody = answer.why === 'tooSlippery' && nobodyCould(road, setup);
  yield;
  return { ...answer, nobody, usual: onlyUsual(byFormula({ ...setup, least: setup.grip })), worksAt };
}

/** The full answer: the same formulas, driven by the simulated car. */
export function slowDown(road: Road, setup: Setup): SlowDown {
  const steps = slowDownInSteps(road, setup);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same work in small pieces, so a worker can read its messages in between. */
export function* slowDownInSteps(road: Road, setup: Setup): Generator<void, SlowDown, void> {
  const answer = yield* planned(road, setup);
  if (answer.kind !== 'unsure') return answer;
  // No sign, then. What would it take for there to be one?
  let worksAt: number | null = null;
  for (const speed of slowerSpeeds(setup)) {
    if ((yield* roughInSteps(road, { ...setup, speed })).kind === 'unsure' || (yield* planned(road, { ...setup, speed })).kind === 'unsure') continue;
    worksAt = speed;
    break;
  }
  const usual = setup.least === undefined ? onlyUsual(yield* planned(road, { ...setup, least: setup.grip })) : null;
  return { ...answer, nobody: answer.why === 'tooSlippery' && nobodyCould(road, setup), usual, worksAt };
}

/** Speeds to try below the one that has no answer, in steps of a sign, highest first. */
function slowerSpeeds({ speed, step = mphToMps(5) }: Setup): number[] {
  const highest = Math.ceil(speed / step - 1e-6) - 1;
  return Array.from({ length: Math.max(0, highest) }, (_, i) => (highest - i) * step);
}

const onlyUsual = (answer: SlowDown): { speed: number; start: number | null } | null =>
  answer.kind === 'unsure' ? null : { speed: answer.speed, start: answer.start };

/** Would it be too fast for the curve on the worst day, even with the brakes full on from as far back as anyone can judge? */
function nobodyCould(road: Road, setup: Setup): boolean {
  const track = trackOf(withoutClimbs(road));
  const machine = machineFor(setup.car, setup.surface);
  const worst = leastGrip(setup);
  // All the grip there is, in the bends as well. Nobody does better than that.
  const limits = limitsBefore(track, { ...setup, step: undefined, least: 1.3 * worst }, Math.min(setup.speed, Math.sqrt(1.1 * worst * G * road.curve.radius)));
  return slowFrom(track, limits, setup.speed, (grade, speed2) => worst * G + G * grade + machine.air * speed2) === null;
}

/** Times to try again with more care before saying nothing worked. */
const TRIES = 14;

/** One question by itself: a plan, driven, and planned again with more care until it works out. */
function* planned(short: Road, setup: Setup): Generator<void, SlowDown, void> {
  const machine = machineFor(setup.car, setup.surface);
  const bad: Setup = { ...setup, grip: leastGrip(setup) };
  const care = { ...USUAL_CARE };
  let first: SlowDown | null = null;
  let trouble: Trouble | null = null;
  let stamped = 0;
  let slower = 0;

  for (let tries = 0; tries < TRIES; tries++) {
    const formula = formulaFor(short, setup, machine, care);
    const { answer } = formula;
    first ??= answer;
    if (answer.kind === 'unsure') return answer;
    const from = answer.start === null ? short.curve.start - (CALM + NOTICE) * setup.speed : answer.start - CALM * setup.speed;
    // On a road too short for the answer, look at the same road with a longer straight in front.
    const extra = Math.max(0, Math.ceil((SPARE - from) / 50) * 50);
    const real = longer(short, extra);
    const road = withoutClimbs(real);
    // Climbs don't shorten an answer, but it has to work with them too.
    const grounds = road === real ? [road] : [road, real];
    const moved = extra === 0 ? answer : moveSpots(answer, extra);

    yield;
    const follows = (day: Setup): Trouble | null => {
      for (const on of grounds) {
        const trouble = drives(on, day, sensibleDriver(setup, moved), from + extra, ELBOW, formula.arrive, day === bad ? DT : STEP);
        if (trouble) return trouble;
      }
      return null;
    };
    trouble = follows(bad) ?? follows(setup);
    if (trouble === 'own') {
      // Too fast for our own curve. There's nothing lower than one step to put on a sign, and when several steps down
      // don't help either, it isn't the speed: it's too slippery to hold the car there.
      slower++;
      if (setup.step && (answer.speed <= setup.step * 1.01 || slower > 3)) {
        // Right out of a tight bend it can be the speed in that one.
        if (laneAt(road, road.curve.start) <= road.lane || care.bends < 0.7) {
          return { ...UNSURE, speed: answer.speed, why: holdsEasily(road, answer.speed, bad.grip) ? 'notFound' : 'tooSlippery' };
        }
        care.bends *= 0.9;
        continue;
      }
      care.own *= 0.97;
      // A sign above the speed they come with has to drop below it before anything changes.
      care.lower += setup.step ? 1 + Math.max(0, Math.floor((answer.speed - setup.speed) / setup.step + 1e-6)) : 1;
      continue;
    }
    if (trouble === 'late') {
      care.brakes *= 0.95;
      continue;
    }
    if (trouble) {
      care.bends *= 0.97;
      care.brakes *= 0.96;
      continue;
    }
    if (moved.kind === 'fine') {
      if (holdsFine(real, setup)) return answer;
      if (!lower(answer, setup)) return { ...UNSURE, speed: answer.speed };
      Object.assign(care, sooner(care, answer, setup));
      continue;
    }
    yield;
    const { most } = extra === 0 ? formula : formulaFor(road, setup, machine, care);
    const aim = lowestAhead(most, nearestIndex(road, road.curve.start - READY * formula.arrive), formula.arrive);
    const stamps = (day: Setup) => (spot: number): boolean => drives(road, day, stampsAt(spot, aim, day, machine), spot - setup.speed, day === bad ? ELBOW : 0) === null;
    if (!stamps(bad)(moved.start + formula.late)) {
      care.brakes *= 0.95;
      // When more road doesn't help, it's the speed in the bends, and then the one on the sign.
      stamped++;
      if (stamped > 2) [care.bends, care.own] = [0.97 * care.bends, 0.97 * care.own];
      if (stamped % 5 === 0) care.lower++;
      continue;
    }
    const off = goesOff(real, setup, moved.start);
    if (off === Infinity) return moveSpots({ ...moved, tooLate: road.curve.start }, -extra);
    // All the way from where they'd set off, so a bend they can't take at this speed counts, wherever the spot is.
    const makesIt = (spot: number): boolean =>
      grounds.every((on) => drives(on, setup, stampsAt(spot, aim, setup, machine), setsOff(on, setup, moved.start)) === null);
    const latest = Math.max(moved.start, Math.min(off, road.curve.start - LEAST));
    const tooLate = yield* lastThat(makesIt, Math.min(moved.tooLate, latest), latest, moved.start);
    return moveSpots({ ...moved, tooLate }, -extra);
  }
  return { ...UNSURE, speed: first!.speed, why: trouble === 'late' ? 'tooSlippery' : 'notFound' };
}
const UNSURE = { kind: 'unsure', start: null, tooLate: null, why: 'tooSlippery', nobody: false, usual: null, worksAt: null } as const;

/** Lane to spare in every check, metres, so an answer doesn't hang on exactly where a drive began. */
const ELBOW = 0.2;

/** The same answer with every spot moved along, for a road with that many metres more in front, or fewer when it's negative. */
export function moveSpots<T extends SlowDown>(answer: T, by: number): T {
  if (answer.kind !== 'slow') return answer;
  const { bend } = answer;
  return {
    ...answer,
    start: answer.start + by,
    tooLate: answer.tooLate + by,
    ...(bend ? { bend: { ...bend, start: bend.start + by, end: bend.end + by } } : {}),
  };
}

/** Metres of road to keep in front of where a drive begins. */
const SPARE = 20;

const longerRoads = new WeakMap<Road, Map<number, Road>>();

/** Kept, so turning a knob doesn't build the same road again and again. */
function longer(road: Road, extra: number): Road {
  if (extra === 0) return road;
  const known = longerRoads.get(road) ?? new Map<number, Road>();
  longerRoads.set(road, known);
  const found = known.get(extra) ?? extendBack(road, extra);
  known.set(extra, found);
  return found;
}

/** At each point, the lowest speed squared from there to the curve: what someone slowing down aims for. */
function lowestAhead(most: Float64Array, first: number, curve: number): Float64Array {
  const aim = most.slice().fill(curve * curve, first);
  for (let i = first - 1; i >= 0; i--) aim[i] = Math.min(aim[i], aim[i + 1]);
  return aim;
}

/**
 * Holds their speed to a spot, then stamps on the brake until they're slow enough for what's ahead. In a bend on the
 * way they ease off as much as the bend needs. In the curve itself they're too late for that, and keep stamping.
 */
const stampsAt = (spot: number, aim: Float64Array, day: Setup, machine: Machine): Driver => (road, speed, car) => {
  const track = trackOf(road);
  const steady = carefulDriver(day.grip)(road, speed, car);
  let braking = true;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    const s = c[F.s];
    const u = c[F.u];
    const grade = gradeAt(track, s);
    if (s < spot) return void Object.assign(ask, holdSpeed(speed, u, grade, machine));
    const bend = bendAhead(track, c, 0.3);
    const wanted = Math.min(speed, Math.sqrt(aim[nearestIndex(road, s)]));
    braking = u > wanted + (braking ? 0 : 0.3);
    if (!braking) {
      const change = Math.max(-Math.max(0.05, hard(day.grip, machine)(grade, u * u, bend)), Math.min(0.5, 1.2 * (wanted - u)));
      Object.assign(ask, pedalsFor(change, u, grade, machine));
      ask.gas = Math.min(ask.gas, gentleGas(day.grip, u, bend));
      return;
    }
    ask.gas = 0;
    ask.brake = 1;
    if (bend < 1e-4 || s + 0.3 * u >= road.curve.start) return;
    const share = machine.abs * spare(day.grip, u * u, bend);
    Object.assign(ask, pedalsFor(-share * day.grip * G, u, 0, machine));
  };
};

/** Seconds before the curve where someone who ignores the sign sets off, when nobody says where. */
const SETS_OFF = 5.5;
/** A real drive begins there too, or this many seconds before the sign when that's sooner. */
const BEFORE_SIGN = 3;
const setsOff = ({ curve }: Road, { speed }: Setup, sign: number): number => Math.max(0, Math.min(sign - BEFORE_SIGN * speed, curve.start - SETS_OFF * speed));
/** Closer to the line than this, metres, and setting off a moment sooner can end another way. */
const GRAZE = 0.1;

/**
 * What becomes of someone who holds this speed and never slows down on purpose, from a spot on the road to the end of its
 * curve. They're the ordinary driver: they steer, and only when it goes wrong do they grab more wheel and the brake. On
 * the same road and speed as a real drive, it says how that drive would have ended on another surface.
 */
export const ignoring = (road: Road, setup: Setup, from = road.curve.start - SETS_OFF * setup.speed): Ending => holdsSpeed(road, setup, from).ending;

/**
 * The same, with the spot where a wheel first came within GRAZE of going over the line. Infinity when none did, or when
 * the car stalled on a climb first. `onlyOff` stops there.
 */
function holdsSpeed(road: Road, setup: Setup, from: number, onlyOff = false): { ending: Ending; off: number } {
  const machine = machineFor(setup.car, setup.surface);
  const ride = new Ride(trackOf(road), startState(road, setup, Math.max(0, from)), setup.grip, DT, machine);
  const hands = ordinaryDriver(road, setup.speed, setup.car);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  // Going off just past the curve, where the next bend begins, is still this curve's doing.
  const end = onlyOff ? Math.max(storyEnds(road), road.curve.end + PAST) : storyEnds(road);
  let off = Infinity;
  // A car that can't get up the hill at all is a story no sign can change, and it doesn't go off on its way there.
  let stalled = false;
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += DT) {
    hands(ride.c, ride.chi, time, DT, ask);
    ride.move(ask);
    stalled ||= ride.c[F.u] < CREEPING;
    if (stalled && onlyOff) break;
    if (off === Infinity && !stalled && (ride.over > -GRAZE || ride.spun)) off = ride.c[F.s];
    if (ride.spun || Math.abs(ride.c[F.n]) > laneAt(road, ride.c[F.s]) / 2) return { ending: 'crash', off: Math.min(off, ride.c[F.s]) };
  }
  return { ending: ride.leftLaneAt === null ? 'round' : 'wide', off };
}

/** Where a drive went wrong: in an earlier bend, getting to the curve too fast, or in the curve itself. */
type Trouble = 'before' | 'late' | 'own';

/**
 * Does the car stay in its lane until the curve is done, with `elbow` metres to spare, and is it down to the curve's
 * `speed` when that begins? Nothing is kept, and it stops as soon as the answer is clear.
 */
function drives(road: Road, setup: Setup, driver: Driver, from: number, elbow = 0, speed = Infinity, step = STEP): Trouble | null {
  const ride = new Ride(trackOf(road), startState(road, setup, Math.max(0, from)), setup.grip, step, machineFor(setup.car, setup.surface));
  const hands = driver(road, setup.speed, setup.car);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  const end = storyEnds(road);
  let begun = false;
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += step) {
    hands(ride.c, ride.chi, time, step, ask);
    ride.move(ask);
    if (!begun && ride.c[F.s] >= road.curve.start) {
      begun = true;
      if (ride.c[F.u] > speed + LEEWAY) return 'late';
    }
    if (ride.over > -elbow) return begun ? 'own' : 'before';
    // On a slippery climb the car may not make it up. It's standing in its lane, and that's all that's asked here.
    if (ride.c[F.u] < CREEPING) return null;
    if (ride.spun) return begun ? 'own' : 'before';
  }
  return null;
}
/** How much faster than the sign's speed still counts as down to it, m/s. */
const LEEWAY = 1;
/** Double time steps. Twice as quick, and the spots move by less than CLOSE. */
const STEP = 2 * DT;
const CREEPING = 0.3;
/** The longest drive worth checking, seconds. */
const LONGEST = 240;

/** A few metres past the curve, or where the next bend takes over when that comes first. */
function storyEnds({ curve, kappa, n, ds }: Road): number {
  const last = Math.min(n - 2, Math.round((curve.end + PAST) / ds));
  let i = Math.min(last, Math.round(curve.end / ds));
  while (i < last && Math.abs(kappa[i + 1]) * curve.radius < 1) i++;
  return i * ds;
}
const PAST = 10;

/**
 * The last spot that passes between `first`, which is known to, and `final`. Starts from where the formula puts it,
 * feels outward, then halves the gap. A spot can also pass by luck, so a few earlier ones have to pass as well.
 */
function* lastThat(passes: (spot: number) => boolean, guess: number, final: number, first: number): Generator<void, number, void> {
  let good = -Infinity;
  let bad = Infinity;
  let at = Math.max(first, Math.min(final, guess));
  for (let step = 3; good === -Infinity || bad === Infinity; step *= 2) {
    yield;
    if (at <= first || passes(at)) {
      good = at;
      if (at >= final) break;
      at = Math.min(final, at + step);
    } else {
      bad = at;
      at = Math.max(first, at - step);
    }
  }
  while (bad < Infinity && bad - good > CLOSE) {
    yield;
    const middle = (good + bad) / 2;
    if (passes(middle)) good = middle;
    else bad = middle;
  }
  for (const sooner of SOONER) {
    const spot = good - sooner;
    if (spot <= first) break;
    if (!passes(spot)) return yield* lastThat(passes, spot - SOONER[0], spot, first);
  }
  return good;
}
const CLOSE = 0.5;
const SOONER = [1.5, 4, 9, 20];
