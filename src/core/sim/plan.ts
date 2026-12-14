import { advance, CAR, DT, engineForce, FRONT_SLIP, peakSlip, REAR_SLIP } from './car';
import { cruiseGas, isAtRest, overTheLine, run, type Ask, type Hands } from './drive';
import { machineFor, USUAL, type Machine } from './machine';
import type { Random } from './random';
import { isClear, isSpinning, isSteady, locate, laneAt, nearestIndex, slowingRoom, trackOf, usePace, type Track } from './track';
import { STRIDE, type CarState, type Drive, type Plan, type Road, type Setup, type Stretch } from './types';
import { G } from './units';

/**
 * A plan is a short list of numbers that a driver with perfect reflexes turns into steering and pedals,
 * 25 times a second. That driver knows the grip and never asks a tyre to go past its best, so a few
 * numbers describe very good drives where raw wheel angles would mostly describe crashes. There are two
 * kinds.
 *
 * A LINE plan says where to be. Good for finding a decent idea fast:
 *   [0..4]  metres off the lane centre at five points spread along the stretch ahead
 *   [5..9]  how hard to brake at those points, as a share of the grip (0 or less holds speed)
 *   [10]    the least share of grip that turning may use even while braking hard
 *   [11]    how urgently to follow the line, seconds
 *   [12]    how early to swing the body toward the bend, seconds
 *   [13]    how much gas to hold while braking, see `steadyGas`
 *
 * A FREE plan says what to do with the tyres, moment by moment, with no line in mind. It can do anything
 * a line plan can and more, but it's harder to find from scratch:
 *   [0..13]   how hard the front tyres push sideways, as a share of their best slip
 *   [14..27]  how much of the grip goes to braking
 *   [28]      how much gas to hold while braking
 */
const POINTS = 5;
const MOMENTS = 14;
export const LINE_SIZE = 2 * POINTS + 4;
export const FREE_SIZE = 2 * MOMENTS + 1;

/** The driver checks the road and adjusts this often, seconds. */
const REACT = 0.04;

/** Metres and seconds of downhill braking a plan will still cover. */
const LONGEST_STOP = 1000;
const SLOWEST_STOP = 90;

/** From here to the end of the curve, or to where hard braking would have stopped the car. */
export function stretchFrom(track: Track, c: Float64Array, grip: number, machine: Machine, firmest: number = machine.abs): Stretch {
  const speed2 = c[3] * c[3] + c[4] * c[4];
  const full = firmest * grip * G;
  // Going downhill it takes longer, and on ice it may take the rest of the road.
  const stopping = track.hilly ? slowingRoom(track, c[9], speed2, 0, 0.87 * full, LONGEST_STOP) : speed2 / (2 * 0.87 * firmest * grip * G);
  const toClear = track.clearAt - c[9];
  const length = Math.max(12, toClear > 0 ? Math.min(stopping, toClear) : stopping);
  const seconds = Math.max(1, track.hilly ? Math.min(SLOWEST_STOP, (2 * 0.87 * stopping) / Math.max(1, Math.sqrt(speed2))) : Math.sqrt(speed2) / full);
  return { from: c[9], length, seconds, n: c[10], firmest };
}

/** Slip that gives a share of the sideways grip on the near side of the peak, in units of tyreCurve. */
function slipFor(share: number): number {
  const f = share < 0 ? -share : share;
  const f2 = f * f;
  const f4 = f2 * f2;
  const y = f * (0.667 + 0.21 * f2 + 0.855 * f4 * f4);
  return share < 0 ? -y : y;
}

const PEAK = Math.sqrt(3);

const limit = (value: number, most: number): number => (value > most ? most : value < -most ? -most : value);

const pedalFor = (share: number, grip: number): number =>
  share > 0 ? Math.max(0, ((share * grip - CAR.rolling) * G) / CAR.fullBrake) : 0;

/**
 * A little gas held while braking, so the engine doesn't drag on the front wheels. `share` is how much of
 * that drag to cancel: 0 is foot off, 1 is all of it, like shifting to neutral. On ice it matters a lot:
 * with the foot off, engine braking alone can use up most of the front grip and leave too little to steer.
 */
