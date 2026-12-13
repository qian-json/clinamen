import { mix, smoothstep } from '../random';
import { roadHeight, type Path } from './path';

/** Spacing of the bits of road that count, and of the places that share one list of them, in metres. */
const STEP = 5, STRETCH = 16;
const NEARBY = 150;
/** The pull of a road about 100 m off. Roads beyond that don't count close to a road, and fade out before, so no step shows. */
const LEAST = 1 / 100 ** 2.5;

export type Valley = (x: number, y: number, s: number, past: number) => number;

/**
 * The lie of the land around a road that climbs. Each bit of road pulls the ground to its own height,
 * more the nearer it is, counted from its edge. Between two stretches at different heights that comes
 * out as one slope across the whole gap.
 */
export function makeValley(path: Path): Valley {
  const middle = (path.left + path.right) / 2, half = (path.left - path.right) / 2;
  /** x, y and height of the middle of the road, one after another. */
  const all = new Float64Array(Math.ceil(path.count / STEP) * 3);
  for (let i = 0, o = 0; i < path.count; i += STEP) {
    all[o++] = path.x[i] - Math.sin(path.psi[i]) * middle;
    all[o++] = path.y[i] + Math.cos(path.psi[i]) * middle;
    all[o++] = path.z[i];
  }
  const around: Float64Array[] = [];
  for (let i = 0; i < path.count; i += STRETCH) {
    const here: number[] = [];
    for (let o = 0; o < all.length; o += 3) {
      if ((path.x[i] - all[o]) ** 2 + (path.y[i] - all[o + 1]) ** 2 < NEARBY * NEARBY) here.push(all[o], all[o + 1], all[o + 2]);
    }
    around.push(Float64Array.from(here));
  }

  const level = (x: number, y: number, from: Float64Array, every: number, least: number) => {
    let sum = 0, weights = 0;
    for (let o = 0; o < from.length; o += every * 3) {
      const dx = from[o] - x, dy = from[o + 1] - y, d = Math.max(0.8, Math.sqrt(dx * dx + dy * dy) - half);
      const w = Math.max(0, 1 / (d * d * Math.sqrt(d)) - least);
      sum += from[o + 2] * w;
      weights += w;
    }
    return sum / weights;
  };

  return (x, y, s, past) => {
    const own = roadHeight(path, s);
    if (past < 1) return own;
    let wide = 0;
    // Samples this far apart are as good as all of them: the gaps only show closer than they are wide.
    if (past < 32) wide = level(x, y, around[Math.min(around.length - 1, Math.max(0, Math.round((s - path.first) / STRETCH)))], past > 10 ? 2 : 1, LEAST);
    if (past > 24) wide = mix(wide, level(x, y, all, Math.round(Math.min(96, past * 0.8) / STEP), 0), smoothstep(24, 32, past));
    return mix(own, wide, smoothstep(1, 5, past));
  };
}
