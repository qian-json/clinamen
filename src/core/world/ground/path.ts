import { nearestOf, type Nearest } from '../../nearest';
import type { Road } from '../../sim/types';
import { edgesAt, usualEdges } from './edges';

/**
 * The road as the world needs it: one point per metre, and carried on in a straight line past both
 * ends so it never just stops. `s` here is the same distance along the road as in the simulation.
 */
export interface Path {
  count: number;
  /** Distance along the road of the first point. Negative, because of the part added before the start. */
  first: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  psi: Float32Array;
  kappa: Float32Array;
  /**
   * Edges of the paved surface where the road has its usual width, measured sideways from the lane centre. The other lane
   * lies on the far side. Tight bends are wider: `edgeAt` says where the edge really is.
   */
  right: number;
  left: number;
  /** The farther of the two. */
  wide: number;
  /** True where people drive on the left, so the other lane is on your right. */
  leftHand: boolean;
  lane: number;
  /** The real edges and width of your lane for every point. Null when the road has its usual width all the way. */
  wider: { right: Float64Array; left: Float64Array; lane: Float64Array } | null;
  curve: Road['curve'];
  bends: Bend[];
  /** Length of the real road, without the added ends. */
  length: number;
}

/** A stretch that turns hard enough to slide off, with the side a car goes off on and how far it gets. */
export interface Bend {
  from: number;
  to: number;
  /** 1 is left, -1 is right. */
  side: number;
  /** Metres past the paved edge that cars doing 60 mph on ice still reach. Anything solid stands behind this. */
  reach: number;
}

const RUN_ON = 420;

export function makePath(road: Road, leftHand = false): Path {
  const length = (road.n - 1) * road.ds;
  const count = Math.round(length + 2 * RUN_ON) + 1, { right, left } = usualEdges(road.lane, leftHand);
  const p: Path = {
    count, first: -RUN_ON, length, lane: road.lane, curve: road.curve, bends: [],
    x: new Float32Array(count), y: new Float32Array(count), z: new Float32Array(count),
    psi: new Float32Array(count), kappa: new Float32Array(count),
    right, left, wide: Math.max(left, -right), leftHand, wider: null,
  };
  const wider = { right: new Float64Array(count), left: new Float64Array(count), lane: new Float64Array(count) };
  for (let i = 0; i < count; i++) {
    const s = p.first + i;
    const at = Math.min(Math.max(s, 0), length) / road.ds;
    const a = Math.min(Math.floor(at), road.n - 2), f = at - a;
    const over = s < 0 ? s : Math.max(0, s - length);
    const psi = road.psi[a] + Math.atan2(Math.sin(road.psi[a + 1] - road.psi[a]), Math.cos(road.psi[a + 1] - road.psi[a])) * f;
    p.psi[i] = psi;
    p.x[i] = road.x[a] + (road.x[a + 1] - road.x[a]) * f + Math.cos(psi) * over;
    p.y[i] = road.y[a] + (road.y[a + 1] - road.y[a]) * f + Math.sin(psi) * over;
    p.z[i] = road.z[a] + (road.z[a + 1] - road.z[a]) * f;
    const edges = edgesAt(road, leftHand, s);
    [wider.right[i], wider.left[i], wider.lane[i]] = [edges.right, edges.left, edges.lane];
    p.kappa[i] = over ? 0 : road.kappa[a] + (road.kappa[a + 1] - road.kappa[a]) * f;
  }
  if (wider.lane.some((lane) => lane > road.lane)) p.wider = wider;
  p.bends = findBends(p);
  return p;
}

/** A number kept for every metre, at any distance along the road. */
function between(p: Path, values: Float64Array, s: number): number {
  const at = Math.min(Math.max(s - p.first, 0), p.count - 1.001), i = Math.floor(at);
  return values[i] + (values[i + 1] - values[i]) * (at - i);
}

/** Where the paving ends, in metres left of the middle of your lane. `side` below 0 is the right edge, else the left. */
export const edgeAt = (p: Path, s: number, side: number): number =>
  p.wider ? between(p, side < 0 ? p.wider.right : p.wider.left, s) : side < 0 ? p.right : p.left;

/** The farther of the two edges. */
export const wideAt = (p: Path, s: number): number => (p.wider ? Math.max(edgeAt(p, s, 1), -edgeAt(p, s, -1)) : p.wide);

/** Metres past the paved edge. Negative on the road. */
export const pastEdge = (p: Path, s: number, n: number) => (n < 0 ? edgeAt(p, s, -1) - n : n - edgeAt(p, s, 1));

/**
 * Sideways places on the road that keep their size when it gets wider: a strip with the line in it at both edges and
 * in the middle. What's added goes between them, where the wheels run. Going towards the other lane, from the edge on your side.
 */
const stops = (near: number, half: number, far: number) => [-near, -half + 0.3, half - 0.25, half + 0.25, far - 0.85, far];

/** Moves a place between the edges from one width of road to another. */
function moved(n: number, from: number[], to: number[]): number {
  let k = 0;
  while (k < from.length - 2 && n > from[k + 1]) k++;
  return to[k] + ((n - from[k]) * (to[k + 1] - to[k])) / (from[k + 1] - from[k]);
}

