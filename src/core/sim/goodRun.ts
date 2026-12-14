import { carefulDriver, ordinaryDriver, type Driver } from './driver';
import { machineFor, type Machine } from './machine';
import { bendAhead, gentleGas, hard, limitsBefore, pedalsFor, spare, type Slowing } from './sensible';
import { worstGrip } from './surfaces';
import { gradeAt, nearestIndex, trackOf, type Track } from './track';
import { F, type Road, type Setup, type SlowDown } from './types';

/** They like to be done slowing this long before the curve, seconds, if there's road for it. */
const SETTLE = 1;

/**
 * Speed squared to be doing at each point of the road to obey a sign: the speed they came with up to `start`, then
 * slowing as gently as the road allows, softer in bends, and down to `speed` a moment before the curve. Sharper bends
 * on the way are slowed for too, and after one they may pick up again. Starting past the sign, as on a road that's too
 * short, they spread the slowing over whatever road is left.
 */
function paceOf(track: Track, setup: Setup, answer: SlowDown, speed: number, machine: Machine, from = -Infinity): Float64Array {
  const { road } = track;
  const wanted = speed * speed;
  if (answer.kind !== 'slow') return new Float64Array(road.n).fill(wanted);
  const start = Math.max(from, answer.start);
  const own = Math.min(answer.speed, speed);
  const most = limitsBefore(track, setup, own, answer.care);
  const early = Math.max(0, Math.min(SETTLE * own, 0.2 * (road.curve.start - start)));
  for (let i = nearestIndex(road, road.curve.start - early); i < nearestIndex(road, road.curve.start); i++) most[i] = Math.min(most[i], own * own);

  // The gentlest braking that still begins at the sign. It's never more than a bend or a way down leaves room for on a
  // bad day. Where a hill leaves none, the slowing has to be done before it.
  const worst = worstGrip(setup.grip, setup.surface);
  const room = hard(worst, machine);
  const firmly = (firm: number): Slowing => (grade, speed2, bend) =>
    Math.min(firm * spare(worst, speed2, bend), 0.95 * room(grade, speed2, bend));
  const first = nearestIndex(road, road.curve.start);
  const pace = new Float64Array(road.n).fill(own * own);
  const at = nearestIndex(road, start);
  const fill = (firm: number, last: number): void => {
    const slowing = firmly(firm);
    for (let i = first - 1; i >= last; i--) {
      const gain = 2 * slowing(gradeAt(track, i * road.ds), pace[i + 1], Math.abs(road.kappa[i])) * road.ds;
      pace[i] = Math.max(1, Math.min(wanted, most[i], pace[i + 1] + gain));
    }
  };
  let [gentle, firm] = [0, 12];
  for (let i = 0; i < 16; i++) {
    const middle = (gentle + firm) / 2;
    fill(middle, at);
    if (pace[at] >= wanted) firm = middle;
    else gentle = middle;
  }
  fill(firm, 0);
  return pace;
}
const STRAIGHT = 1e-4;

/** The speed to be doing at any spot to obey a sign, m/s. */
export function paceFor(road: Road, setup: Setup, answer: SlowDown): (s: number) => number {
  const pace = paceOf(trackOf(road), setup, answer, setup.speed, machineFor(setup.car, setup.surface));
  return (s) => Math.sqrt(pace[nearestIndex(road, s)]);
}

/** The drive a sign asks for, to show someone how it's done. They hold their speed up to `start` and then follow `paceFor`. */
export const sensibleDriver = (setup: Setup, answer: SlowDown): Driver => (road, speed, car) => {
  const track = trackOf(road);
  const machine = machineFor(car, setup.surface);
  const steady = (answer.kind === 'unsure' ? ordinaryDriver : carefulDriver(setup.grip))(road, speed, car);
  const worst = worstGrip(setup.grip, setup.surface);
  const room = hard(worst, machine);
  let pace: Float64Array | null = null;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    if (answer.kind === 'unsure') return;
    const s = c[F.s];
    const u = c[F.u];
    pace ??= paceOf(track, setup, answer, speed, machine, s);
    const i = nearestIndex(road, s);
    const grade = gradeAt(track, s);
    const bend = bendAhead(track, c, 0.5);
    // What the plan does just ahead, plus a correction for being a little too fast or too slow.
    const ahead = nearestIndex(road, s + 0.2 * u);
    const planned = ahead > i ? (pace[ahead] - pace[i]) / (2 * (ahead - i) * road.ds) : 0;
    let change = planned + Math.max(-2, Math.min(0.5, 1.2 * (Math.sqrt(pace[i]) - u)));
    if (change < 0 && bend > STRAIGHT) change = Math.max(change, -Math.max(0.05, room(grade, u * u, bend)));
    Object.assign(ask, pedalsFor(Math.min(0.5, change), u, grade, machine));
    ask.gas = Math.min(ask.gas, gentleGas(worst, u, bend));
  };
};
