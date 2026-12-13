/** What happened on somebody's own drive, read off the recording. */
import { curveSpeedLimit, F, mpsToMph, mphToMps, STRIDE, type Drive, type Road, type Setup } from '../../../core/sim';
import { feet, miles } from './units';

/** Why a drive went the way it did. */
export type Cause =
  /** Round the curve, in the lane. */
  | 'kept'
  /** It came to rest before the end of the curve. */
  | 'stopped'
  /** Too fast into the curve: no brake at all, only a tap, let go too soon, or begun too late. */
  | 'never' | 'tap' | 'short' | 'late'
  /** Slow enough, but braking too hard in the curve, or steering too little or too much. */
  | 'hard' | 'wide' | 'sharp'
  /** Lost on the way to the curve. */
  | 'before'
  | 'spun';

export interface Told {
  cause: Cause;
  /** Where the slowing really began, in metres before the curve. Null when it never did. */
  braked: number | null;
  big: string;
  why: string;
}

/** A brake pressed this far leaves the tires almost nothing for turning. */
const HARD = 0.95;
/** From this share of the speed the curve holds, there's no grip left over to correct anything with. */
const FULL = 0.94;
/** Slower than this much below the starting speed counts as slowing. */
const SLOWER = mphToMps(1);
/** Any less pedal than this is a foot resting on it. */
const TOUCH = 0.004;

/**
 * Where the slowing began: the last moment the car was still about as fast as it started, and from there back
 * to when the foot went down. So a tap that changed nothing doesn't count.
 */
export function slowedFrom({ data, frames }: Drive, road: Road): number | null {
  const at = (f: number, j: number) => data[f * STRIDE + j];
  let f = frames - 1;
  while (f > 0 && at(f, F.u) < at(0, F.u) - SLOWER) f--;
  if (f >= frames - 1 || at(f + 1, F.brake) <= TOUCH) return null;
  while (f > 0 && at(f, F.brake) > TOUCH) f--;
  return road.curve.start - at(f, F.s);
}

/** `out` says how the drive ended. `pressed` is the hardest they braked inside the curve, 0 to 1. `other` is 1 when the second lane is on the left. */
export function tell(drive: Drive, road: Road, setup: Setup, end: 'round' | 'stopped' | 'lost', pressed: number, other: number): Told {
  const at = (frame: number, j: number): number => drive.data[Math.max(0, Math.min(drive.frames - 1, frame)) * STRIDE + j];
  const braked = slowedFrom(drive, road);
  const from = braked === null ? '' : braked > 1 ? `You started slowing ${feet(braked)} before the curve.` : 'You only started slowing once you were in the curve.';
  if (end === 'round') return { cause: 'kept', braked, big: 'You got it round.', why: from || 'You didn’t even need to slow down.' };
  if (end === 'stopped') return { cause: 'stopped', braked, big: 'Stopped early.', why: 'Now get it round the curve.' };

  if (drive.leftLaneAt === null) return { cause: 'spun', braked, big: 'It spun.', why: `${from} Gentler with the wheel and the brake.`.trim() };
  const out = Math.round(drive.leftLaneAt / drive.dt);
  const big = at(out, F.n) * other > 0 ? 'Across the center line.' : 'Into the snow.';
  let start = 0;
  while (start < drive.frames - 1 && at(start, F.s) < road.curve.start) start++;
  if (out < start) return { cause: 'before', braked, big, why: 'You lost it before the curve even began. Steer gently on the straight part.' };

  const [fast, holds] = [mpsToMph(at(start, F.u)), mpsToMph(curveSpeedLimit(road.curve.radius, setup.grip))];
  if (fast > holds * FULL) {
    const still = Math.round(fast) > Math.round(holds)
      ? `You were doing ${miles(fast)} when the curve began, and this ice holds about ${miles(holds)}.`
      : `You were doing ${miles(fast)} when the curve began. That’s all this ice holds, so it left nothing for steering.`;
    if (braked === null) {
      let touched = false;
      for (let f = 0; f < out; f++) touched ||= at(f, F.brake) > TOUCH;
      return touched ? { cause: 'tap', braked, big, why: `That was only a tap on the brake. ${still}` } : { cause: 'never', braked, big, why: `You never touched the brake. ${still}` };
    }
    // Off the brake for the last third of a second before the curve means they let go, thinking it was enough.
    const short = braked > 1 && at(start, F.brake) <= TOUCH && at(start - Math.round(0.3 / drive.dt), F.brake) <= TOUCH;
    return short ? { cause: 'short', braked, big, why: `${from} Then you let go too soon. ${still}` } : { cause: 'late', braked, big, why: `${from} ${still}` };
  }
  if (pressed > HARD) return { cause: 'hard', braked, big, why: `${from} That was early enough, but braking that hard in the curve left the tires little grip for turning.` };
  const outside = at(out, F.n) < 0 === road.curve.left;
  return outside ? { cause: 'wide', braked, big, why: `${from} That was slow enough, but you ran wide.` } : { cause: 'sharp', braked, big, why: `${from} That was slow enough, but you turned in too far.` };
}

/** Lost by going too fast into the curve, so it says something about where they have to start slowing. */
export const tooFast = (cause: Cause): boolean => cause === 'late';

/** What to try next, from what went wrong. */
export function advice(cause: Cause, braked: number | null): string {
  switch (cause) {
    case 'kept': return braked === null ? 'Again?' : `You got it round from ${feet(Math.max(0, braked))}. Can you leave it later?`;
    case 'stopped': return 'Get it round the curve this time.';
    case 'never': return 'This time, use the brake.';
    case 'tap':
    case 'short': return 'Stay on the brake longer this time.';
    case 'late': return 'Slow down sooner this time.';
    case 'hard': return 'Same spot, but softer on the brake in the curve.';
    case 'wide': return 'Your speed was fine. Start turning a little sooner.';
    case 'sharp': return 'Your speed was fine. Turn a little less.';
    case 'before':
    case 'spun': return 'Gentler with the wheel this time.';
  }
}
