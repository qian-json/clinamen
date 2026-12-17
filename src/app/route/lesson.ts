/**
 * A road learned curve by curve: the ones to slow down for, in the order you meet them driving it from one end. It only
 * sorts the map's own answers, so it costs nothing while the map, the board or the drive is busy.
 */
import type { SurfaceId } from '../../core/sim';
import { NOWHERE, ranked, type Spot } from './spots';

/** Where a curve is on its road: the `at`th of `of`. `at` is 0 when this one needs no slowing down at that speed. */
export interface OnRoad {
  at: number;
  of: number;
}

/** A curve with a sign worth stopping at: slowing down helps there, and the table has an answer for it as far as anyone knows. */
export const worth = (spot: Spot, surface: SurfaceId): boolean =>
  !!spot.back[surface] && spot.back[surface] !== NOWHERE && spot.sure[surface] !== false;

/** The curves of this one's road to slow down for, the same way round, in the order you'd drive them. */
export function alongRoad(spots: readonly Spot[], from: Pick<Spot, 'road' | 'curve'>, surface: SurfaceId): Spot[] {
  const { road, curve: { forward } } = from;
  return spots.filter((spot) => spot.road === road && spot.curve.forward === forward && worth(spot, surface))
    .sort((a, b) => a.curve.start - b.curve.start);
}

/** Where it is among them. Null when its road has no other curve to go to. */
export function placeOn(spots: readonly Spot[], from: Pick<Spot, 'road' | 'curve'>, surface: SurfaceId): OnRoad | null {
  const all = alongRoad(spots, from, surface);
  const at = all.findIndex((spot) => spot.curve === from.curve) + 1;
  return all.length > (at ? 1 : 0) ? { at, of: all.length } : null;
}

/** The one before it on the road, or after it, when there is one. Also from a curve that needs nothing itself. */
export function stepAlong(spots: readonly Spot[], from: Pick<Spot, 'road' | 'curve'>, surface: SurfaceId, by: 1 | -1): Spot | null {
  const all = alongRoad(spots, from, surface).filter((spot) => spot.curve !== from.curve);
  const start = from.curve.start;
  return (by > 0 ? all.find((spot) => spot.curve.start > start) : all.reverse().find((spot) => spot.curve.start < start)) ?? null;
}

/**
 * What "Next curve" offers, in order: the rest of this road from here on, then the part of it before here, then the curves
 * that matter most on the other roads. Each only once. `take` says whether one is worth going to, and can answer it again.
 */
export function onward(spots: readonly Spot[], from: Spot | null, surface: SurfaceId, passed: readonly Spot['curve'][], take: (spot: Spot) => Spot | null): Spot | null {
  const fresh = (spot: Spot) => spot.curve !== from?.curve && !passed.includes(spot.curve);
  const road = from ? alongRoad(spots, from, surface) : [];
  const later = road.filter((spot) => spot.curve.start > from!.curve.start);
  const earlier = road.filter((spot) => spot.curve.start <= from!.curve.start);
  const elsewhere = ranked(spots, surface).filter((spot) => !road.includes(spot));
  for (const spot of [...later, ...earlier, ...elsewhere]) {
    if (!fresh(spot)) continue;
    const next = take(spot);
    if (next) return next;
  }
  return null;
}
