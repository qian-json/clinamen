/** The one line at the end of a drive. The crash has its own, painted on the road. */
import { speedNumber } from '../units';

export type Ending = 'made' | 'shown' | 'stopped' | 'spun' | 'crashed' | 'off';

/** `entry` is the speed at the curve and `wanted` the sign's, m/s. `before` is true when the curve is still ahead. */
export function lineFor(ending: Ending, entry: number, wanted: number, before: boolean): string {
  const at = `${speedNumber(entry)} at the curve.`;
  if (ending === 'shown') return `That’s it. ${at}`;
  if (ending === 'stopped') return before ? 'You stopped too early.' : 'You stopped in the curve.';
  if (ending === 'spun') return 'You spun.';
  if (ending === 'off') return 'You slid off.';
  if (ending === 'crashed') return 'You’d already crashed here.';
  // The sign leaves room for a worse day than this one, so faster can work too. It just isn't a plan.
  if (entry > wanted * 1.15 + 0.5) return `Made it this time. ${at}`;
  if (entry < wanted * 0.6) return `Made it, very slowly. ${at}`;
  return `Made it. ${at}`;
}
