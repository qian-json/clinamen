/**
 * A road learned curve by curve: the ones to slow down for, in the order you meet them driving it from one end. Mostly it
 * sorts the map's own answers. Around a town the map signs each bend only the way round that surprises more, so the rest
 * of the road's curves that way round are worked out in the background, a little at a time, as the map's own are.
 */
import type { SurfaceId } from '../../core/sim';
import { units } from '../units';
import { createSpotFinder, NOWHERE, ranked, type Driving, type Ground, type Spot } from './spots';
import type { WholeRoad } from './wholeRoad';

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

/** A step along a road: the next curve, the one before, or back to the first. */
export type Step = 1 | -1 | 'first';

/** The one before it on the road, or after it, or the road's first, when there is one. Also from a curve that needs nothing itself. */
export function stepAlong(spots: readonly Spot[], from: Pick<Spot, 'road' | 'curve'>, surface: SurfaceId, by: Step): Spot | null {
  const all = alongRoad(spots, from, surface).filter((spot) => spot.curve !== from.curve);
  const start = from.curve.start;
  if (by === 'first') return all[0] && all[0].curve.start < start ? all[0] : null;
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

export interface Lessons {
  /** The map's answers, with the rest of this one's road the same way round as far as it's worked out. */
  with(spots: readonly Spot[], from: Spot | undefined, driving: Driving): readonly Spot[];
}

/** `learned` hears when more of a road is worked out. */
export function createLessons(ground: Ground, learned: () => void): Lessons {
  /** The road being worked out, the way round, and for what. */
  let road: WholeRoad | null = null, forward = true, asked = '';
  let extra: readonly Spot[] = [];
  const finder = createSpotFinder(ground, (found) => {
    extra = found;
    learned();
  });
  return {
    with(spots, from, driving) {
      const key = JSON.stringify([driving.speed, driving.car.spec, driving.tyres, units.now]);
      if (from && (from.road !== road || from.curve.forward !== forward || key !== asked)) {
        // A turned knob keeps the last answers until the new ones are in, so the count doesn't drop and climb back.
        if (from.road !== road || from.curve.forward !== forward) extra = [];
        [road, forward, asked] = [from.road, from.curve.forward, key];
        const shown = new Set(spots.map(({ curve }) => curve));
        const rest = road.curves.filter((curve) => curve.forward === forward && !shown.has(curve)).map((curve) => ({ road: road!, curve }));
        if (rest.length) finder.ask(rest, { ...driving });
      }
      if (!extra.length) return spots;
      const shown = new Set(spots.map(({ curve }) => curve));
      const more = extra.filter((spot) => spot.road === road && spot.curve.forward === forward && !shown.has(spot.curve));
      return more.length ? [...spots, ...more] : spots;
    },
  };
}
