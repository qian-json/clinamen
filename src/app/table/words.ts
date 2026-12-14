/** The one line on the screen. */
import type { SlowDown } from '../../core/sim';
import { distance, speedNumber } from '../units';

/** `back` is how many metres before the curve the sign stands. */
export function lineFor(answer: SlowDown, back: number, speed: number): string {
  if (answer.kind === 'fine') return `You’re fine at ${speedNumber(speed)} here.`;
  if (answer.kind === 'unsure') return answer.why === 'tooSlippery' ? 'Too slippery to drive here.' : 'We’re not sure here. Try slower.';
  if (answer.bend) return `Start slowing ${distance(back)} out. A bend comes first.`;
  return `Start slowing ${distance(back)} before the curve.`;
}
