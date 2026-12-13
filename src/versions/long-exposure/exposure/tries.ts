/**
 * What gets tried from one moment. Every try acts at that very moment, so the count of lines that stay is a
 * true count of who makes it from there. Two sorts of driver share each moment: ordinary ones and perfect hands.
 */
import { findWayOut, QUICK, run, STRIDE, type CarState, type Drive, type Hands, type KnownWay, type Plan, type Road, type Setup, type Stretch } from '../../../core/sim';
import { DT, packState } from '../../../core/sim/car';
import { dreamUp, LINE_SIZE, planHands, stretchFrom } from '../../../core/sim/plan';
import { Random } from '../../../core/sim/random';
import { locate, trackOf, type Track } from '../../../core/sim/track';
import { ordinaryOf } from './types';

/** Seconds until an ordinary driver's foot is on the brake, and the share of the grip they then use. The person the page talks about takes 1 second and 60%. */
const REACTS = [0.7, 1.5], FIRM = [0.35, 0.75];
/** Metres off the middle of the lane they end up steering for. One in four turns the wheel far too much or too little, and ends up this far off. */
const OFF = 0.4, FAR_OFF = [2.6, 8.5];

/** A frame every 0.06 s is plenty for drawing. A found way that's followed exactly keeps the small time step, because it may have only millimetres to spare. */
const SKETCH = { afterClear: 0.5, dt: 2 * DT, every: 3 }, EXACT = { ...SKETCH, dt: DT, every: 6 };

/** Evenly spread over 0 to 1 for any count, in an order that looks mixed. */
const spread = (i: number, step: number): number => ((i + 0.5) * step) % 1;
const within = ([low, high]: number[], share: number): number => low + (high - low) * share;

/** Carries on for a moment, then brakes and steers for roughly the right place. */
function ordinary(track: Track, grip: number, i: number, random: Random): Hands {
  const reacts = within(REACTS, spread(i, 0.618034)), firm = within(FIRM, spread(i, 0.754878));
  const off = i % 4 === 2 ? within(FAR_OFF, spread(i, 0.175488)) * (i % 8 === 2 ? 1 : -1) : OFF * random.gauss(), bend = 1 + random.next();
  const numbers = new Float64Array(LINE_SIZE);
  for (let j = 0; j < 5; j++) {
    numbers[j] = off * ((j + 1) / 5) ** bend;
    numbers[5 + j] = firm;
  }
  numbers.set([0.3 + 0.5 * random.next(), 0.5 + 0.5 * random.next(), 0.4 * random.next()], 10);
  let after: Hands | null = null, since = 0;
  return (car, chi, time, dt, ask) => {
    if (!after) {
      if (time < reacts) return;
      after = planHands(track, { kind: 'line', numbers, stretch: stretchFrom(track, car, grip) }, grip);
      since = time;
    }
    after(car, chi, time - since, dt, ask);
  };
}

/** Knows the grip and never asks a tyre for too much. Which way it goes is another matter. */
function perfect(road: Road, grip: number, stretch: Stretch, i: number, of: number, ways: readonly KnownWay[], random: Random): Plan {
  if (i < of * 0.6 && ways.length) {
    const { plan } = ways[Math.floor(i / 2) % ways.length];
    return { ...plan, numbers: plan.numbers.map((x) => x + 0.02 * i * random.gauss()), stretch };
  }
  const numbers = new Float64Array(LINE_SIZE);
  if (ways.length || i % 2) dreamUp(numbers, road.curve.left ? 1 : -1, grip, random);
  // Where nothing was found, half of them just slow down in the middle of the lane.
  else numbers.set([0, 0, 0, 0, 0, ...Array<number>(5).fill((0.9 * i) / of), 1, 0.7, 0.2, 1]);
  return { kind: 'line', numbers, stretch };
}

/** The ways out found nearest to a moment come first. One that started later is worth more: it had less time and still worked. */
function nearest(ways: readonly KnownWay[], t: number): KnownWay[] {
  const far = ({ t: at }: KnownWay): number => (at >= t - DT ? at - t : 3 * (t - at));
  return [...ways].sort((a, b) => far(a) - far(b));
}

/**
 * Every try from one moment. The same try makes the same choices at every moment, so one fan bends smoothly into
 * the next. `open` says there's known to be a way out from here, so if all the perfect hands miss it, one looks harder.
 */
export function tryAll(road: Road, state: CarState, setup: Setup, count: number, ways: readonly KnownWay[], open: boolean): Drive[] {
  const track = trackOf(road), start = packState(state, new Float64Array(STRIDE));
  locate(track, start);
  const stretch = stretchFrom(track, start, setup.grip), seconds = Math.max(20, 10 + 1.2 * stretch.seconds);
  const people = ordinaryOf(count), close = nearest(ways, state.t), random = new Random(99);
  const drives = Array.from({ length: count }, (_, i) => {
    if (i < people) return run(road, state, setup, ordinary(track, setup.grip, i, random), { ...SKETCH, seconds });
    const plan = perfect(road, setup.grip, stretch, i - people, count - people, close, random);
    return run(road, state, setup, planHands(track, plan, setup.grip), { ...(i === people ? EXACT : SKETCH), seconds });
  });
  if (open && !drives.slice(people).some(({ saved }) => saved)) drives[people] = findWayOut(road, state, setup, QUICK).way ?? drives[people];
  return drives;
}
