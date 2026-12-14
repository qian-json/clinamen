/** Outlines and lines drawn flat. Each gives a signed distance, negative inside. `design.ts` says in which view. */
import type { Halo } from '../types';
import { bspline, graph, outlineDistance, type P2 } from './curves';

export type Flat = (u: number, v: number) => number;

/** A closed outline. `soft` keeps its sides straight and rounds only the corners. */
export function outline(points: P2[], soft?: number): Flat {
  const line = bspline(soft === undefined ? points : corners(points, soft), true, 8);
  const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return (x, y) => {
    const far = Math.max(x0 - x, x - x1, y0 - y, y - y1);
    return far > 0.12 ? far : outlineDistance(line, x, y);
  };
}
function corners(p: P2[], soft: number): P2[] {
  const between = (a: P2, b: P2): P2 => [a[0] + (b[0] - a[0]) * soft, a[1] + (b[1] - a[1]) * soft];
  return p.flatMap((b, i) => [between(b, p[(i + p.length - 1) % p.length]), b, between(b, p[(i + 1) % p.length])]);
}

/** Distance to a curve y(x), positive above it. */
export function above(points: P2[]): Flat {
  const f = graph(points);
  return (x, y) => (y - f(x)) / Math.hypot(1, (f(x + 0.004) - f(x - 0.004)) / 0.008);
}

/** A thin band that follows an outline just inside its edge. */
export const inlay = (g: Flat, inset: number, half: number): Flat => (t, z) => Math.abs(g(t, z) + inset) - half;

/** Bars across the car at these heights. */
export const rows = (heights: number[], half: number): Flat => (_t, z) => Math.min(...heights.map((h) => Math.abs(z - h))) - half;

/** Everything inside all of these. */
export const within = (...shapes: Flat[]): Flat => (u, v) => Math.max(...shapes.map((g) => g(u, v)));
/** Everything inside any of these. */
export const either = (...shapes: Flat[]): Flat => (u, v) => Math.min(...shapes.map((g) => g(u, v)));

/** Glows on the right side and their mirror images. Give the signals as 'right'. */
export const bothSides = (halos: Halo[]): Halo[] =>
  halos.flatMap((h) => [h, { ...h, lamp: h.lamp === 'right' ? 'left' : h.lamp, at: [h.at[0], h.at[1], -h.at[2]] }]);
