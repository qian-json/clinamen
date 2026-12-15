/** The car on the road, live, in real time: driven by the person, or by somebody who shows them how. */
import {
  CAR, carefulDriver, DT, driveWith, F, G, holdSpeed, laneAt, machineFor, overLine, sensibleDriver, startState, STRIDE, takeWheel,
  type Ask, type CarState, type Drive, type Hands,
} from '../../core/sim';
import type { Pull } from './control';
import type { Course } from './course';
import { pointOn } from './path';

/** What became of it: round the curve, stopped, or out of the lane for good. */
export type Outcome = 'driving' | 'made' | 'stopped' | 'lost';

export interface Ride {
  /** The car right now, moved on by the bit of time the simulation still owes. The same object every time. */
  readonly state: CarState;
  readonly outcome: Outcome;
  /** Speed when the curve began, m/s. Null while it's still ahead. */
  readonly entry: number | null;
  /** True once the car stands still or the road has run out. */
  readonly over: boolean;
  /** True when it went off the road only because of how it was steered, at a speed that was fine there. */
  readonly steeredOff: boolean;
  /** True when it stands still without anyone braking, because the tyres can't push it up the hill. */
  readonly stuck: boolean;
  /** False while the car waits at the start for its first touch. */
  readonly started: boolean;
  /** Give the wheel to the person, and start if it hasn't. */
  take(): void;
  /** Once it's made: how far along the road the car still gets by itself, in metres. */
  readonly clearUntil: number;
  /** Run ahead to just before the curve begins, or to the end once it's past that. `seen` gets a few moments on the way. */
  skip(seen: (state: CarState) => void): void;
  /** Move on by the time since the last picture. `pull` is what the person asks for, see control.ts. */
  move(pull: Pull, seconds: number, freeze?: number): void;
  record(): Drive;
}

/** Seconds in the curve, steady, before it counts as made. */
const STEADY = 0.9;
/** A little gas under the brake that cancels the drag of the engine, whose tug takes a lot of the grip there is on ice. */
const NEUTRAL = 0.02;
/** Seconds for which turning the wheel still explains leaving the road. */
const RECENT = 2;
/** Where a bend asks for this share of the grip, turning the wheel was the least of it. */
const BUSY = 0.6;
/** Steep enough to blame, as rise per metre. */
const UPHILL = 0.02;
/** Metres after the curve that still belong to it. */
const PAST = 12;
/** Seconds before the curve where skipping ends. */
const RUN_UP = 1.4;

/** How far `x` is from `low` to `high`, 0 to 1. */
const between = (low: number, high: number, x: number) => Math.max(0, Math.min(1, (x - low) / (high - low)));

/**
 * `watch` plays the drive the sign asks for, until somebody takes over. Otherwise the car waits at the start for the person,
 * and from their first touch it's theirs alone: their wheel, their gas, their brake, and time as it really goes. Gas holds
 * the speed they chose, and no more. Without it the car rolls on and slows by itself, as a real one does.
 */
