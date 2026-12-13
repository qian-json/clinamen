/**
 * The choice this page is about: from which spot do you brake? One steady driver, one hard press of the brake, the same
 * on every surface. They hold their speed to the spot, press the pedal hard, keep it there until they're down to the speed
 * on the sign, and steer for the middle of the lane all the way.
 */
import {
  brakingDistance, cruiseGas, curveSpeedLimit, driveWith, DT, F, kmhToMps, mphToMps, mpsToKmh, mpsToMph, ordinaryDriver, startState, STRIDE,
  type Ask, type Drive, type Driver, type Road, type UnitSystem,
} from '../../../core/sim';
import { Ride } from '../../../core/sim/drive';
import { trackOf } from '../../../core/sim/track';
import { REACTION, worseThan } from '../sign/margin';
import { wholeDistance } from '../sign/steps';

/** A hard press, about 8 m/s² on a dry road. On ice it asks for far more than the tyres can give. */
const HARD = 0.8;
/** Seconds of calm driving to show before the earliest spot that could matter. */
const QUIET = 2.2;
/** Metres before the last spot that also have to work, so nobody is punished for braking early. */
export const SOONER = 40;
/** The sign also has to work for a driver who slows down this much more than it asks. */
const SLOWER = mphToMps(2);
/** The same drive started somewhere else lands on slightly different moments, so every spot keeps this much to spare, in metres. */
const HAIR = 1;
/** No check runs longer than this, in seconds. */
const LONGEST = 240;
/** The drive is over this far past the curve, in metres. What comes next is another curve's story. */
const PAST = 22;

export const brakesAt = (spot: number, slowTo: number): Driver => (road, speed) => {
  const steady = ordinaryDriver(road, speed);
  let slow = false;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    const u = c[F.u];
    if (c[F.s] < spot) {
      ask.brake = 0;
      ask.gas = Math.max(0, Math.min(1, cruiseGas(speed) + 0.25 * (speed - u)));
      return;
    }
    if (u <= slowTo) slow = true;
    ask.brake = slow ? 0 : HARD;
    ask.gas = slow ? Math.max(0, Math.min(0.3, cruiseGas(slowTo) + 0.12 * (slowTo - u))) : 0;
  };
};

export interface Question {
  road: Road;
  speed: number;
  grip: number;
  /** The speed they brake down to, m/s: the one on the sign. */
  slowTo: number;
  /** Where the drive starts, in metres along the road. */
  from: number;
}

/** The whole drive for one braking spot. It ends when the car stops or is clear of the curve. */
export function driveFor({ road, speed, grip, slowTo, from }: Question, spot: number, surface = grip): Drive {
  const setup = { speed, grip: surface };
  const drive = driveWith(road, startState(road, setup, from), setup, brakesAt(spot, slowTo), 12 + (road.curve.end - from) / Math.max(slowTo, 2));
  return upTo(drive, road.curve.end + PAST);
}

/** The first part of a drive, up to a spot on the road. A car that left its lane before that keeps its whole drive, to where it stops. */
function upTo(drive: Drive, spot: number): Drive {
  let frames = 1;
  while (frames < drive.frames && drive.data[frames * STRIDE + F.s] < spot) frames++;
  if (drive.leftLaneAt !== null && drive.leftLaneAt <= frames * drive.dt) return { ...drive, saved: false };
  return { ...drive, frames, leftLaneAt: null, saved: true };
}

/** Highest speed, rounded down to a whole mile or kilometre per hour, at which this driver stays in the lane without braking. */
export function signSpeed(road: Road, grip: number, units: UnitSystem): number {
  const [to, from] = units === 'us' ? [mpsToMph, mphToMps] : [mpsToKmh, kmhToMps];
  const holds = (speed: number) => {
    const start = Math.max(0, road.curve.start - 25);
    const setup = { speed, grip };
    return upTo(driveWith(road, startState(road, setup, start), setup, brakesAt(Infinity, 1), (road.curve.end + 40 - start) / speed), road.curve.end + 5).leftLaneAt === null;
  };
  let whole = Math.ceil(to(curveSpeedLimit(road.curve.radius, grip)) * 1.15);
  while (whole > 4 && !holds(from(whole))) whole--;
  return from(whole);
}

/**
 * What one road, speed and grip come to:
 * - `holds`: this driver stays in the lane without braking.
 * - `brake`: `last` is the last place, in metres along the road, where they can start to brake and still stay. `sign` is
 *   where the sign stands: sooner, so someone who reads it has time to react. It's a whole printed distance from the curve.
 * - `unsure`: braking is needed, but no spot passed every check. Then there's nothing to put on a sign.
 *
 * `slowTo` is the speed to be down to before the curve, m/s, in whole miles or kilometres an hour.
 */
export type Answer = { kind: 'holds' | 'unsure'; slowTo: number; last: null; sign: null } | { kind: 'brake'; slowTo: number; last: number; sign: number };

