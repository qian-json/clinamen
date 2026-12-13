/** Miles or kilometres, picked from the browser's language and changeable by hand. */
import { formatDistance, formatSpeed, kmhToMps, mphToMps, mpsToKmh, mpsToMph, type UnitSystem } from '../../core/sim';

const milesSpoken = /^(en-(US|GB)|en$|es-US|cy)/i.test(navigator.language);
let system: UnitSystem = milesSpoken ? 'us' : 'metric';
const listeners = new Set<() => void>();

export const units = () => system;
export function setUnits(next: UnitSystem): void {
  system = next;
  listeners.forEach((run) => run());
}
export const onUnits = (run: () => void) => void listeners.add(run);

export const speedText = (mps: number) => formatSpeed(mps, system);
export const shortDistance = (metres: number) => formatDistance(Math.abs(metres), system).replace(/(\d)(\d{3}) /, '$1,$2 ');
export const distanceText = (metres: number) => shortDistance(metres).replace(/ ft$/, ' feet').replace(/ m$/, ' metres');
/** Speeds in the unit people read, for sliders. */
export const toShown = (mps: number) => (system === 'us' ? mpsToMph(mps) : mpsToKmh(mps));
export const fromShown = (value: number) => (system === 'us' ? mphToMps(value) : kmhToMps(value));

/** "1.4 seconds", and "a moment" for anything too short to mean much. */
export function secondsText(seconds: number): string {
  const tenths = Math.round(Math.abs(seconds) * 10) / 10;
  if (tenths < 0.1) return 'a moment';
  return tenths === 1 ? '1 second' : `${tenths.toFixed(1).replace(/\.0$/, '')} seconds`;
}

/** What people would call a road with this much grip. The numbers behind the names are in "How we know". */
export function surfaceName(grip: number): string {
  if (grip < 0.1) return 'wet ice';
  if (grip < 0.22) return 'ice';
  if (grip < 0.45) return 'packed snow';
  if (grip < 0.7) return 'a wet road';
  return 'a dry road';
}