export function startRide(course: Course, watch: boolean): Ride {
  const { road, setup, slow, from, most: allowed } = course, { curve } = road;
  const player = takeWheel(road, startState(road, { ...setup, speed: course.begins }, from), setup);
  const machine = machineFor(setup.car, setup.surface);
  const { state: car } = player, shown: CarState = { ...car };
  const c = new Float64Array(STRIDE);
  const ask: Ask = { steer: 0, brake: 0, gas: 0 };
  const holds = 0.8 * setup.grip * G * curve.radius;

  let auto: Hands | null = watch ? sensibleDriver(setup, slow)(road, setup.speed, setup.car) : null;
  /** Nothing moves until somebody touches something, or is watching. */
  let started = watch;
  let outcome: Outcome = 'driving', entry: number | null = null, steeredOff = false, clearUntil = Infinity;
  /** When a corner of the car last went over the edge of the lane, while it's out. */
  let outAt: number | null = null;
  let time = 0, owed = 0, steady = 0, checked = 0;
  /** When they last really turned the wheel. */
  let steered = -Infinity;
  /** When the brake was last on. */
  let braked = -Infinity;

  const at = (s: number) => Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)));
  const chi = () => car.psi - pointOn(road, car.s).psi;
  /** Rise per metre of road, over the same 40 m the simulation looks at. */
  const grade = () => Math.max(-0.1, Math.min(0.1, (road.z[at(car.s + 20)] - road.z[at(car.s - 20)]) / 40));
  /** The share of the grip the road needs for turning, from here to where the car is in so many seconds. */
  function turning(seconds: number): number {
    let bend = 0;
    for (let i = at(car.s), end = at(car.s + seconds * car.u); i <= end; i += 2) bend = Math.max(bend, Math.abs(road.kappa[i]));
    return Math.min(1, (car.u * car.u * bend) / (setup.grip * G));
  }
  function pack(): void {
    for (const key of ['x', 'y', 'psi', 'u', 'v', 'r', 'steer', 'brake', 'gas', 's', 'n'] as const) c[F[key]] = car[key];
  }

  /** The person's hands and feet, as steering angle and pedals. Nothing is added and nothing held back. */
  function follow(pull: Pull): void {
    // The most the front wheels can turn at this speed and still bite: enough for the curve, plus the few degrees a tyre slips at its best.
    const most = Math.min(0.45, 0.032 + 0.14 * setup.grip + (CAR.wheelbase * setup.grip * G) / Math.max(9, car.u * car.u));
    if (Math.abs(pull.x) > 0.3) steered = time;
    const past = between(1, 1.15, Math.hypot(pull.x, pull.y));
    ask.steer = -pull.x * most;

    const brake = Math.max(0, pull.y - 0.06) / 0.94, gas = Math.max(0, -pull.y - 0.06) / 0.94;
    // Like ABS: in a bend the tyres are busy, and braking lifts weight off the rear ones, so inside the ring the pedal asks
    // for what the tyres have to spare. Pulling past the ring locks them.
    const busy = Math.min(1, 1.1 * turning(0.6)), spare = Math.max(0.1, Math.sqrt(1 - busy * busy) * (1 - 0.8 * Math.min(1, busy / 0.5)));
    const left = past + (1 - past) * spare;
    ask.brake = Math.min(1, (brake * left * setup.grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
    // Gas takes the car to the speed they chose and keeps it there, uphill too, but never past it.
    ask.gas = gas > 0 ? Math.min(1, gas / 0.9) * holdSpeed(setup.speed, car.u, grade(), machine).gas : brake > 0 && car.u > 1 ? NEUTRAL : 0;
  }

  /** Can an ordinary person drive it home from here? Then it's made, and they do. */
  function handBack(): boolean {
    for (const ease of [1, 0.85, 0.7]) {
      const speed = Math.max(3, car.u * ease), driver = carefulDriver(setup.grip);
      const home = driveWith(road, car, { ...setup, speed }, driver, 12), off = home.leftLaneAt;
      // What the road does after this curve is another curve's story, as long as we stop before it.
      const until = off === null ? Infinity : home.data[Math.floor(off / home.dt) * STRIDE + F.s];
      if (until < curve.end + PAST) continue;
      clearUntil = until - PAST / 2;
      // It's round, so it's over, and the car drives itself out of the picture.
      auto = driver(road, speed, setup.car);
      return true;
    }
    return false;
  }

  function judge(): void {
    const lane = laneAt(road, car.s);
    const drift = car.u > 2 ? Math.abs(Math.atan2(car.v, car.u)) : 0;
    if (entry === null && car.s >= curve.start) entry = car.u;
    if (overLine(car.n, chi(), road.kappa[Math.min(road.n - 1, Math.round(car.s / road.ds))], lane, machine) > 0) outAt ??= time;
    else outAt = null;
    if (outcome !== 'driving') return;
    // A wheel over the line is forgiven here. Half the car isn't.
    if (Math.abs(car.n) > lane / 2 || drift > 0.6) {
      outcome = 'lost';
      const inTime = slow.kind !== 'slow' || car.s < slow.tooLate, calmly = slow.kind !== 'unsure' && car.u < 1.1 * allowed(car.s) + 0.5;
      // At a speed that was fine there it was the steering, even when that was never turning the wheel at all.
      steeredOff = calmly || (time - steered < RECENT && inTime && turning(0.5) < BUSY);
    } else if (player.over) outcome = car.s > curve.end ? 'made' : 'stopped';
    else {
      const past = car.s > curve.end + 4;
      const held = car.s > curve.start + 10 && Math.abs(car.n) < (car.u < 5 ? 1.5 : 0.9) && drift < 0.06 && (past || car.u * car.u < holds);
      steady = held ? steady + DT : 0;
      if (steady < STEADY || time < checked) return;
      checked = time + 0.4;
      if (handBack()) outcome = 'made';
    }
  }

  function tick(pull: Pull): void {
    pack();
    const turn = chi();
    if (auto) auto(c, turn, time, DT, ask);
    else follow(pull);
    player.drive(ask, DT);
    time += DT;
    if (ask.brake > 0.01) braked = time;
    judge();
  }

  /** The car as it looks right now. Pictures don't fall on the simulation's beat, and without this the car would twitch. */
  function present(): void {
    Object.assign(shown, car);
    const [ahead, aside] = [Math.cos(car.psi), Math.sin(car.psi)];
    shown.x += (car.u * ahead - car.v * aside) * owed;
    shown.y += (car.u * aside + car.v * ahead) * owed;
    shown.psi += car.r * owed;
    shown.s += car.u * owed;
    shown.t += owed;
  }

  return {
    state: shown,
    get outcome() {
      return outcome;
    },
    get entry() {
      return entry;
    },
    get clearUntil() {
      return clearUntil;
    },
    get stuck() {
      return player.over && grade() > UPHILL && time - braked > 0.5;
    },
    get steeredOff() {
      return steeredOff;
    },
    get over() {
      return player.over;
    },
    get started() {
      return started;
    },
    take() {
      started = true;
      if (outcome === 'driving') auto = null;
    },
    move(pull, seconds, freeze = 1) {
      if (!started) return present();
      owed += seconds * freeze;
      while (owed >= DT && !player.over) {
        tick(pull);
        owed -= DT;
      }
      if (player.over) owed = 0;
      present();
    },
    skip(passing) {
      const short = () => car.s < curve.start - RUN_UP * car.u, ahead = short(), idle = { x: 0, y: 0 };
      for (let i = 0; i < 30_000 && outcome === 'driving' && !player.over && (short() || !ahead); i++) {
        tick(idle);
        if (i % 4 === 0) passing(car);
      }
      owed = 0;
      present();
    },
    // Where it went wrong is the time it didn't come back from.
    record: () => ({ ...player.record(), ...(outAt === null ? {} : { leftLaneAt: outAt }) }),
  };
}

/** How it goes for somebody who holds the gas and doesn't see the sign, worked out at once. */
export function leftAlone(course: Course): Outcome {
  const ride = startRide(course, false), gas = { x: 0, y: -0.95 };
  ride.take();
  for (let time = 0; time < 120 && ride.outcome === 'driving'; time += 0.1) ride.move(gas, 0.1);
  return ride.outcome;
}