/** Where braking has to start, for one road, speed and grip. */
export function answerFor(road: Road, speed: number, grip: number, units: UnitSystem): Answer {
  const step = units === 'us' ? mphToMps(1) : kmhToMps(1);
  const from = startOf(road, speed, grip);
  const best = signSpeed(road, worseThan(grip), units);
  const none = { slowTo: best, last: null, sign: null };
  if (speed <= best || stays({ road, speed, grip, slowTo: best, from }, Infinity)) return { kind: 'holds', ...none };
  // Slowing down leaves the car a little unsettled, so now and then it needs to be a touch slower than that. On a curve
  // that gets tighter on the way it can be a few steps.
  for (let less = 0; less < 7 && best - less * step > 3 * step; less++) {
    const question = { road, speed, grip, slowTo: best - less * step, from };
    const sign = signSpot(question, units);
    const last = sign === null ? null : lastSpot(question);
    if (sign !== null && last !== null) return { kind: 'brake', slowTo: question.slowTo, last, sign };
  }
  return { kind: 'unsure', ...none };
}

/** Where a drive starts: a few calm seconds before the earliest spot that could matter. */
export const startOf = (road: Road, speed: number, grip: number): number => Math.max(0, road.curve.start - approachFor(road, speed, grip));

/**
 * The same drive without keeping it: does the car stay in its lane? Holding a steady speed on a straight changes nothing,
 * so it starts a second before the spot, and it's over as soon as the answer is clear.
 */
function stays({ road, speed, grip, slowTo, from }: Question, spot: number, surface = grip): boolean {
  const setup = { speed, grip: surface };
  const ride = new Ride(trackOf(road), startState(road, setup, Math.max(from, Math.min(spot, road.curve.start) - speed)), surface, DT);
  const hands = brakesAt(spot, slowTo)(road, speed);
  const ask: Ask = { steer: ride.c[F.steer], brake: 0, gas: 0 };
  const end = Math.min(road.curve.end + PAST, (road.n - 2) * road.ds);
  for (let time = 0; !ride.stopped && ride.c[F.s] < end && time < LONGEST; time += DT) {
    hands(ride.c, ride.chi, time, DT, ask);
    ride.move(ask);
    if (ride.leftLaneAt !== null) return false;
  }
  return true;
}

/** A spot only counts if braking sooner works as well. */
const solid = (question: Question, spot: number) =>
  stays(question, spot) && [1, 3, 5, 8, 15, SOONER].every((sooner) => stays(question, Math.max(question.from, spot - sooner)));

/** The last spot between two that passes, to within a metre, starting from where the hand formula expects it. Null when even the first one fails. */
function lastThat(passes: (spot: number) => boolean, first: number, final: number, expected: number): number | null {
  let [good, bad] = [-Infinity, Infinity];
  let at = Math.max(first, Math.min(final, expected));
  // Feel outward until it lies between a spot that passes and one that doesn't.
  for (let step = 5; good === -Infinity || bad === Infinity; step *= 2) {
    if (passes(at)) {
      if (at >= final) return final;
      good = at;
      at = Math.min(final, at + step);
    } else {
      if (at <= first) return null;
      bad = at;
      at = Math.max(first, at - step);
    }
  }
  while (bad - good > 1) {
    const middle = (good + bad) / 2;
    if (passes(middle)) good = middle;
    else bad = middle;
  }
  return good;
}

const lastSpot = (question: Question): number | null => {
  const { road: { curve }, speed, slowTo, grip, from } = question;
  const spot = lastThat((at) => solid(question, at), from, curve.start, curve.start - brakingDistance(speed, slowTo, grip));
  return spot === null ? null : Math.max(from, spot - HAIR);
};

/** Where the sign goes, so that braking late, slowing down too much and slicker ice all still work out, even together. */
function signSpot(question: Question, units: UnitSystem): number | null {
  const { road: { curve }, speed, grip, slowTo, from } = question;
  const late = REACTION * speed + HAIR;
  const worse = worseThan(grip);
  const passes = (spot: number) =>
    [worse, grip].every((surface) => [slowTo - SLOWER, slowTo].every((slow) => stays({ ...question, slowTo: slow }, spot, surface)));
  const braking = lastThat(passes, from + late, curve.start, curve.start - brakingDistance(speed, slowTo, worse));
  if (braking === null) return null;
  // That spot can be a lucky one. A step or two sooner is usually solid, and if not, the speed has to come down.
  for (let far = wholeDistance(curve.start - braking + late, units), tries = 0; tries < 6; far = wholeDistance(far + 2, units), tries++) {
    const sign = curve.start - far;
    if ([late, late * 0.8, late * 0.6, late * 0.4, late * 0.2, 0, -SOONER].every((later) => passes(Math.max(from, sign + later)))) return sign;
  }
  return null;
}

/** How much road a speed and grip call for before the curve: enough to react and slow down, a few calm seconds, and room to try sooner. */
const approachFor = (road: Road, speed: number, grip: number): number => {
  const worse = worseThan(grip);
  return brakingDistance(speed, curveSpeedLimit(road.curve.radius, worse) * 0.7, worse * 0.9) + (QUIET + REACTION) * speed + SOONER;
};

/** Where along the road this drive is at one moment. */
export const spotAt = (drive: Drive, seconds: number): number => {
  const frame = Math.max(0, Math.min(drive.frames - 1, Math.round(seconds / drive.dt)));
  return drive.data[frame * STRIDE + F.s];
};
