import type { Road } from './types';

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

/**
 * The same road with a longer straight in front, for asking "what if you came at this curve from
 * further back?". The straight carries on in the direction the road starts. The hill it starts on carries on for 100 m
 * and then levels out over the next 100, because nobody knows what's there.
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
    const level = Math.max(0, Math.min(1, (back - HILL_GOES_ON) / HILL_GOES_ON));
    longer.z[i] = road.z[0] - rise * (Math.min(back, HILL_GOES_ON) + HILL_GOES_ON * (level - (level * level) / 2));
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

const HILL_GOES_ON = 100;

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