const steadyGas = (share: number, u: number): number =>
  (limit(share > 0 ? share : 0, 1.5) * CAR.coast) / (engineForce(u) / CAR.mass + CAR.coast);

/** Where to start looking for that share. With plenty of grip, some drag on the front wheels helps. */
const usualGas = (grip: number): number => Math.min(1, 0.15 / grip);

/** Steering angle that gives the front tyres a chosen slip, whatever the car is doing. */
function steerFor(c: Float64Array, u: number, slip: number, machine: Machine): number {
  const travel = (c[4] + machine.toFront * c[5]) / u;
  return travel - (travel * travel * travel) / 3 + slip;
}

function followLine(
  p: Float64Array,
  stretch: Stretch,
  track: Track,
  c: Float64Array,
  chi: number,
  grip: number,
  machine: Machine,
  pace: Float64Array,
  ask: Ask,
): void {
  const { road } = track;
  const u = c[3] > 1 ? c[3] : 1;
  const speed2 = u * u;
  const s = c[9];
  const budget = grip * G;

  // Read the line and the braking at this point of the stretch.
  const x = s > stretch.from ? ((s - stretch.from) / stretch.length) * POINTS : 0;
  const k = x < POINTS ? Math.floor(x) : POINTS - 1;
  const f = x < POINTS ? x - k : 1;
  const lineA = k === 0 ? stretch.n : p[k - 1];
  const lineB = p[k];
  const line = lineA + (lineB - lineA) * f * f * (3 - 2 * f);
  const slope = ((lineB - lineA) * 6 * f * (1 - f) * POINTS) / stretch.length;
  const brakeA = p[POINTS + (k > 0 ? k - 1 : 0)];
  let brake = brakeA + (p[POINTS + k] - brakeA) * f;
  // Once the car is slow enough for the rest of the road there's no need to stop.
  if (brake > 0 && speed2 < 0.7 * pace[nearestIndex(road, s)]) brake = 0;

  // Sideways push needed: follow the bend just ahead, and close in on the line.
  const urgency = p[11] > 0.25 ? p[11] : 0.25;
  const ahead = nearestIndex(road, s + 0.15 * u);
  const drift = chi + c[4] / u;
  const push =
    road.kappa[ahead] * speed2 + (line - c[10]) / (urgency * urgency) + (2 * u * (slope - drift)) / urgency;
  const firm = limit(brake, stretch.firmest);
  const least = limit(p[10], 1);
  const spare = Math.sqrt(1 - firm * firm);
  const share = limit(push / budget, least > spare ? least : spare);
  const left = machine.abs * Math.sqrt(1 - share * share);
  const slow = firm > left ? left : firm;

  // The rear tyres only push once the body points into the bend, and on ice that swing takes most of a
  // second. So aim the body for the bend that's coming, and steer against it if it swings too far.
  const early = p[12] > 0 ? p[12] : 0;
  const later = nearestIndex(road, s + (0.15 + early) * u);
  const soon = limit((push + (road.kappa[later] - road.kappa[ahead]) * speed2) / budget, 1);
  const lean = machine.toRear * road.kappa[later] - (slipFor(soon) * peakSlip(grip, machine) * REAR_SLIP) / PEAK;
  const swing = (share * budget) / u - 2 * (lean - c[4] / u) - c[5];
  const front = limit(share / Math.sqrt(1 - slow * slow) + (10 * swing) / budget, 1);

  ask.steer = steerFor(c, u, (slipFor(front) * peakSlip(grip, machine) * FRONT_SLIP) / PEAK, machine);
  ask.brake = pedalFor(slow, grip);
  ask.gas = brake <= 0 ? cruiseGas(u, machine) : steadyGas(p[13], u);
}

function followFree(p: Float64Array, stretch: Stretch, c: Float64Array, grip: number, machine: Machine, time: number, ask: Ask): void {
  const x = (time / stretch.seconds) * (MOMENTS - 1);
  const k = x < MOMENTS - 1 ? Math.floor(x) : MOMENTS - 2;
  const f = x < MOMENTS - 1 ? x - k : 1;
  const push = limit(p[k] + (p[k + 1] - p[k]) * f, 1);
  const slow = limit(p[MOMENTS + k] + (p[MOMENTS + k + 1] - p[MOMENTS + k]) * f, stretch.firmest);
  ask.steer = steerFor(c, c[3] > 1 ? c[3] : 1, push * peakSlip(grip, machine) * FRONT_SLIP, machine);
  ask.brake = pedalFor(slow, grip);
  ask.gas = steadyGas(p[2 * MOMENTS], c[3]);
}

