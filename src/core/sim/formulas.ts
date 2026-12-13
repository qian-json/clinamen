import { G } from './units';

/** Highest steady speed around a curve, m/s: grip g has to supply v² / radius. */
export const curveSpeedLimit = (radius: number, grip: number): number => Math.sqrt(grip * G * radius);

/** Distance needed to slow from v0 to v1 using all the grip, metres. Use v1 = 0 for a full stop. */
export const brakingDistance = (v0: number, v1: number, grip: number): number =>
  v0 <= v1 ? 0 : (v0 * v0 - v1 * v1) / (2 * grip * G);
