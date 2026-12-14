/** The car on the road, live: somebody else at the wheel until the first touch, then you, with a little help to stay in the lane. */
import {
  CAR, carefulDriver, DT, driveWith, F, G, holdSpeed, machineFor, ordinaryDriver, overLine, sensibleDriver, startState, STRIDE, takeWheel,
  type Ask, type CarState, type Drive, type Hands,
} from '../../core/sim';
import type { Course } from './course';
import { calmFor, rateAt } from './pace';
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
  /** Give the wheel to the person. */
  take(): void;
  /** Move on by the time since the last picture. `pull` is what the person asks for, see control.ts. */
  move(pull: { x: number; y: number }, seconds: number, freeze?: number): void;
  record(): Drive;
}

/** Seconds in the curve, steady, before it counts as made. */
const STEADY = 0.9;
/** With the brake let go, the car rolls on at no less than this share of the sign's speed, so nobody has to crawl. */
const CREEP = 0.8;
/** How much of the help is left while someone steers as hard as they can. */
const HELP = 0.25;
/** A little gas under the brake that cancels the drag of the engine, whose tug takes a lot of the grip there is on ice. */
const NEUTRAL = 0.02;
/** Near the edge they're steering toward, this much of what they ask for is held back. Pulling past the ring still goes through. */
const GUARD = 0.85;
/** How far ahead the help looks for that edge, in seconds. */
const SOON = 0.7;
/** Seconds after the sign before time may run faster. */
const SEEN = 0.8;
/** Time runs at most this much faster while someone is slowing down. */
const BRAKING = 2.5;

/** How far `x` is from `low` to `high`, 0 to 1. */
const between = (low: number, high: number, x: number) => Math.max(0, Math.min(1, (x - low) / (high - low)));

