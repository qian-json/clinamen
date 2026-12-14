import { DT, packState } from './car';
import { run, type Hands } from './drive';
import { ordinaryDriver } from './driver';
import { machineFor } from './machine';
import { dreamUp, LINE_SIZE, planHands, stretchFrom } from './plan';
import { Random } from './random';
import { locate, trackOf } from './track';
import { STRIDE, type CarState, type Drive, type KnownWay, type Plan, type Road, type Setup } from './types';

/** Trails keep a frame every 0.06 s, which is plenty for drawing, and take double time steps to be quick. */
const TRAIL = { afterClear: 0.5, dt: 2 * DT, every: 3 };
/** Ways out that are followed exactly keep the normal step, because the last one may have only millimetres to spare. */
const EXACT = { ...TRAIL, dt: DT, every: 6 };

/**
 * Many different drives from one moment, for drawing as a fan. Three sorts, mixed:
 * - people who end up anywhere from far left to far right, because they steer too much or too little
 * - good attempts that brake, then use the lane
 * - if you pass the ways out that `lastChance` found, people who wait until just then and take one, most of
 *   them not quite exactly. The last one is always taken exactly, so as long as there's a way out, the fan
 *   shows at least one drive that makes it. Once the time for a way has passed, they try it anyway.
 * Each is a real drive with the same car and rules as everything else, marked saved or not. The choices
 * are the same at every moment, in the same order, so the fan bends smoothly as someone drags through time.
 */
export function futures(road: Road, state: CarState, setup: Setup, count: number, known: readonly KnownWay[] = []): Drive[] {
  const track = trackOf(road);
  const machine = machineFor(setup.car, setup.surface);
  const start = packState(state, new Float64Array(STRIDE));
  locate(track, start);
  const stretch = stretchFrom(track, start, setup.grip, machine);
  const random = new Random(99);
  const inside = road.curve.left ? 1 : -1;
  const followers = known.length > 0 ? Math.round(count * 0.4) : 0;
  const attempts = followers + Math.round(count * 0.25);

  // Long enough to brake to a stop, even for someone who waits before they act.
  const latest = Math.max(0, ...known.map((way) => way.t - state.t));
  const seconds = Math.max(20, 8 + 1.2 * stretch.seconds) + latest;

  const drives: Drive[] = [];
  for (let i = 0; i < count; i++) {
    let hands: Hands;
    if (i < followers) {
      const way = known[known.length - 1 - (i % known.length)];
      const wobble = i < known.length ? 0 : 0.1 * random.next();
      const numbers = way.plan.numbers.map((x) => x + wobble * random.gauss());
      hands = waitThen(road, setup, way.t - state.t, { ...way.plan, numbers });
    } else {
      const numbers = new Float64Array(LINE_SIZE);
      if (i < attempts) dreamUp(numbers, inside, setup.grip, random);
      else stray(numbers, i - attempts, count - attempts, random);
      hands = planHands(track, { kind: 'line', numbers, stretch }, setup.grip, machine, i >= attempts);
    }
    const pace = i < followers && i < known.length ? EXACT : TRAIL;
    drives.push(run(road, state, setup, hands, { ...pace, seconds }));
  }
  return drives;
}

/** Carry on like the ordinary driver for a while, then follow a plan from wherever that leads. */
function waitThen(road: Road, setup: Setup, wait: number, plan: Plan): Hands {
  const track = trackOf(road);
  const machine = machineFor(setup.car, setup.surface);
  const before = ordinaryDriver(road, setup.speed, setup.car);
  let after: Hands | null = null;
  let since = 0;
  return (c, chi, time, dt, ask) => {
    if (!after) {
      if (time < wait - dt / 2) return before(c, chi, time, dt, ask);
      after = planHands(track, { ...plan, stretch: stretchFrom(track, c, setup.grip, machine) }, setup.grip, machine);
      since = time;
    }
    after(c, chi, time - since, dt, ask);
  };
}

/** Widest a stray drive aims, metres from the lane centre by the end of the stretch. */
const WIDEST = 9;

/** Drift steadily toward a spot somewhere across the road, with some amount of braking. */
function stray(p: Float64Array, i: number, of: number, random: Random): void {
  // Evenly spread from one side to the other, but closer together near the middle.
  const across = of > 1 ? (2 * i) / (of - 1) - 1 : 0;
  const goal = WIDEST * Math.sign(across) * Math.abs(across) ** 1.5;
  // Stepping by the golden ratio covers the range evenly for any count.
  const firm = ((i * 0.618034) % 1) * 1.15 - 0.15;
  const bend = 1 + random.next();
  for (let j = 0; j < 5; j++) {
    p[j] = goal * ((j + 1) / 5) ** bend;
    p[5 + j] = firm;
  }
  p[10] = 0.2 + 0.6 * random.next();
  p[11] = 0.5 + 0.5 * random.next();
  p[12] = 0.4 * random.next();
}
