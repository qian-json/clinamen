import { formatDistance, formatSpeed, type UnitSystem } from '../../../core/sim';

/** Miles in the places that post speeds in miles, metres everywhere else. */
export const units: UnitSystem = /-(US|LR|MM)$|^en$/i.test(globalThis.navigator?.language ?? 'en-US') ? 'us' : 'metric';

export const speed = (mps: number): string => formatSpeed(mps, units);
export const shortDistance = (metres: number): string => formatDistance(Math.abs(metres), units).replace(/^(\d)(\d{3}) /, '$1,$2 ');
export const distance = (metres: number): string => shortDistance(metres).replace(' ft', ' feet').replace(/ m$/, ' metres');

/** "1.9 seconds", "1 second". */
export const seconds = (t: number): string => {
  const text = Math.abs(t).toFixed(1).replace(/\.0$/, '');
  return `${text} ${text === '1' ? 'second' : 'seconds'}`;
};

/** "1, 2 and 4". */
export const listed = (items: readonly (string | number)[]): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : String(items[0]));

/** Where a spot is, told from the curve: "82 feet before the curve". */
export function fromCurve(s: number, curveStart: number): string {
  const ahead = curveStart - s;
  if (Math.abs(ahead) < 2) return 'right where the curve starts';
  return ahead > 0 ? `${distance(ahead)} before the curve` : `${distance(ahead)} into the curve`;
}

/** What a driver would call the road. */
export function surface(grip: number): string {
  if (grip < 0.1) return 'Wet ice';
  if (grip < 0.17) return 'Ice';
  if (grip < 0.25) return 'Snow over ice';
  if (grip < 0.42) return 'Packed snow';
  if (grip < 0.62) return 'Wet road';
  return 'Dry road';
}
