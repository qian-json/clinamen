/**
 * The car in free drive: a long road, any speed, as long as you like. Gas is gas, the brake is a pedal, the wheel is yours
 * and time runs as it really does. It only ends when the car leaves the road for good, and even then you get it back.
 */
import { CAR, G, laneAt, type Field, machineFor, overLine, takeWheel, type Ask, type CarState, type Player, type Road, type Setup } from '../../core/sim';
import type { Pull } from './control';
import { paveAcross, pavedOn, pointOn } from './path';
import { bendAhead, spareBrake, spareGas, wheelRange } from './wheel';
import type { Ride } from './ride';

export interface FreeRide extends Ride {
  /** Curves driven round without leaving the road. */
  readonly made: number;
  /** True at the end of the road, where it stops. */
  readonly atEnd: boolean;
  /** True while it stands still and somebody steers all the way to one side. Long enough of that turns it around. */
  readonly turning: number;
  /** The same car on another road, or another day, from where it is now. */
  switchTo(road: Road, setup: Setup, state?: CarState): void;
  /** True when leaving the road ends the run. Without, they drive on wherever the car goes. */
  judging: boolean;
  /** True while the car is off the paving or sideways, whether or not that ends anything. */
  readonly off: boolean;
}

/** A curve to count, in metres along the road. */
export interface Counted { start: number; end: number }

/** Past the edge of the road by this much, in metres, a car that's still moving has left it. */
const OFF = 2.2;
/** Faster than this, m/s, being off the road or sideways counts. Slower is parking on the verge. */
const MOVING = 5;
/** Sideways this far, radians, is a spin. */
const SPIN = 0.9;
/** Seconds of steering all the way while standing still that turn the car around. */
const TURN = 0.9;
/** Metres before the end of the road where it stops. */
const END = 25;
/** Seconds of driving that are kept, so the way back from a crash has enough to go on. */
const KEPT = 20;

const between = (low: number, high: number, x: number) => Math.max(0, Math.min(1, (x - low) / (high - low)));

/** Metres either side of the car where the ground's slope is measured: wide enough to skip over clods and ruts. */
const SPAN = 1.5;

/**
 * `fine` is how fast it's fine to be going, m/s, at a distance along the road. `ground` is the height of the land at a
 * point, given the distance along the road it's near, so off the road the car feels the hills it drives on.
 */
