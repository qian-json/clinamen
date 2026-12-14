/** The curves worth a sign: along one road, or around a town from several roads at once. */
import type { LatLon } from '../../core/road/geo';
import type { Bend } from './spots';
import { gap, type WholeRoad } from './wholeRoad';

/** Two roads can share a bend where one name turns into the next. Closer than this, in metres, it's the same bend. */
const SAME = 70;
const FARTHEST = 9000;

/** A road's curves in the order you meet them, driving one way. Curves may all be on the way back, as on a one-way street. */
export function bendsAlong(road: WholeRoad): Bend[] {
  const forward = road.curves.some((curve) => curve.forward);
  return road.curves.filter((curve) => curve.forward === forward).sort((a, b) => a.start - b.start).map((curve) => ({ road, curve }));
}

/** Every curve around a place once, the way round that surprises more. */
export function bendsAround(place: LatLon, roads: readonly WholeRoad[]): Bend[] {
  const spots: LatLon[] = [];
  return roads.flatMap((road) => road.curves.map((curve) => ({ road, curve })))
    .sort((a, b) => b.curve.surprise - a.curve.surprise)
    .filter(({ curve: { at } }) => {
      if (gap(at, place) > FARTHEST || spots.some((other) => gap(other, at) < SAME)) return false;
      spots.push(at);
      return true;
    });
}
