import { F, STRIDE, type Drive, type LastChance } from '../../../core/sim';
import type { Asker } from './asker';
import type { Curve } from './curves';
import { handsFor, type Hands } from './person';

/** Everything known about one drive: the search's answer, and what real hands need. */
export interface Truth extends LastChance { hands: Hands }

/** One run at one curve: the drive as it would go if nobody stopped it, and the truth about it. */
export interface Round {
  curve: Curve;
  drive: Drive;
  /** When the car leaves its lane, or null if it never does. */
  leaves: number | null;
  truth: Truth | null;
  /** The answer has been on screen, so there's nothing left to give away. */
  told: boolean;
  answer: Promise<Truth | null>;
}

export function makeRound(curve: Curve, asker: Asker): Round {
  const drive = asker.crash(curve.road, curve.setup, curve.from);
  const answer = asker.lastChance(curve.road, drive, curve.setup).then((found) => found && { ...found, hands: handsFor(curve, drive) });
  const round: Round = { curve, drive, leaves: drive.leftLaneAt, truth: null, told: false, answer };
  void answer.then((truth) => (round.truth = truth));
  return round;
}

/** Distance along the road at a moment of a drive. Before the drive began, the car was simply on its way. */
export function placeAt(drive: Drive, t: number): number {
  const f = Math.min(drive.frames - 1, t / drive.dt), i = Math.max(0, Math.floor(f)), j = Math.min(drive.frames - 1, i + 1);
  const a = drive.data[i * STRIDE + F.s];
  return a + (drive.data[j * STRIDE + F.s] - a) * (f - i);
}

/** The first moment a drive gets to a spot on the road. */
export function timeAt(drive: Drive, s: number): number {
  for (let f = 0; f < drive.frames; f++) if (drive.data[f * STRIDE + F.s] >= s) return f * drive.dt;
  return (drive.frames - 1) * drive.dt;
}

/** The stretch of time a press should land in, for the question this curve asks. */
export function target({ curve }: Pick<Round, 'curve'>, truth: Truth): { from: number; until: number } {
  if (curve.asks === 'hands') return truth.hands;
  const from = truth.t ?? 0;
  return { from, until: Math.max(from, truth.hopelessFrom ?? from) };
}

/**
 * How far off a press was. The truth is always a stretch, never a point: from the last way out the search
 * found to the moment even a perfect car is lost, or from surprised hands to quick ones. Anywhere inside
 * counts as right, because nobody can say more than that.
 */
export interface Verdict {
  kind: 'early' | 'on' | 'late' | 'hopeless';
  /** When they pressed, in seconds from the start of the drive. */
  press: number;
  /** Seconds off. Below zero is early, above is late. */
  miss: number;
  /** Nobody pressed, and the car left the lane by itself. */
  never: boolean;
  /** Real hands that decided at this press would still have made it. */
  made: boolean;
  /** Spots along the road: last way out, proven hopeless, real hands from and until, the press. */
  chance: number;
  lost: number;
  hands: number;
  handsEnd: number;
  you: number;
}

export function judge(round: Pick<Round, 'curve' | 'drive' | 'leaves'>, truth: Truth, press: number, never = false): Verdict {
  const { drive, leaves } = round, { from, until } = target(round, truth), at = Math.min(press, leaves ?? press);
  const miss = at < from ? at - from : at > until ? at - until : 0, near = Math.abs(miss) < 0.05 ? 0 : miss;
  const place = (t: number) => placeAt(drive, t), last = truth.t ?? 0;
  return {
    kind: truth.t === null ? 'hopeless' : near === 0 ? 'on' : near < 0 ? 'early' : 'late',
    press: at, miss: near, never, made: at <= truth.hands.until, chance: place(last), lost: place(Math.max(last, truth.hopelessFrom ?? last)),
    hands: place(truth.hands.from), handsEnd: place(truth.hands.until), you: place(at),
  };
}
