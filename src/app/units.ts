/** Miles or kilometres, chosen once and used everywhere. */
import { metresToFeet, mpsToKmh, mpsToMph, type UnitSystem } from '../core/sim';

const guess = (): UnitSystem => {
  const region = new Intl.Locale(globalThis.navigator?.language || 'en-US').maximize().region ?? 'US';
  return ['US', 'GB', 'LR', 'MM', 'PR'].includes(region) ? 'us' : 'metric';
};

export const units = {
  now: guess(),
  listeners: new Set<() => void>(),
  flip(): void {
    units.now = units.now === 'us' ? 'metric' : 'us';
    units.listeners.forEach((tell) => tell());
  },
};

export const speedNumber = (mps: number): string => `${Math.round(units.now === 'us' ? mpsToMph(mps) : mpsToKmh(mps))}`;
export const speedUnit = (): string => (units.now === 'us' ? 'mph' : 'km/h');
export const speed = (mps: number): string => `${speedNumber(mps)}\u00a0${speedUnit()}`;

/** A distance someone could judge by eye. */
export function distance(metres: number): string {
  const value = Math.max(0, units.now === 'us' ? metresToFeet(metres) : metres);
  // The way road signs give them: in tens, and in fives when it's short or in metres.
  const step = units.now === 'us' && value >= 100 ? 10 : 5;
  return `${(Math.round(value / step) * step).toLocaleString('en-US')}\u00a0${units.now === 'us' ? 'ft' : 'm'}`;
}

/** How far away something is: "0.8 miles" or "1.3 km", and in feet or metres when it's close by. */
export function far(metres: number): string {
  const us = units.now === 'us';
  const value = (metres / (us ? 1609.344 : 1000)).toFixed(1);
  if (Number(value) < 0.2) return distance(metres);
  return `${value} ${us ? (value === '1.0' ? 'mile' : 'miles') : 'km'}`;
}
