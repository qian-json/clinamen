import { DT } from './car';
import { holdSpeed, Ride, startState, type Ask } from './drive';
import { carefulDriver, ordinaryDriver, type Driver } from './driver';
import { sensibleDriver } from './goodRun';
import { machineFor, type Machine } from './machine';
import { extendBack } from './road';
import {
  bendAhead, bendAround, CALM, curveSpeed, easily, gentleGas, hard, limitsBefore, NOTICE, onSign, pedalRoom, pedalsFor, READY, slowFrom, spare, straightOn,
} from './sensible';
import { worstGrip } from './surfaces';
import { gradeAt, nearestIndex, trackOf, withoutClimbs, type Track } from './track';
import { F, type EarlierBend, type Ending, type Road, type Setup, type SlowDown } from './types';
import { G } from './units';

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

/** How careful to be: the share of the usual speed in bends, and of the braking a bad day allows. */
interface Care {
  bends: number;
  brakes: number;
}
const USUAL_CARE: Care = { bends: 1, brakes: 0.85 };

/** What the formulas make of it, with the working the simulation needs to check it. */
interface Formula {
  answer: SlowDown;
  /** Metres covered before the late driver acts. */
  late: number;
  most: Float64Array;
}

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

function formulaFor(track: Track, setup: Setup, machine: Machine, care = USUAL_CARE): Formula {
  const { speed, grip } = setup;
  const { start } = track.road.curve;
  const limit = curveSpeed(track, setup, care.bends);
  const curve = speed > limit ? Math.min(speed, onSign(limit, setup.step)) : speed;
  const most = limitsBefore(track, setup, curve, care.bends);
  const say = (answer: SlowDown, late = 0): Formula => ({ answer, late, most });
  // What a sign would say, but never less than someone does who's fine already.
  const shown = Number.isFinite(limit) ? Math.max(onSign(limit, setup.step), Math.min(limit, speed)) : speed;
  const unsure = say({ kind: 'unsure', speed: shown, start: null, tooLate: null, why: 'tooSlippery' });
  if (limit < CRAWL) return unsure;

  const calm = CALM * speed;
  const worst = hard(worstGrip(grip, setup.surface), machine, care.brakes);
  // How far they come down, and so how much warning they need, depends on the slowest thing that's in the way.
  const last = slowFrom(track, most, speed, worst, calm + NOTICE * speed);
  if (!last) return unsure;
  if (last.because === null && speed <= limit) return say({ kind: 'fine', speed: shown, start: null, tooLate: null });

  // A sign rounds its speed down, so at first it asks for a bit more than it needs to. The distance grows in smoothly.
  const part = smooth((speed / Math.min(limit, last.because === null ? Infinity : Math.sqrt(most[last.because])) - 1) / SMALL);
  const late = NOTICE * speed * part;
  const ready = (pedalRoom(speed) + READY * curve) * part;
  const eased = last.because === null && part < 1 ? most.slice().fill((limit + (curve - limit) * part) ** 2, nearestIndex(track.road, start)) : most;
  const bad = slowFrom(track, eased, speed, worst, calm + late + ready);
  const normal = slowFrom(track, eased, speed, easily(setup, machine), calm + late + ready);
  if (!bad || !normal) return unsure;
  const by = normal.at - READY * curve * part < bad.at - ready ? normal : bad;
  const from = Math.min(normal.at - READY * curve * part, bad.at - ready) - late;
  const bend: EarlierBend | null = by.because === null ? null : bendAround(track, most, by.because, speed);
  const tooLate = holdsOn(track.road, setup, from) ? start : Math.max(from, lastStamp(track, setup, machine, curve));
  return say({ kind: 'slow', speed: curve, start: from, tooLate, ...(bend ? { bend } : {}), care: care.bends }, late);
}

/** About where stamping on the brake stops working, on a normal day. */
function lastStamp(track: Track, setup: Setup, machine: Machine, curve: number): number {
  const { speed, grip } = setup;
  // Someone this late uses nearly all the grip in an earlier bend, not the share a sensible driver would.
  const stamped = slowFrom(track, limitsBefore(track, { ...setup, step: undefined, grip: 1.3 * grip }, curve), speed, hard(grip, machine));
  if (!stamped) return -Infinity;
  return Math.min(track.road.curve.start, stamped.at - pedalRoom(speed) + (stamped.because === null ? straightOn(track, machine) : 0));
}

/**
 * Would they stay in their lane without slowing at all? It's only worth driving when the curve leaves any doubt, so this
 * stays quick enough for the instant answer.
 */
function holdsOn(road: Road, setup: Setup, start: number): boolean {
  if (setup.speed ** 2 > 1.1 * setup.grip * G * road.curve.radius) return false;
  let sharpest = 0;
  const first = nearestIndex(road, start - CALM * setup.speed);
  for (let i = first; i <= nearestIndex(road, road.curve.end); i++) sharpest = Math.max(sharpest, Math.abs(road.kappa[i]));
  if (setup.speed ** 2 * sharpest < 0.65 * setup.grip * G) return true;
  return ignoring(road, setup, start - CALM * setup.speed) === 'round';
}

