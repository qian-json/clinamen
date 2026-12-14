import { CAR, DT } from './car';
import { holdSpeed, Ride, startState, type Ask, type Hands } from './drive';
import { carefulDriver, type Driver } from './driver';
import { machineFor, type Machine } from './machine';
import { extendBack } from './road';
import { approachTo, curveSpeed, easily, gentleGas, hard, lateLean, NOTICE, pedalRoom, sensibleLean, slowFrom, spare, straightOn, type Approach } from './sensible';
import { worstGrip } from './surfaces';
import { gradeAt, nearestIndex, trackOf, type Track } from './track';
import { F, type Road, type Setup, type SlowDown } from './types';
import { G } from './units';

/**
 * Where an ordinary driver should start to slow down for the road's curve.
 *
 * The formulas in sensible.ts give an answer straight away. It's the earlier of two spots:
 * - a normal day: they notice, then brake the way people usually brake
 * - a bad day: the road is as slippery as that surface gets, they act 2.5 seconds after the spot, and then stamp on it
 * The full answer lets the simulated car drive the bad day and moves the spot back if it needs more room than that.
 */

/** Nobody needs the whole 2.5 seconds to lose one mile an hour. It grows to that over this much extra speed, as a share. */
const SMALL = 0.12;

/** Below this, m/s, it isn't a speed for a curve any more. Only a steep hill of wet ice asks for it. */
const CRAWL = 2;

interface Formula {
  kind: SlowDown['kind'];
  /** Speed for the curve. */
  speed: number;
  /** Metres covered before the late driver acts. */
  late: number;
  /** Where the spots are for a normal day, and where the bad-day driver and the hard-braking one have to act. */
  normal: number;
  bad: number;
  last: number;
  approach: Approach;
}

function formulaFor(track: Track, setup: Setup, machine: Machine, curve = curveSpeed(track, setup)): Formula {
  const { speed, grip } = setup;
  const { start } = track.road.curve;
  const approach = approachTo(track, curve, sensibleLean(setup));
  const nothing = { speed: Number.isFinite(curve) ? curve : speed, late: 0, normal: start, bad: start, last: start, approach };
  if (curve < CRAWL) return { kind: 'unsure', ...nothing };
  if (speed <= curve) return { kind: 'fine', ...nothing };
  const late = NOTICE * speed * smooth((speed / curve - 1) / SMALL);
  const pedal = pedalRoom(speed) * smooth((speed / curve - 1) / SMALL);
  const normal = slowFrom(track, approach, speed, easily(setup, machine));
  const bad = slowFrom(track, approach, speed, hard(worstGrip(grip, setup.surface), machine));
  const last = slowFrom(track, approachTo(track, curve, lateLean(setup)), speed, hard(grip, machine));
  if (normal === null || bad === null || last === null) return { kind: 'unsure', ...nothing };
  return { kind: 'slow', speed: curve, late, normal: normal - late, bad: bad - pedal, last: Math.min(start, last - pedal + straightOn(track, machine)), approach };
}

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

const answer = (kind: 'fine' | 'unsure', speed: number): SlowDown => ({ kind, speed, start: null, tooLate: null });

/** The answer by formula alone, in well under a millisecond, for while a knob turns. */
export function roughSlowDown(road: Road, setup: Setup): SlowDown {
  const found = formulaFor(trackOf(road), setup, machineFor(setup.car, setup.surface));
  if (found.kind !== 'slow') return answer(found.kind, found.speed);
  const start = Math.min(found.normal, found.bad - found.late);
  return { kind: 'slow', speed: found.speed, start, tooLate: Math.max(start, found.last) };
}

