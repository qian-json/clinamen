import { project, type Road } from '../../../core/sim';

/** A spot beside or on the road, in simulation metres. */
export interface Spot { x: number; y: number; psi: number }

/**
 * The road as a line that never ends: past the last point on either side it carries straight on, so the
 * picture always has road in it.
 */
export function makeLine(road: Road) {
  const { ds, n, x, y, psi, kappa } = road, length = (n - 1) * ds;
  const at = (s: number, out: number, spot: Spot = { x: 0, y: 0, psi: 0 }): Spot => {
    const i = Math.max(0, Math.min(n - 2, Math.floor(s / ds))), t = Math.max(0, Math.min(1, s / ds - i));
    const over = s < 0 ? s : Math.max(0, s - length);
    const a = psi[i] + (psi[i + 1] - psi[i]) * t;
    spot.x = x[i] + (x[i + 1] - x[i]) * t + Math.cos(a) * over - Math.sin(a) * out;
    spot.y = y[i] + (y[i + 1] - y[i]) * t + Math.sin(a) * over + Math.cos(a) * out;
    spot.psi = a;
    return spot;
  };
  return {
    road, length, at,
    bend: (s: number): number => (s < 0 || s > length ? 0 : kappa[Math.round(s / ds)]),
    /** Distance along the road and sideways of any point near `s`. */
    find: (px: number, py: number, s: number) => project(road, px, py, s),
  };
}
export type Line = ReturnType<typeof makeLine>;

/** What a piece-by-piece maker gives back at the end. */
export type Finished<F extends (...args: never[]) => Generator<unknown, unknown>> = ReturnType<F> extends Generator<unknown, infer T> ? T : never;

/** Repeatable random numbers from 0 to 1. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