/** The answer by formula alone, in well under a millisecond, for while a knob turns. */
export const roughSlowDown = (road: Road, setup: Setup): SlowDown =>
  formulaFor(trackOf(withoutClimbs(road)), setup, machineFor(setup.car, setup.surface)).answer;

/** The full answer: the same formulas, driven by the simulated car. */
export function slowDown(road: Road, setup: Setup): SlowDown {
  const steps = slowDownInSteps(road, setup);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** Times to try again with more care before saying nothing worked. */
const TRIES = 14;

/** The same work in small pieces, so a worker can read its messages in between. */
export function* slowDownInSteps(short: Road, setup: Setup): Generator<void, SlowDown, void> {
  const machine = machineFor(setup.car, setup.surface);
  const bad: Setup = { ...setup, grip: worstGrip(setup.grip, setup.surface) };
  const care = { ...USUAL_CARE };
  let first: SlowDown | null = null;

  for (let tries = 0; tries < TRIES; tries++) {
    const formula = formulaFor(trackOf(withoutClimbs(short)), setup, machine, care);
    const { answer } = formula;
    first ??= answer;
    if (answer.kind === 'unsure') return answer;
    const from = (answer.start ?? short.curve.start) - CALM * setup.speed;
    // On a road too short for the answer, look at the same road with a longer straight in front.
    const extra = Math.max(0, Math.ceil((SPARE - from) / 50) * 50);
    const real = longer(short, extra);
    const road = withoutClimbs(real);
    // Climbs don't shorten an answer, but it has to work with them too.
    const grounds = road === real ? [road] : [road, real];
    const moved = extra === 0 ? answer : moveSpots(answer, extra);

    yield;
    const follows = (day: Setup): boolean => grounds.every((on) => stays(on, day, sensibleDriver(setup, moved), from + extra, ELBOW));
    if (!follows(bad) || !follows(setup)) {
      care.bends *= 0.97;
      care.brakes *= 0.96;
      continue;
    }
    if (moved.kind === 'fine') return answer;
    yield;
    const { most } = extra === 0 ? formula : formulaFor(trackOf(road), setup, machine, care);
    const aim = lowestAhead(most, nearestIndex(road, road.curve.start - READY * answer.speed), answer.speed);
    const stamps = (day: Setup) => (spot: number): boolean => stays(road, day, stampsAt(spot, aim, day, machine), spot - setup.speed, day === bad ? ELBOW : 0);
    if (!stamps(bad)(moved.start + formula.late)) {
      care.brakes *= 0.95;
      // More road didn't help, so it's the speed in the bends.
      if (tries > 2) care.bends *= 0.97;
      continue;
    }
    const never = answer.kind === 'slow' && answer.tooLate === short.curve.start && holdsOn(road, setup, moved.start);
    const tooLate = never ? road.curve.start : yield* lastThat(stamps(setup), moved.tooLate, road.curve.start, moved.start);
    return moveSpots({ ...moved, tooLate }, -extra);
  }
  return { kind: 'unsure', speed: first!.speed, start: null, tooLate: null, why: 'notFound' };
}

/** Lane to spare in every check, metres, so an answer doesn't hang on exactly where a drive began. */
const ELBOW = 0.12;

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

/**
 * What becomes of someone who holds this speed and never slows down on purpose, from a spot on the road to the end of its
 * curve. They're the ordinary driver: they steer, and only when it goes wrong do they grab more wheel and the brake. On
 * the same road and speed as a real drive, it says how that drive would have ended on another surface.
 */
export function ignoring(road: Road, setup: Setup, from = road.curve.start - SETS_OFF * setup.speed): Ending {
  const machine = machineFor(setup.car, setup.surface);
  const ride = new Ride(trackOf(road), startState(road, setup, Math.max(0, from)), setup.grip, DT, machine);
  const hands = ordinaryDriver(road, setup.speed, setup.car);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  const end = storyEnds(road);
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += DT) {
    hands(ride.c, ride.chi, time, DT, ask);
    ride.move(ask);
    if (ride.spun || Math.abs(ride.c[F.n]) > road.lane / 2) return 'crash';
  }
  return ride.leftLaneAt === null ? 'round' : 'wide';
}

/** Does the car stay in its lane until the curve is done? Nothing is kept, and it stops as soon as that's clear. */
function stays(road: Road, setup: Setup, driver: Driver, from: number, spare = 0): boolean {
  const ride = new Ride(trackOf(road), startState(road, setup, Math.max(0, from)), setup.grip, STEP, machineFor(setup.car, setup.surface));
  const hands = driver(road, setup.speed, setup.car);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  const end = storyEnds(road);
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += STEP) {
    hands(ride.c, ride.chi, time, STEP, ask);
    ride.move(ask);
    if (ride.over > -spare) return false;
    // On a slippery climb the car may not make it up. It's standing in its lane, and that's all that's asked here.
    if (ride.c[F.u] < CREEPING) return true;
    if (ride.spun) return false;
  }
  return true;
}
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