const usualStops = (p: Path) => stops(Math.min(p.left, -p.right), p.lane / 2, p.wide);
function realStops(p: Path, s: number): number[] {
  const [right, left] = [-edgeAt(p, s, -1), edgeAt(p, s, 1)];
  return stops(p.leftHand ? left : right, between(p, p.wider!.lane, s) / 2, p.leftHand ? right : left);
}

/**
 * The place on a road of the usual width that looks the same as this one. Everything that draws the road thinks of it
 * as having its usual width, and follows a wider one through this.
 */
export function asUsual(p: Path, s: number, n: number): number {
  if (!p.wider) return n;
  const past = pastEdge(p, s, n), hand = p.leftHand ? -1 : 1;
  return past >= 0 ? (n < 0 ? p.right - past : p.left + past) : hand * moved(n * hand, realStops(p, s), usualStops(p));
}

/** Places across the road that its surface needs a point at, from right to left, so lines stay as wide as they are. */
export function acrossRoad(p: Path, s: number): number[] {
  const inner = (p.wider ? realStops(p, s) : usualStops(p)).slice(1, -1);
  return p.leftHand ? inner.reverse().map((n) => -n) : inner;
}

function findBends(p: Path): Bend[] {
  const bends: Bend[] = [];
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.kappa[i]) < 1 / 210) continue;
    const side = p.kappa[i] > 0 ? -1 : 1, from = p.first + i;
    let tightest = 0;
    for (; i < p.count && p.kappa[i] * -side > 1 / 230; i++) tightest = Math.max(tightest, Math.abs(p.kappa[i]));
    const to = p.first + i;
    // Fitted to simulated crashes on curves from 30 to 200 m: the tighter the curve, the straighter off they go.
    if (to - from >= 12) bends.push({ from, to, side, reach: 2.8 + 66 * Math.sqrt(tightest) });
  }
  return bends;
}

/** How far past the edge a car may slide here, or 0 where nobody leaves the road. */
export function slideRoom(p: Path, s: number, side: number): number {
  let room = 0;
  for (const b of p.bends) if (b.side === side && s > b.from - 16 && s < b.to + 24) room = Math.max(room, b.reach);
  return room;
}

/** Direction of the road at a distance along it. */
export function headingAt(p: Path, s: number): number {
  const at = Math.min(Math.max(s - p.first, 0), p.count - 1.001), i = Math.floor(at), turn = p.psi[i + 1] - p.psi[i];
  // The short way round, where the numbers jump from half a turn to minus half a turn.
  return p.psi[i] + Math.atan2(Math.sin(turn), Math.cos(turn)) * (at - i);
}

/** Where a spot on the car is along and across the road, for a car at `s`, `n` pointing along `psi`. */
export function besideCar(p: Path, car: { s: number; n: number; psi: number }, ahead: number, left: number, out: { s: number; n: number }) {
  const turned = car.psi - headingAt(p, car.s), c = Math.cos(turned), q = Math.sin(turned);
  out.s = car.s + ahead * c - left * q;
  out.n = car.n + ahead * q + left * c;
  return out;
}

/** Where a point sits relative to the road. Reused between calls, so copy what you keep. */
export interface Spot { s: number; n: number; dist: number }

const COARSE = 8;

/** Every `COARSE`th point of a road, filed so a spot far from `near` doesn't have to look at all of them. */
const coarse = new WeakMap<Path, Nearest>();

/** Nearest place on the road. Give `near` (a distance along the road) when you roughly know it: much faster. */
export function locate(p: Path, x: number, y: number, out: Spot, near?: number): Spot {
  let best = 0, bestD = Infinity;
  const step = near === undefined ? COARSE : 4;
  if (near === undefined) {
    let nearest = coarse.get(p);
    if (!nearest) coarse.set(p, (nearest = nearestOf(p.x, p.y, p.count, COARSE)));
    ({ i: best, d2: bestD } = nearest(x, y));
  }
  else {
    const from = Math.max(0, Math.floor(near - p.first - 24)), to = Math.min(p.count - 1, from + 48);
    for (let i = from; i <= to; i += step) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  for (let i = Math.max(0, best - step), end = Math.min(p.count - 1, best + step); i <= end; i++) {
    const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  const c = Math.cos(p.psi[best]), q = Math.sin(p.psi[best]);
  const dx = x - p.x[best], dy = y - p.y[best];
  const n = dy * c - dx * q;
  // Along a curve the spacing between points shrinks or grows with the sideways offset.
  const along = (dx * c + dy * q) / Math.max(0.2, 1 - n * p.kappa[best]);
  out.s = p.first + best + Math.min(1, Math.max(-1, along));
  out.n = n;
  out.dist = Math.sqrt(bestD);
  return out;
}

/** World position of a spot given by distance along the road and sideways offset. */
export function pointAt(p: Path, s: number, n: number, out: { x: number; y: number; psi: number }) {
  const at = Math.min(Math.max(s - p.first, 0), p.count - 1.001);
  const i = Math.floor(at), f = at - i;
  const psi = headingAt(p, s);
  out.x = p.x[i] + (p.x[i + 1] - p.x[i]) * f - Math.sin(psi) * n;
  out.y = p.y[i] + (p.y[i + 1] - p.y[i]) * f + Math.cos(psi) * n;
  out.psi = psi;
  return out;
}

export function roadHeight(p: Path, s: number): number {
  const at = Math.min(Math.max(s - p.first, 0), p.count - 1.001);
  const i = Math.floor(at);
  return p.z[i] + (p.z[i + 1] - p.z[i]) * (at - i);
}
