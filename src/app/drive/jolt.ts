/**
 * What rough ground does to a car that has left the road: the nose goes down, the body rocks on its springs, and whoever is
 * watching shakes a little. It follows from where the car is and when it went off, so it plays backwards just the same.
 */
import type { CarState } from '../../core/sim';
import { noise2 } from '../../core/world/random';
import type { Paved } from './path';

export interface Jolt {
  /** Felt by the springs, m/s²: backwards pushes the nose down. */
  ax: number;
  ay: number;
  /** Metres the whole car is thrown up or drops. */
  height: number;
  /** How much the camera shakes, 0 to 1. */
  shake: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Metres the car's middle is past the edge of the road, less half its width: above 0 a wheel is off. */
export const pastRoad = ({ n }: CarState, { right, left }: Paved, width: number): number => (n > 0 ? n - left : right - n) + width / 2;

/** `since` is how long ago the first wheel went off, in seconds. */
export function joltOf(state: CarState, past: number, since: number, winter: boolean): Jolt | null {
  if (since < 0 || past <= 0) return null;
  const speed = Math.hypot(state.u, state.v), fast = clamp(speed / 11), off = clamp(past / 1.2);
  // The first bump is the hard one: down on the springs, back up, and it dies away.
  const hit = Math.exp(-since * 3.4) * Math.sin(Math.min(since * 11, Math.PI * 3)) * clamp(speed / 8);
  const rock = (seed: number, wave: number) => noise2((state.x + state.y * 0.4) / wave, (state.y - state.x * 0.3) / wave, seed) * fast * off;
  const digs = off * fast * (winter ? 9 : 6);
  return {
    ax: -digs - 13 * hit + 9 * rock(1, 1.1),
    ay: 11 * rock(2, 1.4) + 5 * hit * Math.sign(state.n),
    height: 0.05 * rock(3, 0.9) * (winter ? 0.8 : 1) + 0.05 * Math.max(0, -hit),
    shake: clamp(Math.abs(hit) * 1.1 + 0.35 * off * fast),
  };
}
