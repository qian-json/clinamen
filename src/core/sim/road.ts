import type { Road } from './types';
import { resample, smoothLine } from './smooth';

/** Default lane width, metres. Typical for a two-lane country road. */
export const LANE = 3.6;

export interface CurveOptions {
  radius: number;
  /** How far the curve turns, degrees. */
  angleDeg: number;
  /** Straight road before the curve, metres. */
  lead: number;
  left: boolean;
  lane?: number;
  /** Straight road after the curve, metres. */
  runout?: number;
  name?: string;
}

/** A straight, then one perfect circular curve, then another straight. */
export function makeCurve(options: CurveOptions): Road {
  const { radius, lead, left, lane = LANE, runout = 60, name } = options;
  const ds = 1;
  const sign = left ? 1 : -1;
  const kappa = sign / radius;
  const arc = (radius * options.angleDeg * Math.PI) / 180;
  const end = lead + arc;
  const n = Math.ceil((end + runout) / ds) + 1;
  const road = emptyRoad(n, ds, lane);
  road.curve = { start: lead, end, radius, left };
  if (name) road.name = name;

  const endPsi = sign * (arc / radius);
  const endX = lead + radius * Math.sin(arc / radius);
  const endY = sign * radius * (1 - Math.cos(arc / radius));
  for (let i = 0; i < n; i++) {
    const s = i * ds;
    if (s < lead) {
      road.x[i] = s;
    } else if (s < end) {
      const turned = (s - lead) / radius;
      road.x[i] = lead + radius * Math.sin(turned);
      road.y[i] = sign * radius * (1 - Math.cos(turned));
      road.psi[i] = sign * turned;
      road.kappa[i] = kappa;
    } else {
      road.x[i] = endX + (s - end) * Math.cos(endPsi);
      road.y[i] = endY + (s - end) * Math.sin(endPsi);
      road.psi[i] = endPsi;
    }
  }
  return road;
}

export interface PointOptions {
  lane?: number;
  name?: string;
  /**
   * Metres to move the line to the right of the points given. Maps draw the middle of the road, and you
   * drive in one lane of it: use half a lane for right-hand traffic, minus half a lane for left-hand.
   */
  offset?: number;
}

/** A real road, from any line of points at least a few metres long. Heights are optional. */
export function roadFromPoints(points: readonly { x: number; y: number; z?: number }[], options: PointOptions = {}): Road {
  const { lane = LANE, offset = 0, name } = options;
  const ds = 1;
  const raw = resample(points, ds);
  if (raw.x.length < 8) throw new Error('A road needs points that span at least 8 metres.');
  // Map points wobble. A wobble hides easily in a gentle curve but not in a hairpin, so smooth lightly
  // first, see how tight each part is, then smooth each part to suit.
  const tightness = localBend(smoothLine(raw, () => 30), 15);
  const line = smoothLine(raw, (i) => Math.max(22, Math.min(90, 0.9 / Math.max(1e-6, tightness[Math.round(i)]))));

  if (offset !== 0) {
    const { cos, sin } = directions(line.x, line.y);
    for (let i = 0; i < line.x.length; i++) {
      line.x[i] += offset * sin[i];
      line.y[i] -= offset * cos[i];
    }
  }

  // Smoothing and shifting change the spacing a little, so space the points evenly once more.
  const even = resample(Array.from(line.x, (x, i) => ({ x, y: line.y[i], z: line.z[i] })), ds);
  const n = even.x.length;
  const road = emptyRoad(n, ds, lane);
  road.x.set(even.x);
  road.y.set(even.y);
  road.z.set(even.z);
  for (let i = 0; i < n; i++) road.z[i] -= even.z[0];
  if (name) road.name = name;

  const { cos, sin } = directions(even.x, even.y);
  road.psi[0] = Math.atan2(sin[0], cos[0]);
  for (let i = 1; i < n; i++) {
    // Add up small turns, so the angle never jumps by a full circle.
    road.psi[i] = road.psi[i - 1] + Math.asin(cos[i - 1] * sin[i] - sin[i - 1] * cos[i]);
  }
  for (let i = 1; i < n - 1; i++) road.kappa[i] = (road.psi[i + 1] - road.psi[i - 1]) / (2 * ds);
  road.kappa[0] = road.kappa[1];
  road.kappa[n - 1] = road.kappa[n - 2];

  const curves = findCurves(road);
  // The tightest curve is the one that asks for the lowest speed.
  const worst = curves.reduce<FoundCurve | null>((best, c) => (best && best.radius <= c.radius ? best : c), null);
  if (worst) road.curve = { start: worst.start, end: worst.end, radius: worst.radius, left: worst.left };
  return road;
}

export interface FoundCurve {
  start: number;
  end: number;
  /** Tightest radius that lasts for at least 40 m, or over half of a shorter curve, metres. */
  radius: number;
  left: boolean;
  /** How far the curve turns in total, degrees. */
  angleDeg: number;
}

