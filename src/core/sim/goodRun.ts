import { holdSpeed } from './drive';
import { carefulDriver, type Driver } from './driver';
import { machineFor } from './machine';
import { approachTo, gentleGas, sensibleLean, slowFrom, type Approach } from './sensible';
import { gradeAt, nearestIndex, trackOf, type Track } from './track';
import { F, type Setup, type SlowDown } from './types';

/**
 * The drive a sign asks for, to show someone how it's done. They hold their speed up to `start`, slow down evenly,
 * and are down to `speed` a moment before the curve begins. Sharper bends on the way are slowed for too. Starting past the sign,
 * as on a road that's too short, they spread the slowing over whatever road is left.
 */
export const sensibleDriver = (setup: Setup, answer: SlowDown): Driver => (road, speed, car) => {
  const track = trackOf(road);
  const machine = machineFor(car);
  const steady = carefulDriver(setup.grip)(road, speed, car);
  let pace: Pace | null = null;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    const s = c[F.s];
    const grade = gradeAt(track, s);
    if (answer.kind !== 'slow' || s < answer.start) {
      Object.assign(ask, holdSpeed(speed, c[F.u], grade, machine));
      return;
    }
    pace ??= paceFrom(track, approachTo(track, answer.speed, sensibleLean(setup)), s, Math.max(c[F.u], answer.speed), answer.speed);
    const i = nearestIndex(road, s);
    const wanted = Math.sqrt(pace.speed2[i]);
    const slowing = wanted > answer.speed + 0.01 && s < road.curve.start ? pace.slowing : 0;
    // They feel a little too fast or too slow and correct for it.
    const correct = Math.max(-2, Math.min(0.5, 1.2 * (wanted - c[F.u])));
    Object.assign(ask, holdSpeed(c[F.u], c[F.u], grade, machine, correct - slowing));
    ask.gas = Math.min(ask.gas, gentleGas(setup.grip, c[F.u]));
  };
};

interface Pace {
  /** Speed squared to be doing at each point. */
  speed2: Float64Array;
  /** The even slowing that gets there, m/s². */
  slowing: number;
}

/** They like to be done slowing this long before the curve, seconds, if there's road for it. */
const SETTLE = 1;

/** The gentlest even slowing that begins at `from` and is done just before the curve begins. */
function paceFrom(track: Track, approach: Approach, from: number, speed: number, wanted: number): Pace {
  const { road } = track;
  const early = Math.max(0, Math.min(SETTLE * wanted, 0.2 * (road.curve.start - from)));
  for (let i = nearestIndex(road, road.curve.start - early); i < nearestIndex(road, road.curve.start); i++) {
    approach.most[i] = Math.min(approach.most[i], wanted * wanted);
  }
  let [gentle, firm] = [0, 12];
  for (let i = 0; i < 24; i++) {
    const middle = (gentle + firm) / 2;
    const spot = slowFrom(track, approach, speed, () => middle);
    if (spot !== null && spot >= from) firm = middle;
    else gentle = middle;
  }
  const speed2 = approach.most.slice();
  for (let i = nearestIndex(road, road.curve.start) - 1; i >= 0; i--) {
    speed2[i] = Math.min(speed * speed, speed2[i], speed2[i + 1] + 2 * firm * road.ds);
  }
  return { speed2, slowing: firm };
}