/** The full answer: the same formulas, with the parts that matter driven by the simulated car. */
export function slowDown(road: Road, setup: Setup): SlowDown {
  const steps = slowDownInSteps(road, setup);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same work in small pieces, so a worker can read its messages in between. */
export function* slowDownInSteps(short: Road, setup: Setup): Generator<void, SlowDown, void> {
  const machine = machineFor(setup.car, setup.surface);
  const bad: Setup = { ...setup, grip: worstGrip(setup.grip, setup.surface) };

  // 1. A speed that holds in this very curve, with its bumps and tight spots, on a bad day.
  const formula = curveSpeed(trackOf(short), setup);
  const curve = Number.isFinite(formula) ? speedThatHolds(short, bad, formula) : formula;
  if (curve === null) return answer('unsure', formula);
  const first = formulaFor(trackOf(short), setup, machine, curve);
  if (first.kind !== 'slow') return answer(first.kind, first.speed);

  // 2. On a road too short for the answer, look at the same road with a longer straight in front.
  const earliest = Math.min(first.normal, first.bad - first.late);
  const extra = Math.max(0, Math.ceil((SPARE - earliest) / 50) * 50);
  const road = longer(short, extra);
  const { approach, late, normal, last, bad: badSpot } = extra ? formulaFor(trackOf(road), setup, machine, curve) : first;
  const stamps = (day: Setup) => (spot: number): boolean => stays(road, day, stampsAt(spot, approach, day, machine), spot);

  const acted = yield* lastThat(stamps(bad), badSpot, road.curve.start);
  if (acted === null) return answer('unsure', curve);
  const start = Math.min(normal, badSpot - late, acted - late);
  const tooLate = (yield* lastThat(stamps(setup), last, road.curve.start)) ?? start;
  return { kind: 'slow', speed: curve, start: start - extra, tooLate: Math.max(start, tooLate) - extra };
}

/** Metres of road in front of the formula's spot, for the search to try earlier ones. */
const SPARE = 250;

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

/**
 * Holds their speed to a spot, then stamps on the brake until they're slow enough for what's ahead. In a bend on the
 * way they ease off as much as the bend needs. In the curve itself they're too late for that, and keep stamping.
 */
const stampsAt = (spot: number, { aim }: Approach, day: Setup, machine: Machine): Driver => (road, speed, car) => {
  const track = trackOf(road);
  const steady = carefulDriver(day.grip)(road, speed, car);
  let braking = true;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    const grade = gradeAt(track, c[F.s]);
    if (c[F.s] < spot) return void Object.assign(ask, holdSpeed(speed, c[F.u], grade, machine));
    const wanted = Math.sqrt(aim[nearestIndex(road, c[F.s])]);
    braking = c[F.u] > wanted + (braking ? 0 : 0.3);
    if (!braking) {
      Object.assign(ask, holdSpeed(wanted, c[F.u], grade, machine));
      ask.gas = Math.min(ask.gas, gentleGas(day.grip, c[F.u]));
      return;
    }
    ask.gas = 0;
    ask.brake = 1;
    if (c[F.s] >= road.curve.start - 1) return;
    const bend = Math.max(Math.abs(road.kappa[nearestIndex(road, c[F.s])]), Math.abs(road.kappa[nearestIndex(road, c[F.s] + 0.3 * c[F.u])]));
    if (bend < 1e-4 || c[F.s] + 0.3 * c[F.u] >= road.curve.start) return;
    const share = machine.abs * spare(day.grip, c[F.u] * c[F.u], bend);
    ask.brake = Math.max(0, ((share * day.grip - CAR.rolling) * G) / CAR.fullBrake);
  };
};

/** Does the car stay in its lane until the curve is done? Nothing is kept, and it stops as soon as that's clear. */
function stays(road: Road, setup: Setup, driver: Driver, spot: number): boolean {
  // A steady second on the way there changes nothing, so begin just before it gets interesting.
  const from = Math.max(0, Math.min(spot, road.curve.start) - setup.speed);
  const ride = new Ride(trackOf(road), startState(road, setup, from), setup.grip, STEP, machineFor(setup.car, setup.surface));
  const hands: Hands = driver(road, setup.speed, setup.car);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  const end = Math.min(road.curve.end + PAST, (road.n - 2) * road.ds);
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += STEP) {
    hands(ride.c, ride.chi, time, STEP, ask);
    ride.move(ask);
    if (ride.leftLaneAt !== null) return false;
    // On a slippery climb the car may not make it up. It's standing in its lane, and that's all that's asked here.
    if (ride.c[F.u] < CREEPING) return true;
    if (ride.spun) return false;
  }
  return true;
}
/** Double time steps. Twice as quick, and the spots move by less than CLOSE. */
const STEP = 2 * DT;
const CREEPING = 0.3;
/** Metres past the curve where its story ends, and the longest drive worth checking, seconds. */
const PAST = 10;
const LONGEST = 240;

/** Keeps a steady speed, or lets it drop when a climb asks for more than the tyres have. */
const steadyOn = (grip: number): Driver => (road, speed, car) => {
  const steady = carefulDriver(grip)(road, speed, car);
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    ask.gas = Math.min(ask.gas, gentleGas(grip, c[F.u]));
  };
};

/** The curve's speed by formula, or a bit less when this car doesn't hold it. Null when even much less isn't enough. */
function speedThatHolds(road: Road, setup: Setup, speed: number): number | null {
  const holds = (share: number): boolean => stays(road, { ...setup, speed: share * speed }, steadyOn(setup.grip), Math.max(0, road.curve.start - 10));
  if (holds(1)) return speed;
  let [good, bad] = [0.6, 1];
  if (!holds(good)) return null;
  while (bad - good > 0.01) {
    const middle = (good + bad) / 2;
    if (holds(middle)) good = middle;
    else bad = middle;
  }
  return 0.99 * good * speed;
}

/**
 * The last spot that passes, when earlier spots pass and later ones don't. Starts from where the formula puts it,
 * feels outward, then halves the gap. A spot can also pass by luck, so a few earlier ones have to pass as well.
 */
function* lastThat(passes: (spot: number) => boolean, guess: number, final: number): Generator<void, number | null, void> {
  let good = -Infinity;
  let bad = Infinity;
  let at = Math.max(0, Math.min(final, guess));
  for (let step = 3; good === -Infinity || bad === Infinity; step *= 2) {
    yield;
    if (passes(at)) {
      good = at;
      if (at >= final) break;
      at = Math.min(final, at + step);
    } else {
      if (at <= 0) return null;
      bad = at;
      at = Math.max(0, at - step);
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
    if (spot <= 0) break;
    if (!passes(spot)) return yield* lastThat(passes, spot - SOONER[0], spot);
  }
  return good;
}
const CLOSE = 0.5;
const SOONER = [1.5, 4, 9, 20];
