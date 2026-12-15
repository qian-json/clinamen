/** The one line at the end of a drive. The crash has its own, painted on the road. */
import type { SurfaceId } from '../../core/sim';
import { speed } from '../units';

export type Ending = 'made' | 'gotAway' | 'comfort' | 'shown' | 'stopped' | 'stuck' | 'spun' | 'steered' | 'crashed' | 'off';

const ON: Record<SurfaceId, string> = { dry: 'On a dry road', rain: 'In the rain', gravel: 'On gravel', snow: 'On snow', ice: 'On ice' };

/** `entry` is the speed at the curve, m/s. `before` is true when the curve is still ahead. `worse` is the road that would have got them. */
export function lineFor(ending: Ending, entry: number, before: boolean, worse: SurfaceId | null): string {
  const at = `${speed(entry)} at the curve.`;
  switch (ending) {
    case 'made': return `Made it. ${at}`;
    case 'gotAway': return worse ? `Made it. ${ON[worse]} you’d have crashed.` : `Made it. ${at}`;
    case 'comfort': return 'Made it. This sign is just for comfort.';
    case 'shown': return `That’s it. ${at}`;
    case 'stopped': return before ? 'You stopped before the curve.' : 'You stopped in the curve.';
    case 'stuck': return 'Too slippery to get up this hill.';
    case 'spun': return 'You spun.';
    case 'steered': return 'You steered off the road.';
    case 'off': return 'You slid off.';
    case 'crashed': return 'You’d already crashed here.';
  }
}