export function startFreeRide(
  first: Road,
  setup0: Setup,
  start: CarState,
  curves: () => readonly Counted[],
  leftHand: boolean,
  fine: (s: number) => number = () => Infinity,
  ground?: (x: number, y: number, near: number) => number,
): FreeRide {
  let road = first, setup = setup0, machine = machineFor(setup.car, setup.surface);
  let player: Player = takeWheel(paveAcross(road, leftHand), start, setup);
  const shown: CarState = { ...start }, ask: Ask = { steer: 0, brake: 0, gas: 0 };
  let started = false, outcome: Ride['outcome'] = 'driving', made = 0, turning = 0, steeredOff = false, judging = true, off = false;
  /** When this run began, and when a wheel last went over the edge while it's still over. */
  let runFrom = start.t, outAt: number | null = null;
  /** The curve being driven now, so it counts once. */
  let inCurve: Counted | null = null;

  const field: Field = { x: 0, y: 0 };
  /** The slope of the field under the car, once it's near the edge of the paving. Nearer the middle the road's own hill is enough. */
  const slope = (): Field | null => {
    const now = car(), paved = pavedOn(road, leftHand, now.s);
    if (!ground || (now.n < paved.left - 1 && now.n > paved.right + 1)) return null;
    field.x = (ground(now.x + SPAN, now.y, now.s) - ground(now.x - SPAN, now.y, now.s)) / (2 * SPAN);
    field.y = (ground(now.x, now.y + SPAN, now.s) - ground(now.x, now.y - SPAN, now.s)) / (2 * SPAN);
    return field;
  };

  const car = () => player.state, atEnd = () => car().s > road.n * road.ds - END;
  const restart = (from: CarState) => {
    player = takeWheel(paveAcross(road, leftHand), from, setup);
    runFrom = from.t;
  };

  function follow(pull: Pull): void {
    const now = car(), u = Math.max(0, now.u);
    const bend = bendAhead(road, now.s, u), most = wheelRange(u, setup.grip, bend);
    const past = between(1, 1.15, Math.hypot(pull.x, pull.y));
    ask.steer = -pull.x * most;
    const brake = Math.max(0, pull.y - 0.06) / 0.94, gas = Math.max(0, -pull.y - 0.06) / 0.94;
    // Like ABS, as in the drive to one curve.
    const here = Math.abs(road.kappa[Math.max(0, Math.min(road.n - 1, Math.round(now.s / road.ds)))]), spare = spareGas(u, now.r, bend, setup.grip);
    ask.brake = Math.min(1, (brake * (past + (1 - past) * spareBrake(u, now.r, here, setup.grip)) * setup.grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
    // As much as the tyres can take, less what they need for turning, and that's all the engine is asked for. Without it
    // a held pedal in a bend leaves the front tyres nothing to steer with.
    ask.gas = gas > 0 ? Math.min(1, (gas * spare * setup.grip * G * CAR.mass) / CAR.driveForce) : 0;
  }

  /** Off the road for good, or spinning, at speed. */
  function judge(): void {
    const now = car(), speed = Math.hypot(now.u, now.v), paved = pavedOn(road, leftHand, now.s);
    const past = now.n > 0 ? now.n - paved.left : paved.right - now.n;
    const chi = now.psi - pointOn(road, now.s).psi;
    if (overLine(now.n, chi, road.kappa[Math.max(0, Math.min(road.n - 1, Math.round(now.s / road.ds)))], laneAt(road, now.s), machine) > 0) outAt ??= now.t - runFrom;
    else outAt = null;
    const sideways = speed > MOVING && Math.abs(Math.atan2(now.v, now.u)) > SPIN;
    off = past > 0 || sideways;
    if (judging && ((past > OFF && speed > MOVING) || sideways || player.ending === 'spun')) {
      outcome = 'lost';
      // At a speed that was fine there, it was the steering, or the lack of it.
      steeredOff = !sideways && speed < 1.1 * fine(now.s) + 0.5;
      return;
    }
    const curve = curves().find((one) => now.s > one.start && now.s < one.end + 10) ?? null;
    if (inCurve && curve !== inCurve) made++;
    inCurve = curve;
    // Long runs are cut, so a crash only has to look back over the last stretch.
    if (now.t - runFrom > KEPT && !curve && outAt === null) restart({ ...now });
  }

  return {
    state: shown,
    get outcome() {
      return outcome;
    },
    entry: null,
    get over() {
      return player.over;
    },
    get steeredOff() {
      return steeredOff;
    },
    stuck: false,
    get started() {
      return started;
    },
    clearUntil: Infinity,
    get made() {
      return made;
    },
    get atEnd() {
      return atEnd();
    },
    get turning() {
      return turning / TURN;
    },
    get judging() {
      return judging;
    },
    set judging(on) {
      judging = on;
    },
    get off() {
      return off;
    },
    take() {
      started = true;
    },
    skip() {},
    move(pull, seconds, freeze = 1) {
      if (!started) return void Object.assign(shown, car());
      if (outcome === 'driving') {
        follow(pull);
        const still = car().u < 0.3;
        // Standing still, the wheel turned all the way: that's a turn in the road.
        turning = still && Math.abs(pull.x) > 0.8 ? turning + seconds : 0;
        // Gas from standing still sets off again, which the simulation counts as a new run.
        if (player.over && ask.gas > 0 && !atEnd()) restart({ ...car(), u: Math.max(0.5, car().u) });
        if (atEnd() && car().u > 0.3) ask.brake = 1;
      }
      player.field = slope();
      player.drive(ask, seconds * freeze);
      Object.assign(shown, car());
      if (outcome === 'driving') judge();
    },
    record() {
      // Where it went wrong is the time it didn't come back from.
      const film = player.record();
      return { ...film, leftLaneAt: outAt ?? Math.max(0, (film.frames - 1) * film.dt) };
    },
    switchTo(next, nextSetup, from = car()) {
      [road, setup, machine] = [next, nextSetup, machineFor(nextSetup.car, nextSetup.surface)];
      outcome = 'driving';
      [outAt, turning, inCurve] = [null, 0, null];
      restart({ ...from });
      Object.assign(shown, car());
    },
  };
}
