/** The one line on the screen, and what its distance is made of. */
import type { Parts, SlowDown, SurfaceId } from '../../core/sim';
import { distance, speed as speedOf, units } from '../units';

/** What the sign says. The drive puts up the same one. */
export interface Plate {
  /** The speed to be down to, m/s. */
  speed: number;
  /** Which way the bend goes that it's about. */
  left: boolean;
  /** That's a bend on the way, and not the curve itself. */
  before: boolean;
}

/**
 * There's one sign, however many bends there are to slow down for, so it's about the slowest. A bend on the way that can
 * be taken faster than the curve isn't worth mentioning: whoever gets ready for the curve is slow enough for it.
 */
export function plateFor(answer: SlowDown, left: boolean): Plate {
  const bend = answer.kind === 'slow' ? answer.bend : undefined;
  return bend && bend.speed < answer.speed - 0.1 ? { speed: bend.speed, left: bend.left, before: true } : { speed: answer.speed, left, before: false };
}

/** `feet` is the distance in the middle of it, when there is one. `spare` says what the room for a worse day is for. */
export interface Line {
  start: string;
  feet?: string;
  end?: string;
  spare?: string;
}

/** The surfaces can be worse than usual, and the answer has to hold then too. */
const WORST: Record<SurfaceId, string> = {
  dry: 'On the worst dry road', rain: 'In the worst rain', gravel: 'On the worst gravel', snow: 'On the worst snow', ice: 'On the worst ice',
};

/**
 * `back` is how many metres before the curve the sign stands, and `red` says that holding the speed would end badly. `dry`
 * is the answer for a dry road: when there's none for that either, it isn't because it's slippery.
 */
export function lineFor(answer: SlowDown, { back, red, dry, speed, surface }: { back: number; red: boolean; dry: SlowDown; speed: number; surface: SurfaceId }): Line {
  if (answer.kind === 'fine') return { start: `You’re fine at ${speedOf(speed)} here.` };
  if (answer.kind === 'unsure') {
    const slower = answer.worksAt === null ? '' : ` Try ${speedOf(answer.worksAt)}.`;
    if (!answer.nobody && (answer.why === 'notFound' || dry.kind === 'unsure')) return { start: `We’re not sure about this one.${slower}` };
    return { start: `${WORST[surface]}, ${answer.nobody ? 'nobody could slow down here in time' : 'even careful drivers could slide off here'}.${slower}` };
  }
  return {
    start: red ? 'Start slowing ' : 'Ease off ', feet: distance(back), end: answer.bend ? ' out. A bend comes first.' : ' before the curve.',
    spare: `${WORST[surface]}, braking hard, you’d still slow down in time.`,
  };
}

export const PARTS = ['notice', 'slowing', 'spare', 'after'] as const satisfies readonly (keyof Parts)[];
const FOR: Record<keyof Parts, string> = { notice: 'to notice', slowing: 'to slow down', spare: 'for a worse day', after: 'from the first bend on' };

export interface Part {
  key: keyof Parts;
  feet: string;
  what: string;
}

/** The distance in its parts, in the order you'd drive them. Rounded like the distance itself, so they add up to it. */
export function partsOf(parts: Parts, back: number): Part[] {
  // In the steps of distances on signs: tens of feet, and fives when it's short or in metres.
  const step = units.now === 'us' ? (back > 30.4 ? 3.048 : 1.524) : 5;
  let [far, told] = [0, 0];
  return PARTS.flatMap((key) => {
    far += parts[key];
    const steps = Math.round(far / step) - told;
    told += steps;
    return steps > 0 ? [{ key, feet: distance(steps * step), what: FOR[key] }] : [];
  });
}

/** Where a curve is among the ones to slow down for on its road, as the board and the drive say it. */
export const roadWords = ({ at, of }: { at: number; of: number }): string => (at ? `Curve ${at} of ${of}` : of === 1 ? '1 curve' : `${of} curves`);
