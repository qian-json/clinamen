/** Miles and feet, or kilometres and metres. Guessed from where the browser says it is, changed in "How we know". */
import { formatDistance, formatSpeed, type UnitSystem } from '../../../core/sim';

const region = new Intl.Locale(globalThis.navigator?.language || 'en-US').maximize().region ?? 'US';
let system: UnitSystem = ['US', 'GB', 'LR', 'MM', 'PR'].includes(region) ? 'us' : 'metric';

export const units = (): UnitSystem => system;
export const setUnits = (next: UnitSystem): void => void (system = next);

const keep = (text: string): string => text.replace(' ', ' ');
export const speed = (mps: number): string => keep(formatSpeed(mps, system));
export const distance = (metres: number): string => keep(formatDistance(Math.abs(metres), system)).replace(/(\d)(\d{3})\b/, '$1,$2');
export const seconds = (s: number): string => `${s.toFixed(1)} ${s.toFixed(1) === '1.0' ? 'second' : 'seconds'}`;
/** "60 ft before the curve", or into it. */
export function place(before: number): string {
  if (Math.abs(before) < 1.5) return 'right where the curve starts';
  return `${distance(before)} ${before > 0 ? 'before the curve' : 'into the curve'}`;
}
