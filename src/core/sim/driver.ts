import { holdSpeed, run, type Ask, type Hands } from './drive';
import { machineFor } from './machine';
import { roadLength } from './road';
import { centreRoom, gradeAt, nearestIndex, trackOf } from './track';
import { F, STRIDE, type CarSpec, type CarState, type Drive, type Road, type Setup } from './types';
import { G } from './units';

/** Makes a fresh driver for one drive on one road. `speed` is the speed they mean to keep. They know their own car. */
export type Driver = (road: Road, speed: number, car?: CarSpec) => Hands;

/**
 * An ordinary person at the wheel. They are never told the grip, so on ice they do just what works on a
 * dry road:
 * - hold their speed, up and down hills too, and look about a second ahead, steering toward where the lane goes
 * - when the car doesn't turn the way the wheel says it should, take a moment to notice, then steer more
 * - then lift off the gas and stamp on the brake
 */
export const ordinaryDriver: Driver = (road, speed, car) => steersFor(road, speed, car, LOOK, true);

/**
 * The same person when they know what the road is like. The slipperier it is, the further ahead they look and the
 * softer they steer, because small corrections are all an icy road allows. They don't panic. `grip` is what they expect.
 */
export const carefulDriver = (grip: number): Driver => (road, speed, car) => {
  const slippery = Math.max(0, Math.min(1, (0.35 - grip) / 0.25));
  return steersFor(road, speed, car, LOOK + (LOOK_ON_ICE - LOOK) * slippery, false);
};

function steersFor(road: Road, speed: number, car: CarSpec | undefined, seconds: number, startles: boolean): Hands {
  const track = trackOf(road);
  const machine = machineFor(car);
  let wanted = Number.NaN;
  let wrongFor = 0;
  let alarmedFor = 0;

  return (c: Float64Array, chi: number, _time: number, dt: number, ask: Ask) => {
    const u = Math.max(c[F.u], 1);
    const look = Math.max(7, seconds * u);
    const drift = chi + c[F.v] / u;

    // Where the lane will be at the look-ahead point, against where the car is heading. They also feel
    // the car swing: too little and they add wheel early, too much and they ease off.
    const swing = c[F.r] / u - road.kappa[nearestIndex(road, c[F.s])];
    const miss = c[F.n] + look * drift + 0.5 * look * look * swing - sideways(road, c[F.s], look);
    const bend = (-2 * miss) / (look * look);
    // Years of dry roads have taught them how much wheel a bend needs.
    const learned = machine.wheelbase + 0.0011 * u * u;
    const aim = bend * learned * (alarmedFor > 0 ? 1.7 : 1);
    if (Number.isNaN(wanted)) wanted = c[F.steer];
    wanted += ((aim - wanted) * dt) / HANDS;

    // "It isn't turning, and I'm about to go off": the car swings much less than the wheel promises while
    // it slips to the outside, with the edge close.
    const side = Math.sign(c[F.steer]);
    const promised = (u * Math.abs(c[F.steer])) / learned;
    const missing = promised - c[F.r] * side;
    const outside = -c[F.n] * side;
    const edgeClose = outside > 0.3 && centreRoom(road.lane, machine) - outside < EDGE_CLOSE * u * -drift * side;
    const feelsWrong = startles && edgeClose && missing * u > 0.04 * G && missing > 0.25 * promised;
    wrongFor = feelsWrong ? wrongFor + dt : Math.max(0, wrongFor - dt);
    if (wrongFor > NOTICE || alarmedFor > 0) alarmedFor += dt;

    ask.steer = clamp(wanted, 0.5);
    const pedals = holdSpeed(speed, c[F.u], gradeAt(track, c[F.s]), machine);
    ask.gas = alarmedFor > 0 ? 0 : pedals.gas;
    ask.brake = alarmedFor > FOOT_MOVES ? PANIC_BRAKE : pedals.brake;
  };
}

/** How far ahead they look, seconds. */
const LOOK = 0.95;
const LOOK_ON_ICE = 1.6;

/** Delay between seeing and the hands moving, seconds. */
const HANDS = 0.18;
/** How long something has to feel wrong before they react, and then how long until the foot is on the brake. */
const NOTICE = 0.35;
const FOOT_MOVES = 0.3;
/** The edge is close when they'd drift over it in this many seconds. */
const EDGE_CLOSE = 1.2;
/** How hard they stamp. A normal emergency stop on a dry road, far more than ice can use. */
const PANIC_BRAKE = 0.55;

const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

/** How far the lane centre moves sideways over the next `distance` metres, seen from its direction at s. */
function sideways(road: Road, s: number, distance: number): number {
  const first = Math.max(0, Math.min(road.n - 1, Math.ceil(s / road.ds)));
  let total = 0;
  for (let i = first; i < road.n; i++) {
    const left = s + distance - i * road.ds;
    if (left <= 0) break;
    total += left * road.kappa[i] * road.ds;
  }
  return total;
}

/** Let a driver drive this road from a given moment. */
export function driveWith(road: Road, start: CarState, setup: Setup, driver: Driver, seconds = enoughTime(road, start, setup)): Drive {
  return run(road, start, setup, driver(road, setup.speed, setup.car), { seconds });
}

/** Long enough to reach the end of the road at the chosen speed, with some to spare. */
const enoughTime = (road: Road, start: CarState, setup: Setup): number =>
  Math.min(240, 10 + (1.3 * (roadLength(road) - start.s)) / Math.max(setup.speed, 1));

/**
 * Follow a recorded drive up to a moment, then let someone else take over. With a way out as `next`, this
 * is the whole "saved" story as one drive. Both need the same time between frames.
 */
export function splice(before: Drive, frame: number, next: Drive): Drive {
  const keep = Math.max(0, Math.min(before.frames, frame));
  const data = new Float32Array((keep + next.frames) * STRIDE);
  data.set(before.data.subarray(0, keep * STRIDE));
  data.set(next.data, keep * STRIDE);
  const later = next.leftLaneAt === null ? null : keep * before.dt + next.leftLaneAt;
  const alreadyOut = before.leftLaneAt !== null && before.leftLaneAt < keep * before.dt;
  return {
    dt: next.dt,
    frames: keep + next.frames,
    data,
    leftLaneAt: alreadyOut ? before.leftLaneAt : later,
    saved: next.saved && !alreadyOut,
  };
}
