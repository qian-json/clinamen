/**
 * Miles or kilometres, used everywhere. They go by the country of the road someone looks at, because that's what its signs
 * say, until someone chooses for themselves. Before there's any road they go by the browser's language.
 */
import { kmhToMps, metresToFeet, mphToMps, mpsToKmh, mpsToMph, type UnitSystem } from '../core/sim';

const guess = (): UnitSystem => {
  const region = new Intl.Locale(globalThis.navigator?.language || 'en-US').maximize().region ?? 'US';
  return ['US', 'GB', 'LR', 'MM', 'PR'].includes(region) ? 'us' : 'metric';
};

export const units = {
  now: guess(),
  /** They picked these themselves, so no country changes them. */
  chosen: false,
  listeners: new Set<() => void>(),
  flip(): void {
    units.chosen = true;
    change(units.now === 'us' ? 'metric' : 'us');
  },
  /** They look at a road where the signs are in miles, or aren't. */
  follow(miles: boolean): void {
    if (!units.chosen) change(miles ? 'us' : 'metric');
  },
};

function change(next: UnitSystem): void {
  if (next === units.now) return;
  units.now = next;
  units.listeners.forEach((tell) => tell());
}

/** What speeds go up in, in metres a second: the steps that speed limits come in. */
export const speedStep = (): number => (units.now === 'us' ? mphToMps(5) : kmhToMps(10));
/** The nearest of those. */
export const roundSpeed = (mps: number): number => Math.max(1, Math.round(mps / speedStep())) * speedStep();

export const speedNumber = (mps: number): string => `${Math.round(units.now === 'us' ? mpsToMph(mps) : mpsToKmh(mps))}`;
export const speedUnit = (): string => (units.now === 'us' ? 'mph' : 'km/h');
export const speed = (mps: number): string => `${speedNumber(mps)}\u00a0${speedUnit()}`;

/** 1,250 for 1250. By hand, because the browser's own way takes most of a tenth of a second the first time. */
const withCommas = (whole: number): string => `${whole}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** A distance someone could judge by eye. */
export function distance(metres: number): string {
  const value = Math.max(0, units.now === 'us' ? metresToFeet(metres) : metres);
  // The way road signs give them: in tens, and in fives when it's short or in metres.
  const step = units.now === 'us' && value >= 100 ? 10 : 5;
  return `${withCommas(Math.round(value / step) * step)}\u00a0${units.now === 'us' ? 'ft' : 'm'}`;
}

/** How far away something is: "0.8 miles" or "1.3 km", and in feet or metres when it's close by. */
export function far(metres: number): string {
  const us = units.now === 'us';
  const value = (metres / (us ? 1609.344 : 1000)).toFixed(1);
  if (Number(value) < 0.2) return distance(metres);
  return `${value} ${us ? (value === '1.0' ? 'mile' : 'miles') : 'km'}`;
}
