/** Conversions and friendly numbers. The engine itself only ever uses metres, seconds and radians. */

export const G = 9.81;

const MPS_PER_MPH = 0.44704;
const METRES_PER_FOOT = 0.3048;

export const mphToMps = (mph: number): number => mph * MPS_PER_MPH;
export const mpsToMph = (mps: number): number => mps / MPS_PER_MPH;
export const kmhToMps = (kmh: number): number => kmh / 3.6;
export const mpsToKmh = (mps: number): number => mps * 3.6;
export const feetToMetres = (feet: number): number => feet * METRES_PER_FOOT;
export const metresToFeet = (metres: number): number => metres / METRES_PER_FOOT;
export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

export type UnitSystem = 'us' | 'metric';

/** "29 mph" or "47 km/h". */
export function formatSpeed(mps: number, system: UnitSystem = 'us'): string {
  return system === 'us' ? `${Math.round(mpsToMph(mps))} mph` : `${Math.round(mpsToKmh(mps))} km/h`;
}

/** "230 ft" or "70 m", rounded to what a person could judge by eye. */
export function formatDistance(metres: number, system: UnitSystem = 'us'): string {
  const value = system === 'us' ? metresToFeet(metres) : metres;
  const step = value >= 100 ? 10 : value >= 20 ? 5 : 1;
  return `${Math.round(value / step) * step} ${system === 'us' ? 'ft' : 'm'}`;
}

/** "3.1 seconds", "1 second". */
export function formatSeconds(seconds: number): string {
  const text = (Math.round(seconds * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return `${text} ${text === '1' ? 'second' : 'seconds'}`;
}