/** What to do when a plan has run out and the car still isn't slow enough: stay central and slow down. */
const WIND_DOWN = Float64Array.of(0, 0, 0, 0, 0, 0.9, 0.9, 0.9, 0.9, 0.9, 1, 0.8, 0.3, 1);

const isOver = (kind: Plan['kind'], stretch: Stretch, c: Float64Array, time: number): boolean =>
  kind === 'line' ? c[9] > stretch.from + stretch.length : time > stretch.seconds;

/** Turn whichever kind of plan this is into steering and pedals. */
function follow(
  kind: Plan['kind'],
  numbers: Float64Array,
  stretch: Stretch,
  track: Track,
  c: Float64Array,
  chi: number,
  grip: number,
  machine: Machine,
  pace: Float64Array,
  time: number,
  ask: Ask,
): void {
  if (isOver(kind, stretch, c, time)) followLine(WIND_DOWN, stretch, track, c, chi, grip, machine, pace, ask);
  else if (kind === 'line') followLine(numbers, stretch, track, c, chi, grip, machine, pace, ask);
  else followFree(numbers, stretch, c, grip, machine, time, ask);
}

/** Slow enough for the rest of the road and not sliding: from here on it's an ordinary drive. */
const isSettled = (track: Track, c: Float64Array, chi: number, grip: number, machine: Machine, pace: Float64Array): boolean =>
  c[3] * c[3] < 0.6 * pace[nearestIndex(track.road, c[9])] && isSteady(track, c, chi, grip, machine);

/** Ease back to the middle of the lane once the hard part is over. */
const CALM = Float64Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0.7, 0.2, 1);

const isTurn = (time: number, dt: number): boolean => Math.round(time / dt) % Math.round(REACT / dt) === 0;

/**
 * Hands that follow a plan, for recording it with `run`. Once the car is safely slow they stop early and
 * just drive, unless `stubborn` is set: then they see the plan through first, however silly it is.
 */
export function planHands(track: Track, plan: Plan, grip: number, machine: Machine = USUAL, stubborn = false): Hands {
  const pace = usePace(track, grip);
  let calm: Stretch | null = null;
  return (c, chi, time, dt, ask) => {
    if (!isTurn(time, dt)) return;
    if (Math.abs(c[10]) > laneAt(track.road, c[9]) / 2) {
      // Out of the lane, the plan is over. Anyone would be on the brakes.
      ask.gas = 0;
      ask.brake = 0.5;
      return;
    }
    const busy = stubborn && !isOver(plan.kind, plan.stretch, c, time);
    if (!calm && !busy && (isSettled(track, c, chi, grip, machine, pace) || isClear(track, c, chi, grip, machine))) {
      calm = { from: c[9], length: Math.max(20, 3 * c[3]) * POINTS, seconds: 1, n: c[10], firmest: 0.7 };
    }
    if (calm) {
      followLine(CALM, calm, track, c, chi, grip, machine, pace, ask);
      if (c[3] * c[3] > 0.7 * pace[nearestIndex(track.road, c[9])]) {
        ask.gas = steadyGas(1, c[3]);
        ask.brake = pedalFor(0.7, grip);
      }
    } else {
      follow(plan.kind, plan.numbers, plan.stretch, track, c, chi, grip, machine, pace, time, ask);
    }
  };
}

/** Drive a plan and record it, rolling on for a few seconds once it's through the curve. */
export function replayPlan(road: Road, start: CarState, setup: Setup, plan: Plan): Drive {
  const seconds = longest(plan.stretch);
  const machine = machineFor(setup.car, setup.surface);
  return run(road, start, setup, planHands(trackOf(road), plan, setup.grip, machine), { seconds, afterClear: 3 });
}

/**
 * One sensible idea, written into `p`: brake first, then turn, somewhere between staying central and using
 * the whole lane. `inside` is 1 when the curve bends left and -1 when it bends right.
 */
