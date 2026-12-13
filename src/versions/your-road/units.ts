/** Miles or kilometres, chosen once and used everywhere. */
import { metresToFeet, mpsToKmh, mpsToMph, type UnitSystem } from '../../core/sim';
import { stepFor } from './sign/steps';

const guess = (): UnitSystem => {
  const region = new Intl.Locale(navigator.language || 'en-US').maximize().region ?? 'US';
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
  const step = stepFor(value, units.now);
  return `${(Math.round(value / step) * step).toLocaleString('en-US')}\u00a0${units.now === 'us' ? 'ft' : 'm'}`;
}

/** How long it takes to cover a distance: "5 seconds", or "half a second". */
export function seconds(metres: number, mps: number): string {
  const time = metres / mps;
  if (time < 0.75) return 'half a second';
  const whole = Math.round(time);
  return whole === 1 ? '1 second' : `${whole} seconds`;
}

/** How far away or into a drive something is: "0.8 miles" or "1.3 km". */
export function far(metres: number): string {
  const us = units.now === 'us';
  const value = (metres / (us ? 1609.344 : 1000)).toFixed(1);
  return `${value} ${us ? (value === '1.0' ? 'mile' : 'miles') : 'km'}`;
}
