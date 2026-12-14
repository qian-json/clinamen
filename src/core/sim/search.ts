import { hopelessFrame } from './bound';
import { packState } from './car';
import { driveSeconds, run, stateAt } from './drive';
import { improve } from './improve';
import { machineFor, type Machine } from './machine';
import { dreamUp, freePlanFrom, FREE_SIZE, LINE_SIZE, planHands, replayPlan, stretchFrom, tryPlan } from './plan';
import { Random } from './random';
import { locate, trackOf, type Track } from './track';
import { F, STRIDE, type CarState, type Chance, type Drive, type KnownWay, type LastChance, type Plan, type Road, type Setup, type Stretch } from './types';

/** How hard to look: number of drives to try at each stage before giving up on a moment. */
export interface Budget {
  /** Varied first ideas. */
  ideas: number;
  /** Tries spent improving the best ideas as line plans. */
  line: number;
  /** Tries spent improving the best one as a free plan. */
  free: number;
  /** For a whole drive: how many extra ways out to find before the last chance, for `futures` to show. */
  extraWays?: number;
}

export const FULL: Budget = { ideas: 64, line: 350, free: 500, extraWays: 5 };
/** For narrowing down, where a miss gets a second look later. */
export const QUICK: Budget = { ideas: 32, line: 120, free: 0 };
/** For following a slider: about half the work or less, and usually within 0.1 s of the full answer. */
export const ROUGH: Budget = { ideas: 24, line: 80, free: 200 };
/** For checking the claims, when time doesn't matter. */
export const DEEP: Budget = { ideas: 400, line: 4000, free: 8000, extraWays: 5 };

export interface Search {
  /** The best plan, and the recorded drive when it stays in the lane. */
  plan: Plan;
  way: Drive | null;
  /** Below zero: the plan works. Above zero: how badly the best one missed. */
  cost: number;
  tried: number;
}

/**
 * Look for a plan that keeps the whole car in its lane from this moment on.
 * Stops at the first one that works. "Works" is only ever said about a full recorded drive that stayed in
 * the lane from start to finish, never about the quick version used for comparing plans.
 */
export function searchFrom(
  track: Track,
  state: CarState,
  setup: Setup,
  budget: Budget,
  hint?: Plan,
  firmest?: number,
): Search {
  const { grip } = setup;
  const machine = machineFor(setup.car, setup.surface);
  const start = packState(state, new Float64Array(STRIDE));
  const chi = locate(track, start);
  const stretch = stretchFrom(track, start, grip, machine, firmest);
  const random = new Random(1);
  const found: Search = {
    plan: { kind: 'line', numbers: new Float64Array(LINE_SIZE), stretch },
    way: null,
    cost: Infinity,
    tried: 0,
  };

  const judge = (kind: Plan['kind'], numbers: Float64Array): number => {
    found.tried++;
    let cost = tryPlan(track, start, chi, kind, numbers, stretch, grip, machine, true);
    if (cost <= 0.02) cost = tryPlan(track, start, chi, kind, numbers, stretch, grip, machine, false);
    let way: Drive | null = null;
    if (cost <= 0) {
      way = replayPlan(track.road, state, setup, { kind, numbers, stretch });
      if (!way.saved) {
        way = null;
        cost = 0.01;
      }
    }
    if (cost < found.cost) {
      found.cost = cost;
      found.way = way;
      found.plan = { kind, numbers: numbers.slice(), stretch };
    }
    return cost;
  };
  const line = (x: Float64Array): number => judge('line', x);
  const free = (x: Float64Array): number => judge('free', x);

  // A plan that worked a moment ago will often work now.
  if (hint && judge(hint.kind, hint.numbers) <= 0) return found;

  // 1. Varied first ideas.
  const idea = new Float64Array(LINE_SIZE);
  const bestIdea = new Float64Array(LINE_SIZE);
  let bestCost = Infinity;
  for (let i = 0; i < budget.ideas; i++) {
    dreamUp(idea, track.road.curve.left ? 1 : -1, grip, random);
    const cost = line(idea);
    if (cost <= 0) return found;
    if (cost < bestCost) {
      bestCost = cost;
      bestIdea.set(idea);
    }
  }

  // 2. Improve the best idea.
  improve(line, bestIdea, LINE_SPREAD, budget.line, random);
  if (found.way) return found;

  // 3. Let go of the line and improve what the tyres do, moment by moment.
  if (budget.free > 0) {
    const guess = found.plan.kind === 'free' ? found.plan.numbers : asFree(track, state, found.plan, setup, machine, stretch);
    improve(free, guess, FREE_SPREAD, budget.free, random);
  }
  return found;
}

