/** The car on the road, live: somebody else at the wheel until the first touch, then you, with a little help to stay in the lane. */
import {
  CAR, carefulDriver, DT, driveWith, F, G, holdSpeed, laneAt, machineFor, ordinaryDriver, overLine, sensibleDriver, startState, STRIDE, takeWheel,
  type Ask, type CarState, type Drive, type Hands,
} from '../../core/sim';
import type { Pull } from './control';
import type { Course } from './course';
import { calmFor, crawlAt, rateAt } from './pace';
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
  /** Give the wheel to the person. */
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
/** With the brake let go, the car rolls on at no less than this share of the sign's speed, so nobody has to crawl. */
const CREEP = 0.8;
/** How much of the help is left while someone steers as hard as they can. */
const HELP = 0.25;
/** A little gas under the brake that cancels the drag of the engine, whose tug takes a lot of the grip there is on ice. */
const NEUTRAL = 0.02;
/** Near the edge they're steering toward, this much of what they ask for is held back. Pulling past the ring still goes through. */
const GUARD = 1;
/** How far ahead the help looks for that edge, in seconds. */
const SOON = 0.95;
/** Seconds after the sign before time may run faster. */
const SEEN = 0.8;
/** Time runs at most this much faster while someone is slowing down, while they do and are already slow enough, and while they're being shown how. */
const BRAKING = 2.2, ON_PACE = 5, LESSON = 7;
/** Where a bend asks for this share of the grip something is happening, so time goes back to normal. */
const BUSY = [0.3, 0.6] as const, NEARLY_OFF = [0.8, 1] as const;
/** Seconds for which turning the wheel still explains leaving the road. */
const RECENT = 2;
/**
 * A key is on or off, and nobody should have to tap it. So holding it presses like a foot does: from `first` of the grip to
 * all of it in `builds` seconds, and no harder than it takes to be where the sign wants them `ahead` seconds from now. Once
 * they're as slow as they need to be it holds them there, and after `long` seconds more it's a foot that wants to stop.
 * Those are seconds on the clock of whoever is pressing, however fast time runs in here.
 */
const FOOT = { first: 0.22, builds: 1.5, ahead: 2.2, catches: 1.1, long: 4 } as const;
/** Steep enough to blame, as rise per metre. */
const UPHILL = 0.02;
/** Metres after the curve that still belong to it. */
const PAST = 12;
/** Seconds before the curve where skipping ends. */
const RUN_UP = 1.4;

/** How far `x` is from `low` to `high`, 0 to 1. */
const between = (low: number, high: number, x: number) => Math.max(0, Math.min(1, (x - low) / (high - low)));