/** `show` plays the drive the sign asks for. Otherwise whoever is at the wheel hasn't seen the sign. */
export function startRide(course: Course, show: boolean): Ride {
  const { road, setup, slow, from } = course, { curve, lane } = road;
  const player = takeWheel(road, startState(road, setup, from), setup);
  const machine = machineFor(setup.car, setup.surface);
  const { state: car } = player, shown: CarState = { ...car };
  const c = new Float64Array(STRIDE);
  const ask: Ask = { steer: 0, brake: 0, gas: 0 }, help: Ask = { steer: 0, brake: 0, gas: 0 };
  /** Up to here time is left alone: the sign is what this is about, so nobody should fly past it. */
  const seen = (slow.start ?? from) + SEEN * setup.speed, calm = calmFor((curve.start - seen) / setup.speed);
  const floor = CREEP * Math.min(slow.speed, setup.speed), holds = 0.8 * setup.grip * G * curve.radius;

  let auto: Hands | null = (show ? sensibleDriver(setup, slow) : ordinaryDriver)(road, setup.speed, setup.car);
  const helper = carefulDriver(setup.grip)(road, setup.speed, setup.car);
  let outcome: Outcome = 'driving', entry: number | null = null;
  /** When a corner of the car last went over the edge of the lane, while it's out. */
  let outAt: number | null = null;
  let time = 0, owed = 0, rate = 1, steady = 0, checked = 0;
  /** The speed the car keeps with no pedal pressed. */
  let keep = setup.speed, pressed = false;

  const chi = () => car.psi - pointOn(road, car.s).psi;
  function pack(): void {
    for (const key of ['x', 'y', 'psi', 'u', 'v', 'r', 'steer', 'brake', 'gas', 's', 'n'] as const) c[F[key]] = car[key];
  }

  /** The person's hands and feet, as steering angle and pedals. */
  function follow(pull: { x: number; y: number }): void {
    // The most the front wheels can turn at this speed and still bite: enough for the curve, plus the few degrees a tyre slips at its best.
    const most = Math.min(0.45, 0.032 + 0.14 * setup.grip + (CAR.wheelbase * setup.grip * G) / Math.max(9, car.u * car.u));
    const hard = Math.min(1, Math.abs(pull.x)), past = between(1, 1.15, Math.hypot(pull.x, pull.y));
    // Keys are all or nothing, and nobody should need a light touch to stay in their lane.
    const toward = -Math.sign(pull.x) * (car.n + (car.v + car.u * Math.sin(chi())) * SOON);
    const guard = between(0, 0.8, toward) * (1 - past);
    const mine = -pull.x * most * (1 - GUARD * guard);
    const both = mine + help.steer * (1 - (1 - HELP) * hard * (1 - guard)), limit = Math.max(most, Math.abs(mine));
    ask.steer = Math.max(-limit, Math.min(limit, both));

    const brake = Math.max(0, pull.y - 0.06) / 0.94, gas = Math.max(0, -pull.y - 0.06) / 0.94;
    ask.brake = Math.min(1, (brake * setup.grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
    const now = brake > 0 || gas > 0;
    if (pressed && !now) keep = Math.max(floor, car.u);
    pressed = now;
    if (gas > 0) ask.gas = Math.min(1, (gas * setup.grip * G * CAR.mass) / CAR.driveForce);
    else if (brake > 0) ask.gas = car.u > 1 ? NEUTRAL : 0;
    else ask.gas = Math.min(holdSpeed(keep, car.u, 0, machine).gas, holdSpeed(car.u, car.u, 0, machine).gas + 0.5 * setup.grip);
  }

  /** Can an ordinary person drive it home from here? Then it's made, and they do. */
  function handBack(): boolean {
    for (const ease of [1, 0.85, 0.7]) {
      const speed = Math.max(3, car.u * ease), driver = carefulDriver(setup.grip);
      if (!driveWith(road, car, { ...setup, speed }, driver).saved) continue;
      auto = driver(road, speed, setup.car);
      return true;
    }
    return false;
  }

  function judge(): void {
    const drift = car.u > 2 ? Math.abs(Math.atan2(car.v, car.u)) : 0;
    if (entry === null && car.s >= curve.start) entry = car.u;
    if (overLine(car.n, chi(), road.kappa[Math.min(road.n - 1, Math.round(car.s / road.ds))], lane, machine) > 0) outAt ??= time;
    else outAt = null;
    if (outcome !== 'driving') return;
    // A wheel over the line is forgiven here. Half the car isn't.
    if (Math.abs(car.n) > lane / 2 || drift > 0.6) outcome = 'lost';
    else if (player.over) outcome = car.s > curve.end ? 'made' : 'stopped';
    else {
      const past = car.s > curve.end + 4;
      const held = car.s > curve.start + 10 && Math.abs(car.n) < 0.9 && drift < 0.06 && (past || car.u * car.u < holds);
      steady = held ? steady + DT : 0;
      if (steady < STEADY || time < checked) return;
      checked = time + 0.4;
      if (handBack()) outcome = 'made';
    }
  }

  function wanted(pull: { x: number; y: number }): number {
    if (outcome !== 'driving' || car.s > curve.start || car.s < seen) return 1;
    const hands = auto ? 0 : Math.abs(pull.x), slide = Math.abs(car.v);
    if (hands > 0.2 || slide > 0.5) return 1;
    const most = rateAt((curve.start - car.s) / Math.max(1, car.u), calm, car.u);
    return car.brake > 0.01 ? Math.min(BRAKING, most) : most;
  }

  return {
    state: shown,
    get outcome() {
      return outcome;
    },
    get entry() {
      return entry;
    },
    get over() {
      return player.over;
    },
    take() {
      if (outcome !== 'driving') return;
      keep = car.u;
      auto = null;
    },
    move(pull, seconds, freeze = 1) {
      const next = wanted(pull);
      rate += (next - rate) * (1 - Math.exp(-seconds * (next < rate ? 6 : 1.6)));
      owed += seconds * rate * freeze;
      while (owed >= DT && !player.over) {
        pack();
        const turn = chi();
        if (outcome === 'made' || auto) auto?.(c, turn, time, DT, ask);
        // The help keeps up with the road all the time, so it has nothing to catch up on.
        helper(c, turn, time, DT, help);
        if (!auto) follow(pull);
        player.drive(ask, DT);
        time += DT;
        owed -= DT;
        judge();
      }
      if (player.over) owed = 0;
      Object.assign(shown, car);
      // Pictures don't fall on the simulation's beat. Without this the car would twitch.
      const [ahead, aside] = [Math.cos(car.psi), Math.sin(car.psi)];
      shown.x += (car.u * ahead - car.v * aside) * owed;
      shown.y += (car.u * aside + car.v * ahead) * owed;
      shown.psi += car.r * owed;
      shown.s += car.u * owed;
      shown.t += owed;
    },
    // Where it went wrong is the time it didn't come back from.
    record: () => ({ ...player.record(), ...(outAt === null ? {} : { leftLaneAt: outAt }) }),
  };
}