const LINE_SPREAD = Float64Array.of(0.35, 0.45, 0.45, 0.45, 0.45, 0.3, 0.3, 0.3, 0.3, 0.3, 0.2, 0.15, 0.3, 0.1);
const FREE_SPREAD = new Float64Array(FREE_SIZE).fill(0.18).fill(0.1, FREE_SIZE - 1);

function asFree(track: Track, state: CarState, plan: Plan, setup: Setup, machine: Machine, stretch: Stretch): Float64Array {
  const copy = freePlanFrom(planHands(track, plan, setup.grip, machine), stretch.seconds, setup.grip, machine);
  run(track.road, state, setup, copy.hands, { seconds: stretch.seconds + 0.1 });
  return copy.numbers;
}

/** Is there a way out from here? */
export function findWayOut(road: Road, state: CarState, setup: Setup, budget: Budget = FULL): Chance {
  const { way, plan, tried } = searchFrom(trackOf(road), state, setup, budget);
  return way ? { t: state.t, savable: true, way, plan, tried } : { t: state.t, savable: false, way, tried };
}

/**
 * The last moment of a drive that still had a way out, and the moment it became provably hopeless.
 *
 * If there's a way out at some moment, there was one at every earlier moment too: do what this driver did
 * up to then, and take it. So what's true runs "savable ... savable, lost ... lost" with one change, and
 * halving the gap finds it. The search itself isn't perfect and can miss a way out. So after halving, it
 * looks harder at later moments, and only stops when the next two it tries both come up empty. The answer
 * can therefore be a little too early, never too late: a way out was really found at `t`, and it's in `way`.
 *
 * For a drive that never leaves the lane there's nothing to save: `t` is the end of the drive.
 */
export function lastChance(road: Road, drive: Drive, setup: Setup, budget: Budget = FULL): LastChance {
  const steps = lastChanceInSteps(road, drive, setup, budget);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same work, pausing after each moment it checks, so a worker can drop it when it's out of date. */
export function* lastChanceInSteps(
  road: Road,
  drive: Drive,
  setup: Setup,
  budget: Budget = FULL,
): Generator<void, LastChance, void> {
  const track = trackOf(road);
  const curveAt = timeAt(drive, road.curve.start);
  const hopeless = hopelessFrame(road, drive, setup.grip, 0, setup.car);
  if (hopeless === null) {
    return { t: driveSeconds(drive), way: null, hopelessFrom: null, curveAt, leavesAt: null, ways: [], tried: 0 };
  }

  let good = -1;
  let way: Drive | null = null;
  let tried = 0;
  const ways: KnownWay[] = [];
  const works = (frame: number, effort: Budget): boolean => {
    const found = searchFrom(track, stateAt(drive, frame), setup, effort, ways.at(-1)?.plan);
    tried += found.tried;
    if (!found.way) return false;
    if (frame > good) {
      good = frame;
      way = found.way;
    }
    ways.push({ t: frame * drive.dt, plan: found.plan });
    return true;
  };

  // Tried even when it's proven hopeless, as a check on the proof.
  if (works(0, budget)) {
    let lost = hopeless;
    while (lost - good > 2) {
      yield;
      const middle = (good + lost) >> 1;
      if (!works(middle, QUICK)) lost = middle;
    }
    const missed = new Set<number>();
    for (let step = 2; ; ) {
      const frame = [good + step, good + 2, good + 4].find((f) => f < hopeless && !missed.has(f));
      if (frame === undefined) break;
      yield;
      if (works(frame, budget)) {
        step = Math.min(16, step * 2);
      } else {
        missed.add(frame);
        step = 2;
      }
    }
    // A few ways out spread evenly over the time before, so a fan of futures has something to show.
    const extra = budget.extraWays ?? 0;
    for (let i = 1; i <= extra; i++) {
      yield;
      works(Math.round((good * i) / (extra + 1)), GLANCE);
    }
    ways.sort((a, b) => a.t - b.t);
  }

  return {
    t: way ? good * drive.dt : null,
    way,
    ways,
    hopelessFrom: hopeless * drive.dt,
    curveAt,
    leavesAt: drive.leftLaneAt,
    tried,
  };
}

const GLANCE: Budget = { ideas: 24, line: 60, free: 0 };

/** When the drive gets to a spot on the road. If it never does, when it would have at its first speed. */
function timeAt(drive: Drive, s: number): number {
  const { data, frames, dt } = drive;
  for (let k = 0; k < frames; k++) if (data[k * STRIDE + F.s] >= s) return k * dt;
  return Math.max(0, (s - data[F.s]) / Math.max(data[F.u], 0.1));
}
