import { advance, CAR, DT, engineForce, isStopped, packState } from './car';
import { isClear, isSpinning, isSteady, locate, nearestIndex, overLine, snowDepth, trackOf, type Track } from './track';
import { F, STRIDE, type CarState, type Drive, type Road, type Setup } from './types';
import { G } from './units';

/** What a driver asks the car for, filled in place: steering angle, brake pedal, gas pedal. */
export interface Ask {
  steer: number;
  brake: number;
  gas: number;
}

/**
 * Anyone or anything that can drive. `c` is the car right now in the order of F, `chi` the angle between
 * the car and the road, `time` the seconds since this driver took the wheel and `dt` the time step.
 */
export type Hands = (c: Float64Array, chi: number, time: number, dt: number, ask: Ask) => void;

export interface RunOptions {
  seconds: number;
  /** Keep every how many time steps as a frame. */
  every?: number;
  /** Stop recording this many seconds after the car is through the curve and in control. */
  afterClear?: number;
  dt?: number;
}

/** Time steps between frames in a drive: 0.02 s, so 50 frames a second. */
export const FRAME_STEPS = 2;

/** A car at the start of the road, in the middle of its lane, already doing the chosen speed. */
export function startState(road: Road, setup: Setup, from = 0): CarState {
  const i = nearestIndex(road, from);
  return {
    t: 0,
    x: road.x[i],
    y: road.y[i],
    psi: road.psi[i],
    u: setup.speed,
    v: 0,
    r: road.kappa[i] * setup.speed,
    steer: road.kappa[i] * CAR.wheelbase,
    brake: 0,
    gas: cruiseGas(setup.speed),
    s: i * road.ds,
    n: 0,
  };
}

/** Gas pedal that just cancels rolling and air drag, so the car neither gains nor loses speed. */
export function cruiseGas(speed: number): number {
  const engine = engineForce(speed) / CAR.mass;
  const need = CAR.rolling * G + CAR.air * speed * speed;
  return Math.min(1, (need + CAR.coast) / (engine + CAR.coast));
}

/**
 * One car on one road, moved a step at a time, with the rules from track.ts applied as it goes. Every
 * drive in the project comes through here, from the crash to the way out, the light trails and a person
 * at the keyboard, so they all obey the same car and the same rules.
 */
export class Ride {
  /** The car right now, in the order of F. */
  readonly c: Float64Array;
  /** Angle between the car and the road. */
  chi: number;
  steps = 0;
  /** Seconds after this ride began, or null while the car is still in its lane. */
  leftLaneAt: number | null = null;
  spun = false;
  stopped = false;
  /** Step at which the car was past the curve and in control, or Infinity. */
  clearAt = Infinity;

  constructor(
    readonly track: Track,
    start: CarState,
    private readonly grip: number,
    private readonly dt: number,
  ) {
    this.c = packState(start, new Float64Array(STRIDE));
    this.chi = locate(track, this.c);
    this.look();
  }

  move(ask: Ask): void {
    moveOn(this.track, this.c, this.chi, ask.steer, ask.brake, ask.gas, this.grip, this.dt);
    this.chi = locate(this.track, this.c);
    this.steps++;
    this.look();
  }

  /** Has the drive gone well so far, and would it count as saved if it ended here? */
  get saved(): boolean {
    if (this.leftLaneAt !== null || this.spun) return false;
    return this.stopped || this.clearAt < Infinity || isSteady(this.track, this.c, this.chi, this.grip);
  }

  private look(): void {
    const { track, c, chi } = this;
    if (this.leftLaneAt === null && overTheLine(track, c, chi) > 0) this.leftLaneAt = this.steps * this.dt;
    if (!this.spun && isSpinning(c)) this.spun = true;
    this.stopped = isStopped(c);
    if (this.stopped) c[F.u] = c[F.v] = c[F.r] = 0;
    if (this.clearAt === Infinity && isClear(track, c, chi, this.grip)) this.clearAt = this.steps;
  }
}

/**
 * Let a driver drive from a given moment and record it. Stops when the car stops, when the road runs out,
 * or when time is up.
 */
export function run(road: Road, start: CarState, setup: Setup, hands: Hands, options: RunOptions): Drive {
  const { seconds, every = FRAME_STEPS, afterClear = Infinity, dt = DT } = options;
  const ride = new Ride(trackOf(road), start, setup.grip, dt);
  const { c, track } = ride;
  const steps = Math.ceil(seconds / dt);
  const rollOn = afterClear / dt;
  const buffer = new Float32Array((Math.floor(steps / every) + 2) * STRIDE);
  const ask: Ask = { steer: c[F.steer], brake: 0, gas: 0 };

  let frames = 0;
  for (let k = 0; ; k++) {
    const done = ride.stopped || k >= steps || c[F.s] >= track.length - 1 || k >= ride.clearAt + rollOn;
    if (done || k % every === 0) {
      buffer.set(c, frames * STRIDE);
      frames++;
    }
    if (done) break;
    hands(c, ride.chi, k * dt, dt, ask);
    ride.move(ask);
  }

  return {
    dt: every * dt,
    frames,
    data: buffer.slice(0, frames * STRIDE),
    leftLaneAt: ride.leftLaneAt,
    saved: ride.saved,
  };
}

/** One time step including the snow bank, if the car is in it. */
export function moveOn(
  track: Track,
  c: Float64Array,
  chi: number,
  steer: number,
  brake: number,
  gas: number,
  grip: number,
  dt: number,
): void {
  const { lane } = track.road;
  if (Math.abs(c[F.n]) < lane / 2 - CAR.width / 2) {
    advance(c, steer, brake, gas, grip, dt, 0, 0);
    return;
  }
  const sin = Math.sin(chi);
  const front = snowDepth(c[F.n] + CAR.toFront * sin, lane);
  const rear = snowDepth(c[F.n] - CAR.toRear * sin, lane);
  advance(c, steer, brake, gas, grip, dt, front, rear);
}

export const overTheLine = (track: Track, c: Float64Array, chi: number): number =>
  overLine(c[F.n], chi, track.road.kappa[nearestIndex(track.road, c[F.s])], track.road.lane);

/** The car at one frame of a drive, ready to drive on from. */
export function stateAt(drive: Drive, frame: number, startTime = 0): CarState {
  const k = Math.max(0, Math.min(drive.frames - 1, Math.round(frame))) * STRIDE;
  const d = drive.data;
  return {
    t: startTime + (k / STRIDE) * drive.dt,
    x: d[k + F.x],
    y: d[k + F.y],
    psi: d[k + F.psi],
    u: d[k + F.u],
    v: d[k + F.v],
    r: d[k + F.r],
    steer: d[k + F.steer],
    brake: d[k + F.brake],
    gas: d[k + F.gas],
    s: d[k + F.s],
    n: d[k + F.n],
  };
}

export const driveSeconds = (drive: Drive): number => (drive.frames - 1) * drive.dt;
