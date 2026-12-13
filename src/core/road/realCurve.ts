/** One curve on a real road, as plain data, and how it becomes the `Road` the simulation drives on. */
import type { Road } from '../sim/types';
import { flatGrid, type LatLon, type Point } from './geo';

export interface RealCurve {
  /** Set for the built-in curves. */
  id?: string;
  name: string;
  /** Town and state, or an empty string when unknown. */
  place: string;
  /** The middle of the curve, in your lane. Missing when it came from a share link, which leaves it out on purpose. */
  at?: LatLon;
  /** The middle of your lane in metres, in the direction you drive. Starts at 0, 0, with x east and y north. */
  points: Point[];
  /** Height above the start at every point, in metres. Missing when unknown. */
  heights?: number[];
  /** Metres along the lane where the curve starts and ends. */
  start: number;
  end: number;
  radius: number;
  /** How far the curve turns, in degrees. */
  angle: number;
  left: boolean;
  /** Posted limit in m/s, when the map has one. */
  speedLimit?: number;
  /** True where people drive on the left. */
  leftHand?: boolean;
}

/** The map doesn't hold lane widths. This is the usual 12 ft. */
export const LANE = 3.6;
/** Stored points are rounded to this many metres, so a shared road is exactly the road you saw. */
export const GRAIN = 0.01;
export const HEIGHT_GRAIN = 0.1;

export const CURVE_CREDIT = { text: 'Road shape © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' } as const;

export function lengthOf(points: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return length;
}

/** Where each stored point sits on the map, or null when the curve doesn't say where it is. */
export function onMap({ at, points, start, end }: RealCurve): LatLon[] | null {
  if (!at) return null;
  let left = (start + end) / 2;
  let i = 1;
  let gap = 0;
  for (; i < points.length; i++) {
    gap = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (left <= gap || i === points.length - 1) break;
    left -= gap;
  }
  const [a, b] = [points[i - 1], points[i]];
  const middle = { x: a.x + ((b.x - a.x) * left) / gap, y: a.y + ((b.y - a.y) * left) / gap };
  const grid = flatGrid(at);
  return points.map((p) => grid.toLatLon({ x: p.x - middle.x, y: p.y - middle.y }));
}

/** The bend at each knot of the smoothest curve through some values (a natural cubic spline). */
function secondSlopes(at: Float64Array, values: Float64Array): Float64Array {
  const n = at.length;
  const second = new Float64Array(n);
  const carry = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const before = at[i] - at[i - 1];
    const after = at[i + 1] - at[i];
    const share = before / (before + after);
    const pivot = share * second[i - 1] + 2;
    second[i] = (share - 1) / pivot;
    const bend = (values[i + 1] - values[i]) / after - (values[i] - values[i - 1]) / before;
    carry[i] = ((6 * bend) / (before + after) - share * carry[i - 1]) / pivot;
  }
  second[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) second[i] = second[i] * second[i + 1] + carry[i];
  return second;
}

interface Sample {
  value: number;
  slope: number;
  second: number;
}

/** Reads a smooth curve through `values` at any position. Positions must be asked for in rising order. */
function spline(at: Float64Array, values: Float64Array): (u: number) => Sample {
  const second = secondSlopes(at, values);
  let i = 0;
  return (u) => {
    while (i < at.length - 2 && u > at[i + 1]) i++;
    const h = at[i + 1] - at[i];
    const a = (at[i + 1] - u) / h;
    const b = 1 - a;
    return {
      value: a * values[i] + b * values[i + 1] + (((a ** 3 - a) * second[i] + (b ** 3 - b) * second[i + 1]) * h * h) / 6,
      slope: (values[i + 1] - values[i]) / h + ((1 - 3 * a * a) * second[i] + (3 * b * b - 1) * second[i + 1]) * (h / 6),
      second: a * second[i] + b * second[i + 1],
    };
  };
}

/** Builds the road to drive on. `ds` is the gap between its points, in metres. */
export function toRoad(curve: RealCurve, ds = 1): Road {
  const { points } = curve;
  const count = points.length;
  const knots = new Float64Array(count);
  for (let i = 1; i < count; i++) knots[i] = knots[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const xs = Float64Array.from(points, (p) => p.x);
  const ys = Float64Array.from(points, (p) => p.y);

  // The smooth line is a hair longer than the straight gaps, so find where each even step really falls.
  const fine = Math.max(2, Math.ceil(knots[count - 1] / 0.5));
  const step = knots[count - 1] / fine;
  const travelled = new Float64Array(fine + 1);
  let [readX, readY] = [spline(knots, xs), spline(knots, ys)];
  const speedAt = (u: number) => Math.hypot(readX(u).slope, readY(u).slope);
  for (let i = 1, before = speedAt(0); i <= fine; i++) {
    const now = speedAt(i * step);
    travelled[i] = travelled[i - 1] + ((before + now) / 2) * step;
    before = now;
  }

  const n = Math.floor(travelled[fine] / ds) + 1;
  const road: Road = {
    ds, n,
    x: new Float64Array(n), y: new Float64Array(n), psi: new Float64Array(n), kappa: new Float64Array(n), z: new Float64Array(n),
    lane: LANE,
    curve: { start: curve.start, end: curve.end, radius: curve.radius, left: curve.left },
    name: curve.name,
  };
  [readX, readY] = [spline(knots, xs), spline(knots, ys)];
  const readZ = curve.heights?.length === count ? spline(knots, Float64Array.from(curve.heights)) : null;
  for (let i = 0, k = 0; i < n; i++) {
    const s = i * ds;
    while (k < fine - 1 && travelled[k + 1] < s) k++;
    const u = (k + (s - travelled[k]) / (travelled[k + 1] - travelled[k])) * step;
    const [x, y] = [readX(u), readY(u)];
    road.x[i] = x.value;
    road.y[i] = y.value;
    road.psi[i] = Math.atan2(y.slope, x.slope);
    road.kappa[i] = (x.slope * y.second - y.slope * x.second) / Math.hypot(x.slope, y.slope) ** 3;
    if (readZ) road.z[i] = readZ(u).value;
    if (i) road.psi[i] -= Math.round((road.psi[i] - road.psi[i - 1]) / (2 * Math.PI)) * 2 * Math.PI;
  }
  return road;
}
