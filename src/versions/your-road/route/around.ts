/** A town and the curves around it, from several roads at once, worst first. */
import type { LatLon } from '../../../core/road/geo';
import type { RoadCurve } from '../../../core/road/pick';
import { gap, meetings, PACE, type Meeting, type WholeRoad } from './wholeRoad';

/** A normal speed and normal ice, for choosing which way round a curve is the worse one. */
const [SPEED, GRIP] = [17.9, 0.12];
/** Two roads can share a bend where one name turns into the next. Closer than this, in metres, it's the same bend. */
const SAME = 70;
const FARTHEST = 9000;

export interface Place extends LatLon { name: string }

export interface Around {
  readonly place: Place;
  readonly roads: readonly WholeRoad[];
  add(road: WholeRoad): void;
  /** Every curve once, the one that needs braking to start earliest first. */
  meetings(speed: number, grip: number): Meeting[];
}

/** As fast as asked, but no faster than people drive that kind of road. */
export const paceOn = (road: WholeRoad, speed: number): number => Math.min(speed, PACE[road.kind] ?? speed);

export function createAround(place: Place): Around {
  const roads: WholeRoad[] = [];
  let kept = new Set<RoadCurve>();

  const ranked = (speed: number, grip: number): Meeting[] =>
    roads.flatMap((road) => [true, false].flatMap((forward) => meetings(road, forward, paceOn(road, speed), grip)))
      .sort((a, b) => b.need - a.need || a.limit - b.limit);

  return {
    place, roads,
    add(road) {
      roads.push(road);
      const spots: LatLon[] = [];
      kept = new Set();
      for (const { curve } of ranked(SPEED, GRIP)) {
        if (gap(curve.at, place) > FARTHEST || spots.some((at) => gap(at, curve.at) < SAME)) continue;
        spots.push(curve.at);
        kept.add(curve);
      }
    },
    meetings: (speed, grip) => ranked(speed, grip).filter(({ curve }) => kept.has(curve)).map((meeting, i) => ({ ...meeting, number: i + 1 })),
  };
}
