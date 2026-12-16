import { advance, CAR, DT, engineForce, isStanding, isStopped, packState } from './car';
import { machineFor, USUAL, type Machine } from './machine';
import { gradeAt, isClear, isSpinning, isSteady, locate, nearestIndex, overLine, trackOf, vergeDepth, type Track } from './track';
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
  const machine = machineFor(setup.car, setup.surface);
  const pedals = holdSpeed(setup.speed, setup.speed, gradeAt(trackOf(road), i * road.ds), machine);
  return {
    t: 0,
    x: road.x[i],
    y: road.y[i],
    psi: road.psi[i],
    u: setup.speed,
    v: 0,
    r: road.kappa[i] * setup.speed,
    steer: road.kappa[i] * machine.wheelbase,
    brake: pedals.brake,
    gas: pedals.gas,
    s: i * road.ds,
    n: 0,
  };
}

/** Gas pedal that just cancels rolling and air drag, so the car neither gains nor loses speed. */
export function cruiseGas(speed: number, machine: Machine = USUAL): number {
  const engine = engineForce(speed) / CAR.mass;
  const need = CAR.rolling * G + machine.air * speed * speed;
  return Math.min(1, (need + CAR.coast) / (engine + CAR.coast));
}

/**
 * Pedals of someone who means to keep a speed and is doing `now`. Only a hill can make them brake: on a flat
 * road easing off the gas is enough. `grade` is the rise per metre under the car. `change` is for someone who
 * means to speed up or slow down as they go, m/s².
 */
export function holdSpeed(speed: number, now: number, grade: number, machine: Machine = USUAL, change = 0): { gas: number; brake: number } {
  const gas = cruiseGas(speed, machine) + 0.25 * (speed - now);
  if (grade === 0 && change === 0) return { gas: Math.max(0, gas), brake: 0 };
  const engine = engineForce(speed) / CAR.mass + CAR.coast;
  const wanted = gas + (G * grade + change) / engine;
  return wanted >= 0 ? { gas: Math.min(1, wanted), brake: 0 } : { gas: 0, brake: Math.min(1, (-wanted * engine) / CAR.fullBrake) };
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
  /** How far the body is over the line right now, metres. Below zero it's inside, with that much to spare. */
  over = -Infinity;
  spun = false;
  stopped = false;
  /** Step at which the car was past the curve and in control, or Infinity. */
  clearAt = Infinity;
  /**
   * How the field beside the road slopes under the car: its rise per metre east and north. Off the paving the car
   * feels this hill instead of the road's. Null where nobody has said, and then the road's hill carries on.
   */
  field: Field | null = null;

  constructor(
    readonly track: Track,
    start: CarState,
    private readonly grip: number,
    private readonly dt: number,
    private readonly machine: Machine = USUAL,
  ) {
    this.c = packState(start, new Float64Array(STRIDE));
    this.chi = locate(track, this.c);
    this.look();
  }

  move(ask: Ask): void {
    moveOn(this.track, this.c, this.chi, ask.steer, ask.brake, ask.gas, this.grip, this.dt, this.machine, this.field);
    this.chi = locate(this.track, this.c);
    this.steps++;
    this.look();
  }

  /** Has the drive gone well so far, and would it count as saved if it ended here? */
  get saved(): boolean {
    if (this.leftLaneAt !== null || this.spun) return false;
    return this.stopped || this.clearAt < Infinity || isSteady(this.track, this.c, this.chi, this.grip, this.machine);
  }

  private look(): void {
    const { track, c, chi, grip, machine } = this;
    this.over = overTheLine(track, c, chi, machine);
    if (this.leftLaneAt === null && this.over > 0) this.leftLaneAt = this.steps * this.dt;
    if (!this.spun && isSpinning(c)) this.spun = true;
    this.stopped = isAtRest(track, c, grip, machine, this.field && offPaving(track, c, chi, machine) > 0 ? fieldPull(this.field) : undefined);
    if (this.stopped) c[F.u] = c[F.v] = c[F.r] = 0;
    if (this.clearAt === Infinity && isClear(track, c, chi, grip, machine)) this.clearAt = this.steps;
  }
}

