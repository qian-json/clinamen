/** The one line on the screen. */
import type { SlowDown } from '../../core/sim';
import { distance, speedNumber } from '../units';

export function lineFor({ kind }: SlowDown, back: number, speed: number): string {
  if (kind === 'fine') return `You’re fine at ${speedNumber(speed)} here.`;
  if (kind === 'unsure') return 'We’re not sure here. Try slower.';
  return `Start slowing ${distance(back)} before the curve.`;
}
