/** A whole road and its curves in the order you meet them, and which of them ice turns into a trap. */
import { findCurves, iceLimit, rankTraps } from '../../../core/road/curves';
import { flatGrid, type LatLon, type Point } from '../../../core/road/geo';
import type { PickedRoad, RoadCurve } from '../../../core/road/pick';
import { smooth } from '../../../core/road/smooth';
import type { RoadKind } from '../../../core/road/tiles';
import { REACTION, worseThan } from '../sign/margin';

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

/** One curve as you meet it driving one way, at one speed, on one kind of ice. */
export interface Meeting {
  road: WholeRoad;
  curve: RoadCurve;
  /** Place in the list it came in, from 1. */
  number: number;
  /** Metres from where this drive starts. */
  at: number;
  /** Speed on the way in, m/s. Lower than asked for when an earlier curve has just slowed you down. */
  arrival: number;
  /** Speed to be down to, m/s, by hand formula. */
  limit: number;
  /** Metres before the curve where the sign would stand, with the same room to react as a curve's own page gives. 0 when it holds at that speed. */
  need: number;
  /** How much more road that is than an ordinary dry day asks for. */
  extra: number;
}

/** How fast people drive each kind of road, in m/s. A rule of thumb, for a town's list: nobody does 45 down a side street. */
export const PACE: Partial<Record<RoadKind, number>> = { motorway: 29, trunk: 24, primary: 21, secondary: 20, tertiary: 18, minor: 14 };

const GRAVITY = 9.81;
/** Everyday driving: about a quarter of a g in a bend, easy braking, and getting back up to speed. */
const DRY_CORNER = 0.25 * GRAVITY;
const DRY_BRAKE = 2;
const PICK_UP = 1.2;
/** Less braking than this, in metres, is a touch of the pedal. It isn't worth a sign. */
const TOUCH = 8;

/** The road as it's driven: `forward` is the way its points run. */
export function meetings(road: WholeRoad, forward: boolean, speed: number, grip: number): Meeting[] {
  const inOrder = road.curves.filter((curve) => curve.forward === forward).sort((a, b) => a.start - b.start);
  let [end, left] = [-Infinity, speed];
  return inOrder.map((curve, i) => {
    const arrival = Math.min(speed, Math.sqrt(left ** 2 + 2 * PICK_UP * Math.max(0, curve.start - end)));
    const worse = worseThan(grip);
    const limit = iceLimit(curve, worse);
    const habit = Math.min(arrival, Math.sqrt(DRY_CORNER * curve.radius));
    const braking = (arrival ** 2 - iceLimit(curve, grip) ** 2) / (2 * grip * GRAVITY);
    const need = braking < TOUCH ? 0 : (arrival ** 2 - limit ** 2) / (2 * worse * GRAVITY) + REACTION * arrival;
    const extra = need - (arrival ** 2 - habit ** 2) / (2 * DRY_BRAKE);
    [end, left] = [curve.end, habit];
    return { road, curve, number: i + 1, at: curve.start, arrival, limit, need, extra: Math.max(0, extra) };
  });
}

/** The curve that asks for the most road nobody would think of. Null when every curve holds. */
export function worst(list: readonly Meeting[]): Meeting | null {
  return list.reduce<Meeting | null>((most, m) => (m.need > 0 && (!most || m.extra > most.extra) ? m : most), null);
}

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
