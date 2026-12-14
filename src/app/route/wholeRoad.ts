/** A whole road, as the map needs it: its line, its curves, and any stretch of it as places. */
import { findCurves, rankTraps } from '../../core/road/curves';
import { flatGrid, toUnits, type LatLon, type Point } from '../../core/road/geo';
import type { PickedRoad, RoadCurve } from '../../core/road/pick';
import { smooth } from '../../core/road/smooth';
import type { RoadKind } from '../../core/road/tiles';
import { kmhToMps, mphToMps } from '../../core/sim/units';
import { units } from '../units';

export interface WholeRoad extends PickedRoad {
  /** Town and state, or an empty string. */
  place: string;
  /** Turns points of its line into places on the map. */
  places(points: readonly Point[]): LatLon[];
}

/** A tapped road, with what the map needs to draw any stretch of it. */
export function whole(road: PickedRoad, place: string): WholeRoad {
  const grid = flatGrid(road.at);
  return { ...road, place, places: (points) => points.map(grid.toLatLon) };
}

/** Metres between two places. */
export function gap(a: LatLon, b: LatLon): number {
  const { x, y } = flatGrid(a).toMetres(b);
  return Math.hypot(x, y);
}

/** Metres from a place to the closest point of a road. */
export const awayFrom = (road: WholeRoad, place: LatLon): number =>
  road.path.reduce((least, p, i) => (i % 5 ? least : Math.min(least, gap(place, p))), Infinity);

/** How fast people drive each kind of road, in miles an hour. A rule of thumb: nobody does 45 down a side street. */
export const PACE: Record<RoadKind, number> = { motorway: 65, trunk: 55, primary: 50, secondary: 45, tertiary: 40, minor: 30, service: 15 };
/** The same where signs are in km/h. */
const METRIC: Record<RoadKind, number> = { motorway: 110, trunk: 90, primary: 80, secondary: 70, tertiary: 60, minor: 50, service: 20 };
export const usualSpeed = (kind: RoadKind): number => (units.now === 'us' ? mphToMps(PACE[kind]) : kmhToMps(METRIC[kind]));

/** The points of a stretch of road, in metres along it the way you drive, as places on the map. */
export function stretch(road: WholeRoad, forward: boolean, from: number, to: number): Point[] {
  const { ds, mapX, mapY } = road.line;
  const last = mapX.length - 1;
  const points: Point[] = [];
  for (let i = Math.max(0, Math.round(from / ds)); i <= Math.min(last, Math.round(to / ds)); i += 2) {
    const k = forward ? i : last - i;
    points.push({ x: mapX[k], y: mapY[k] });
  }
  return points;
}

/** One spot on a road in map units, so many metres along it the way you drive. It stops at the ends. */
export function placeAt(road: WholeRoad, forward: boolean, s: number): Point {
  const { ds, mapX, mapY } = road.line;
  const last = mapX.length - 1;
  const at = Math.max(0, Math.min(last - 0.001, s / ds));
  const [i, part] = [Math.floor(at), at % 1];
  const [a, b] = forward ? [i, i + 1] : [last - i, last - i - 1];
  return toUnits(road.places([{ x: mapX[a] + (mapX[b] - mapX[a]) * part, y: mapY[a] + (mapY[b] - mapY[a]) * part }])[0]);
}

export interface LineInfo {
  name: string;
  place: string;
  ref: string;
  kind: RoadKind;
  /** The points are metres east and north of here. */
  at: LatLon;
}

/** Builds a road from a stored line in metres, the same way a tapped one is built. */
export function roadFromLine(points: readonly Point[], { name, place, ref, kind, at }: LineInfo): WholeRoad {
  const grid = flatGrid(at);
  const line = smooth(points);
  const path = Array.from(line.mapX, (x, i) => grid.toLatLon({ x, y: line.mapY[i] }));
  const length = line.ds * (line.x.length - 1);
  const curves = rankTraps(findCurves(line), length, { usual: 18 }).map((trap): RoadCurve => {
    const [a, b] = trap.forward ? [trap.start, trap.end] : [length - trap.end, length - trap.start];
    const piece = path.slice(Math.round(a / line.ds), Math.round(b / line.ds) + 1);
    return { ...trap, at: piece[piece.length >> 1], path: piece };
  });
  return whole({ name, ref, kind, oneWay: false, at, path, curves, line, length }, place);
}
