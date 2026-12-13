/**
 * The road for one question: this curve, met from a straight. Real roads often bend again just before, and
 * on ice a car at speed would already be gone there. That's a different curve's story, so the road before
 * this one is drawn straight. The curve itself, and the road after it, stay exactly as they are on the map.
 */
import type { Road } from '../../../core/sim';

/** Longest way back anyone could need, in metres: 60 mph on the slickest ice a sign allows for. */
const LEAD = 960;
/** A bend gentler than this is as good as straight. Nobody would miss it. */
const STRAIGHT = 1 / 1200;
/** Most of the road into a curve that still counts as part of it, in metres. */
const EASE_IN = 45;

export function approachTo(real: Road): Road {
  const { ds, curve } = real;
  const first = Math.round(curve.start / ds);
  // Walk back from the curve to where the road first runs straight.
  let hold = first;
  while (hold > 0 && (first - hold) * ds < EASE_IN && real.kappa[hold] * (curve.left ? 1 : -1) > STRAIGHT) hold--;
  const kappa = (i: number) => {
    if (i >= hold) return real.kappa[i];
    // Join up with the curve over a few metres, so the wheel never has to jerk.
    const near = Math.max(0, 1 - ((hold - i) * ds) / 12);
    return real.kappa[hold] * near * near;
  };

  const before = Math.ceil(LEAD / ds);
  const extra = before - hold;
  const n = real.n + extra;
  const road: Road = {
    ...real, n,
    x: new Float64Array(n), y: new Float64Array(n), psi: new Float64Array(n), kappa: new Float64Array(n), z: new Float64Array(n),
    curve: { ...curve, start: curve.start + extra * ds, end: curve.end + extra * ds },
  };
  for (let i = 0; i < n; i++) road.kappa[i] = kappa(i - extra);
  // From the curve on, every point is the map's own. Before it, the line is drawn backwards from there.
  for (let i = before; i < n; i++) for (const key of ['x', 'y', 'psi'] as const) road[key][i] = real[key][i - extra];
  for (let i = before - 1; i >= 0; i--) {
    road.psi[i] = road.psi[i + 1] - ((road.kappa[i] + road.kappa[i + 1]) / 2) * ds;
    const along = (road.psi[i] + road.psi[i + 1]) / 2;
    road.x[i] = road.x[i + 1] - Math.cos(along) * ds;
    road.y[i] = road.y[i + 1] - Math.sin(along) * ds;
  }
  return road;
}