/** `show` plays the drive the sign asks for. Otherwise whoever is at the wheel hasn't seen the sign. */
export function startRide(course: Course, show: boolean): Ride {
  const { road, setup, slow, from, most: allowed } = course, { curve } = road;
  const player = takeWheel(road, startState(road, setup, from), setup);
  const machine = machineFor(setup.car, setup.surface);
  const { state: car } = player, shown: CarState = { ...car };
  const c = new Float64Array(STRIDE);
  const ask: Ask = { steer: 0, brake: 0, gas: 0 }, help: Ask = { steer: 0, brake: 0, gas: 0 };
  /** Up to here time is left alone: the sign is what this is about, so nobody should fly past it. */
  const seen = (slow.start ?? from) + SEEN * setup.speed, calm = calmFor((curve.start - seen) / setup.speed);
  const slowest = Math.min(slow.speed, setup.speed, (slow.kind === 'slow' && slow.bend?.speed) || Infinity);
  const floor = CREEP * slowest, holds = 0.8 * setup.grip * G * curve.radius;

  let auto: Hands | null = (show ? sensibleDriver(setup, slow) : ordinaryDriver)(road, setup.speed, setup.car);
  const helper = carefulDriver(setup.grip)(road, setup.speed, setup.car);
  let outcome: Outcome = 'driving', entry: number | null = null, steeredOff = false, clearUntil = Infinity;
  /** When a corner of the car last went over the edge of the lane, while it's out. */
  let outAt: number | null = null;
  let time = 0, owed = 0, rate = 1, steady = 0, checked = 0;
  /** When they last really turned the wheel. */
  let steered = -Infinity;
  /** When the brake was last on. */
  let braked = -Infinity;
  /** The speed the car keeps with no pedal pressed. */
  let keep = setup.speed, pressed = false;
  /** Seconds the brake has been held, and how many of those they've been slow enough, on their own clock. */
  let holding = 0, settled = 0;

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

  /** How far down the pedal goes while the brake is only held. */
  function foot(): number {
    holding += DT;
    const { u } = car, full = (setup.grip * G) / CAR.fullBrake;
    const build = Math.min(1, FOOT.first + (1 - FOOT.first) * (holding / FOOT.builds)) * full;
    const next = allowed(car.s + FOOT.ahead * u);
    // Before the sign nothing is asked of anyone, so it's just a foot on the brake.
    if (slow.kind !== 'slow' || next === Infinity || car.s + FOOT.ahead * u < slow.start) return build;
    // What the pace itself loses on the way there, and what they're too fast by.
    const after = allowed(car.s + FOOT.ahead * u + 1), falls = Math.max(0, (next * next - after * after) / 2);
    // Pressing it is always felt, until they're well below that.
    const wanted = Math.max(u > 0.93 * next && next > slowest + 0.5 ? FOOT.first * setup.grip * G : 0, falls + (u - next) / FOOT.catches);
    settled = u < next - 1 || (u < next + 0.4 && falls < 0.1) ? settled + DT / rate : 0;
    if (settled > FOOT.long) return build;
    return Math.max(0, Math.min(build, (wanted - G * grade()) / CAR.fullBrake));
  }

  /** The person's hands and feet, as steering angle and pedals. */
  function follow(pull: Pull): void {
    // The most the front wheels can turn at this speed and still bite: enough for the curve, plus the few degrees a tyre slips at its best.
    const most = Math.min(0.45, 0.032 + 0.14 * setup.grip + (CAR.wheelbase * setup.grip * G) / Math.max(9, car.u * car.u));
    if (Math.abs(pull.x) > 0.3) steered = time;
    const hard = Math.min(1, Math.abs(pull.x)), past = between(1, 1.15, Math.hypot(pull.x, pull.y));
    // Keys are all or nothing, and nobody should need a light touch to stay in their lane.
    const toward = -Math.sign(pull.x) * (car.n + (car.v + car.u * Math.sin(chi())) * SOON);
    const guard = between(-0.1, 0.6, toward) * (1 - past);
    const mine = -pull.x * most * (1 - GUARD * guard);
    const both = mine + help.steer * (1 - (1 - HELP) * hard * (1 - guard)), limit = Math.max(most, Math.abs(mine));
    ask.steer = Math.max(-limit, Math.min(limit, both));

    const brake = Math.max(0, pull.y - 0.06) / 0.94, gas = Math.max(0, -pull.y - 0.06) / 0.94;
    // In a bend the tyres are busy, and braking lifts weight off the rear ones. So inside the ring the pedal only asks for
    // what a careful foot would.
    const busy = Math.min(1, 1.1 * turning(0.6)), spare = Math.max(0.1, Math.sqrt(1 - busy * busy) * (1 - 0.8 * Math.min(1, busy / 0.5)));
    const left = past + (1 - past) * spare;
    ask.brake = Math.min(1, (brake * left * setup.grip * G) / CAR.fullBrake + Math.max(0, brake - 1) * 2);
    if (pull.held && brake > 0) ask.brake = Math.min(ask.brake, foot());
    else holding = settled = 0;
    const now = brake > 0 || gas > 0;
    if (pressed && !now) keep = Math.max(floor, car.u);
    pressed = now;
    if (gas > 0) ask.gas = Math.min(1, (gas * setup.grip * G * CAR.mass) / CAR.driveForce);
    else if (brake > 0) ask.gas = car.u > 1 ? NEUTRAL : 0;
    else {
      const slope = grade(), hold = holdSpeed(keep, car.u, slope, machine);
      ask.gas = Math.min(hold.gas, holdSpeed(car.u, car.u, slope, machine).gas + 0.5 * setup.grip);
      ask.brake = hold.brake;
    }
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
      steeredOff = time - steered < RECENT && (calmly || (inTime && turning(0.5) < BUSY[1]));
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

  function wanted(pull: Pull): number {
    if (outcome !== 'driving' || car.s > curve.start || car.s < seen) return 1;
    if ((!auto && Math.abs(pull.x) > 0.2) || Math.abs(car.v) > 0.06 * car.u) return 1;
    const left = (curve.start - car.s) / Math.max(1, car.u), braking = car.brake > 0.01;
    // Slow enough for everything up to the curve, so all that's left is getting there.
    const crawls = !auto && !pressed && car.u < 0.7 * setup.speed && car.u < allowed(curve.start) + 1.5 && car.u < allowed(car.s + 4 * car.u) + 0.5;
    const most = crawls ? crawlAt(left, car.u) : rateAt(left, calm, car.u);
    const free = Math.min(most, show && auto ? LESSON : settled > FOOT.long ? 1 : pressed && pull.held && car.u < allowed(car.s) + 0.5 ? ON_PACE : braking && !crawls ? BRAKING : Infinity);
    // With nobody at the wheel a bend is only news when the car can hardly hold it.
    const [some, lots] = auto || crawls ? NEARLY_OFF : BUSY;
    return 1 + (free - 1) * (1 - between(some, lots, turning(auto ? 0.5 : 1.5)));
  }

  function tick(pull: Pull): void {
    pack();
    const turn = chi();
    if (auto) auto(c, turn, time, DT, ask);
    // The help keeps up with the road all the time, so it has nothing to catch up on.
    helper(c, turn, time, DT, help);
    if (!auto) follow(pull);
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
    take() {
      if (outcome !== 'driving') return;
      keep = car.u;
      auto = null;
    },
    move(pull, seconds, freeze = 1) {
      const next = wanted(pull);
      rate += (next - rate) * (1 - Math.exp(-seconds * (next < rate ? 6 : 2.5)));
      owed += seconds * rate * freeze;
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
      rate = 1;
      present();
    },
    // Where it went wrong is the time it didn't come back from.
    record: () => ({ ...player.record(), ...(outAt === null ? {} : { leftLaneAt: outAt }) }),
  };
}

/** How it goes for somebody who never touches anything, worked out at once. */
export function leftAlone(course: Course): Outcome {
  const ride = startRide(course, false), idle = { x: 0, y: 0 };
  for (let time = 0; time < 120 && ride.outcome === 'driving'; time += 0.1) ride.move(idle, 0.1);
  return ride.outcome;
}