/** Every real curve on a road, in driving order. Gentle bends over `maxRadius` don't count. */
export function findCurves(road: Road, maxRadius = 400, minAngleDeg = 8): FoundCurve[] {
  const curves: FoundCurve[] = [];
  const { kappa, n, ds } = road;
  let i = 0;
  while (i < n) {
    const sign = Math.sign(kappa[i]);
    if (Math.abs(kappa[i]) * maxRadius < 1) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && kappa[j] * sign * maxRadius >= 1) j++;

    const lasting = Math.min(40 / ds, 0.6 * (j - i));
    const peak = sustainedPeak(kappa, i, j, Math.max(1, Math.round(lasting)));
    // Smoothed roads ease into a curve. Call it started once it bends a third as hard as it ever will.
    let a = i;
    let b = j - 1;
    while (a < b && Math.abs(kappa[a]) < peak / 3) a++;
    while (b > a && Math.abs(kappa[b]) < peak / 3) b--;
    let turned = 0;
    for (let k = i; k < j; k++) turned += Math.abs(kappa[k]) * ds;
    const angleDeg = (turned * 180) / Math.PI;
    if (angleDeg >= minAngleDeg) {
      curves.push({ start: a * ds, end: Math.min((b + 1) * ds, (n - 1) * ds), radius: 1 / peak, left: sign > 0, angleDeg });
    }
    i = j;
  }
  return curves;
}

/** Size of the average bend within `reach` points on either side of each point. */
function localBend({ x, y }: { x: Float64Array; y: Float64Array }, reach: number): Float64Array {
  const { cos, sin } = directions(x, y);
  return x.map((_, i) => {
    const a = Math.max(0, i - reach);
    const b = Math.min(x.length - 1, i + reach);
    return Math.abs(Math.atan2(cos[a] * sin[b] - sin[a] * cos[b], cos[a] * cos[b] + sin[a] * sin[b])) / (b - a);
  });
}

/** Biggest average bend over any `width` points in a row between `from` and `to`. */
function sustainedPeak(kappa: Float64Array, from: number, to: number, width: number): number {
  const w = Math.min(width, to - from);
  let sum = 0;
  let best = 0;
  for (let i = from; i < to; i++) {
    sum += Math.abs(kappa[i]);
    if (i - from >= w) sum -= Math.abs(kappa[i - w]);
    if (i - from >= w - 1) best = Math.max(best, sum / w);
  }
  return best;
}

/** Unit direction of travel at each point of a line, from its neighbours. */
function directions(x: Float64Array, y: Float64Array): { cos: Float64Array; sin: Float64Array } {
  const n = x.length;
  const cos = new Float64Array(n);
  const sin = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const length = Math.hypot(x[b] - x[a], y[b] - y[a]) || 1;
    cos[i] = (x[b] - x[a]) / length;
    sin[i] = (y[b] - y[a]) / length;
  }
  return { cos, sin };
}

/**
 * The same road with a longer straight in front, for asking "what if you came at this curve from
 * further back?". The straight carries on in the direction the road starts, and up or down the same hill.
 */
export function extendBack(road: Road, metres: number): Road {
  const extra = Math.ceil(metres / road.ds);
  if (extra <= 0) return road;
  const shift = extra * road.ds;
  const longer = emptyRoad(road.n + extra, road.ds, road.lane);
  const cos = Math.cos(road.psi[0]);
  const sin = Math.sin(road.psi[0]);
  const near = Math.min(road.n - 1, Math.round(40 / road.ds));
  const rise = (road.z[near] - road.z[0]) / (near * road.ds);
  for (let i = 0; i < extra; i++) {
    const back = (extra - i) * road.ds;
    longer.x[i] = road.x[0] - back * cos;
    longer.y[i] = road.y[0] - back * sin;
    longer.z[i] = road.z[0] - back * rise;
    longer.psi[i] = road.psi[0];
  }
  longer.x.set(road.x, extra);
  longer.y.set(road.y, extra);
  longer.z.set(road.z, extra);
  longer.psi.set(road.psi, extra);
  longer.kappa.set(road.kappa, extra);
  longer.curve = { ...road.curve, start: road.curve.start + shift, end: road.curve.end + shift };
  if (road.name) longer.name = road.name;
  return longer;
}

export const roadLength = (road: Road): number => (road.n - 1) * road.ds;

function emptyRoad(n: number, ds: number, lane: number): Road {
  return {
    ds,
    n,
    x: new Float64Array(n),
    y: new Float64Array(n),
    psi: new Float64Array(n),
    kappa: new Float64Array(n),
    z: new Float64Array(n),
    lane,
    curve: { start: 0, end: 0, radius: Infinity, left: true },
  };
}
