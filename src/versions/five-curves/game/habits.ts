import { mphToMps } from '../../../core/sim';
import { judge, timeAt, type Round, type Truth } from './round';

/** Someone who doesn't read the road and always does the same thing. A yardstick for real people. */
export interface Habit { name: string; miss: number }
export interface Known { round: Pick<Round, 'curve' | 'drive' | 'leaves'>; truth: Truth }

type Press = (known: Known) => number;

const before = (metres: number): Press => ({ round }) => timeAt(round.drive, round.curve.road.curve.start - metres);
const sooner = (seconds: number): Press => ({ truth }) => truth.curveAt - seconds;
const bySpeed = (seconds: number): Press => ({ round, truth }) => truth.curveAt - (round.curve.setup.speed / mphToMps(33)) * seconds;

const missOf = (press: Press) => (known: Known): number => Math.abs(judge(known.round, known.truth, Math.max(0, press(known))).miss);
const average = (press: Press, over: Known[]): number => over.map(missOf(press)).reduce((a, b) => a + b, 0) / over.length;

/** The version of a habit that happens to fit these curves best. Nobody could pick it without the answers. */
function luckiest(make: (v: number) => Press, over: Known[], from: number, to: number, step: number): { at: number; miss: number } {
  let best = { at: from, miss: Infinity };
  for (let at = from; at <= to; at += step) {
    const miss = average(make(at), over);
    if (miss < best.miss) best = { at, miss };
  }
  return best;
}

/**
 * How far off each habit is on average. The last three are tuned on these very curves, so they're the hardest
 * lazy plans to beat. Beating them is what it takes to say somebody is reading the road.
 */
export function habits(over: Known[], tell: { distance(metres: number): string; seconds(t: number): string }): Habit[] {
  const spot = luckiest(before, over, 0, 220, 1), count = luckiest(sooner, over, 0, 10, 0.05), pace = luckiest(bySpeed, over, 0, 10, 0.05);
  return [
    { name: 'Waits until the car leaves its lane', miss: average(({ round }) => round.leaves ?? 0, over) },
    { name: 'Always presses where the curve starts', miss: average(before(0), over) },
    { name: 'Always presses at the yellow sign', miss: average(before(52), over) },
    { name: `The luckiest single distance, ${tell.distance(spot.at)} before the curve`, miss: spot.miss },
    { name: `The luckiest single count, ${tell.seconds(count.at)} before the curve`, miss: count.miss },
    { name: 'The luckiest rule that goes by speed alone', miss: pace.miss },
  ];
}

