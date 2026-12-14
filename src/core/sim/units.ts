/** Conversions. The engine itself only ever uses metres, seconds and radians. */

export const G = 9.81;

const MPS_PER_MPH = 0.44704;
const METRES_PER_FOOT = 0.3048;

export const mphToMps = (mph: number): number => mph * MPS_PER_MPH;
export const mpsToMph = (mps: number): number => mps / MPS_PER_MPH;
export const kmhToMps = (kmh: number): number => kmh / 3.6;
export const mpsToKmh = (mps: number): number => mps * 3.6;
export const metresToFeet = (metres: number): number => metres / METRES_PER_FOOT;
export type UnitSystem = 'us' | 'metric';