/**
 * Let a driver drive from a given moment and record it. Stops when the car stops, when the road runs out,
 * or when time is up.
 */
export function run(road: Road, start: CarState, setup: Setup, hands: Hands, options: RunOptions): Drive {
  const { seconds, every = FRAME_STEPS, afterClear = Infinity, dt = DT } = options;
  const ride = new Ride(trackOf(road), start, setup.grip, dt, machineFor(setup.car, setup.surface));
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

/** One time step, including the hill and whatever is beside the road if the car is in it. */
function moveOn(
  track: Track,
  c: Float64Array,
  chi: number,
  steer: number,
  brake: number,
  gas: number,
  grip: number,
  dt: number,
  machine: Machine = USUAL,
  field: Field | null = null,
): void {
  const i = nearestIndex(track.road, c[F.s]);
  const lane = track.lane[i];
  let pullX = track.hilly ? track.pullX[i] : 0;
  let pullY = track.hilly ? track.pullY[i] : 0;
  if (Math.abs(c[F.n]) < lane / 2 - machine.width / 2) {
    advance(c, steer, brake, gas, grip, dt, 0, 0, machine, pullX, pullY);
    return;
  }
  const [front, rear] = depths(track, c, chi, machine, i);
  // As the wheels go into the field, its slope takes over from the road's.
  const off = Math.max(front, rear);
  if (field && off > 0) {
    const pull = fieldPull(field);
    pullX += (pull * field.x * slopeOver(field) - pullX) * off;
    pullY += (pull * field.y * slopeOver(field) - pullY) * off;
  }
  advance(c, steer, brake, gas, grip, dt, front, rear, machine, pullX, pullY);
}

/** Rise per metre east and north of the ground under the car. */
export interface Field {
  x: number;
  y: number;
}

/** How hard a slope pulls downhill, m/s², along the ground: less than G even on a cliff. Never below zero. */
const fieldPull = ({ x, y }: Field): number => {
  const rise = Math.hypot(x, y);
  return (G * rise) / Math.sqrt(1 + rise * rise);
};
/** Turns a rise into a downhill direction: minus the rise over its size. */
const slopeOver = ({ x, y }: Field): number => -1 / Math.max(1e-9, Math.hypot(x, y));

/** How deep the front and rear axles sit in whatever is beside the road, 0 to 1. */
function depths(track: Track, c: Float64Array, chi: number, machine: Machine, i = nearestIndex(track.road, c[F.s])): [number, number] {
  const lane = track.lane[i];
  const sin = Math.sin(chi), front = c[F.n] + machine.toFront * sin, rear = c[F.n] - machine.toRear * sin;
  // On the other lane's side the paving goes on, as far as it's drawn.
  const { across } = track.road, paved = (n: number) => (across && n * across.side > 0 ? across.reach[i] : undefined);
  return [vergeDepth(front, lane, machine, paved(front)), vergeDepth(rear, lane, machine, paved(rear))];
}

/** How far into the field the car is, 0 on the paving to 1 with an axle all the way in. */
const offPaving = (track: Track, c: Float64Array, chi: number, machine: Machine): number => Math.max(...depths(track, c, chi, machine));

export function overTheLine(track: Track, c: Float64Array, chi: number, machine: Machine = USUAL): number {
  const i = nearestIndex(track.road, c[F.s]);
  return overLine(c[F.n], chi, track.road.kappa[i], track.lane[i], machine);
}

/** True once the car has come to rest and would stay there. */
export const isAtRest = (track: Track, c: Float64Array, grip: number, machine: Machine, pull?: number): boolean =>
  pull !== undefined ? isStanding(c, grip, pull, machine) : track.hilly ? isStanding(c, grip, G * gradeAt(track, c[F.s]), machine) : isStopped(c);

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
