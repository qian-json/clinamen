/** The one line at the end of a drive. The crash has its own, painted on the road. */
import type { SurfaceId } from '../../core/sim';
import { distance, speed } from '../units';

export type Ending = 'made' | 'gotAway' | 'comfort' | 'shown' | 'stopped' | 'stuck' | 'spun' | 'steered' | 'crashed' | 'off';

const ON: Record<SurfaceId, string> = { dry: 'On a dry road', rain: 'In the rain', gravel: 'On gravel', snow: 'On snow', ice: 'On ice' };

/** Closer to the sign than this, in metres, is at the sign. */
const AT_SIGN = 5;

/** Where they started braking, against the sign. `braked` is metres before it, below 0 past it, and -Infinity for never. */
function braking(braked: number): string {
  if (braked === -Infinity) return 'You never braked.';
  if (Math.abs(braked) < AT_SIGN) return 'You braked at the sign.';
  return `You braked ${distance(Math.abs(braked))} ${braked > 0 ? 'before' : 'past'} the sign.`;
}

/**
 * `entry` is the speed at the curve, m/s. `before` is true when the curve is still ahead. `worse` is the road that would
 * have got them. `braked` is where they started braking, as `braking` takes it, or null when that isn't theirs to hear.
 */
export function lineFor(ending: Ending, entry: number, before: boolean, worse: SurfaceId | null, braked: number | null = null): string {
  const at = `${speed(entry)} at the curve.`;
  switch (ending) {
    // Made it without braking: the speed says more than that does.
    case 'made': return `Made it. ${braked === null || braked === -Infinity ? at : braking(braked)}`;
    case 'gotAway': return worse ? `Made it. ${ON[worse]} you’d have crashed.` : `Made it. ${at}`;
    case 'comfort': return 'Made it. This sign is just for comfort.';
    case 'shown': return `That’s it. ${at}`;
    case 'stopped': return before ? 'You stopped before the curve.' : 'You stopped in the curve.';
    case 'stuck': return 'Too slippery to get up this hill.';
    case 'spun': return 'You spun.';
    case 'steered': return 'You steered off the road.';
    case 'off': return braked === null ? 'You slid off.' : `You slid off. ${braking(braked)}`;
    case 'crashed': return 'You’d already crashed here.';
  }
}