export function dreamUp(p: Float64Array, inside: number, grip: number, random: Random): void {
  const turnIn = random.next();
  const firm = 0.65 + 0.45 * random.next();
  const wide = (0.3 - 1.1 * random.next()) * inside;
  const tight = (1.3 * random.next() - 0.4) * inside;
  for (let j = 0; j < POINTS; j++) {
    const x = (j + 1) / POINTS;
    p[j] = x < turnIn ? wide : tight * (1 - 0.8 * Math.abs(x - 0.5 - turnIn / 2));
    p[POINTS + j] = x < turnIn + 0.2 ? firm : random.next();
  }
  p[10] = random.next();
  p[11] = 0.35 + 0.5 * random.next();
  p[12] = random.next();
  p[13] = usualGas(grip);
}

/** Write down what a drive does with its tyres, as a free plan to improve on. */
export function freePlanFrom(hands: Hands, seconds: number, grip: number, machine: Machine): { hands: Hands; numbers: Float64Array } {
  const numbers = new Float64Array(FREE_SIZE);
  numbers[2 * MOMENTS] = usualGas(grip);
  let next = 0;
  const watched: Hands = (c, chi, time, dt, ask) => {
    hands(c, chi, time, dt, ask);
    while (next < MOMENTS && time >= (next / (MOMENTS - 1)) * seconds) {
      const travel = (c[4] + machine.toFront * c[5]) / Math.max(c[3], 1);
      numbers[next] = limit((ask.steer - travel) / (peakSlip(grip, machine) * FRONT_SLIP), 1.2);
      numbers[MOMENTS + next] = limit(((ask.brake * CAR.fullBrake) / G + CAR.rolling) / grip, 1);
      next++;
    }
  };
  return { hands: watched, numbers };
}

const car = new Float64Array(STRIDE);
const wish: Ask = { steer: 0, brake: 0, gas: 0 };

/** A plan that gets this far over the line, metres, has left the lane for good. */
const GIVE_UP = 1.2;

/** Longest drive worth waiting for, seconds. Braking gently from high speed on ice takes over a minute. */
const longest = (stretch: Stretch): number => Math.max(60, 10 + 1.5 * stretch.seconds);

/**
 * Drive a plan without recording it and say how well it went. Below zero means the body stayed inside the
 * line with that many metres to spare. Above zero, smaller is closer to working. `coarse` takes double
 * time steps, which is twice as fast and good enough for comparing plans.
 */
export function tryPlan(
  track: Track,
  start: Float64Array,
  startChi: number,
  kind: Plan['kind'],
  numbers: Float64Array,
  stretch: Stretch,
  grip: number,
  machine: Machine,
  coarse: boolean,
): number {
  const { hilly, pullX, pullY, road } = track;
  const dt = coarse ? 2 * DT : DT;
  const react = Math.round(REACT / dt);
  const maxSteps = longest(stretch) / dt;
  const pace = usePace(track, grip);
  const speed = Math.max(start[3], 1);
  car.set(start);
  let chi = startChi;
  let worst = -Infinity;
  for (let k = 0; k < maxSteps; k++) {
    const turn = k % react === 0;
    // The quick version only looks at the lane when the driver does, every 0.04 s.
    if (turn || !coarse) {
      const over = overTheLine(track, car, chi, machine);
      if (over > worst) worst = over;
      if (over > GIVE_UP || isSpinning(car)) {
        const left = Math.max(0, 1 - (car[9] - stretch.from) / stretch.length);
        return GIVE_UP + 0.5 * left + (0.5 * Math.max(0, car[3])) / speed;
      }
    }
    if (turn) {
      if (isAtRest(track, car, grip, machine) || isSettled(track, car, chi, grip, machine, pace) || isClear(track, car, chi, grip, machine)) return worst;
      follow(kind, numbers, stretch, track, car, chi, grip, machine, pace, k * dt, wish);
    }
    const i = hilly ? nearestIndex(road, car[9]) : 0;
    advance(car, wish.steer, wish.brake, wish.gas, grip, dt, 0, 0, machine, hilly ? pullX[i] : 0, hilly ? pullY[i] : 0);
    chi = locate(track, car);
  }
  return Math.max(worst, 0.01);
}
