/**
 * Turns the straight pieces of a mapped road into the smooth line a car follows.
 *
 * Averaging positions pulls curves inwards and changes their radius, so this averages directions
 * instead. Along a circle the direction turns at a steady rate, and a steady rate survives averaging,
 * so the radius does too. Before that, each straight piece is bowed out to the arc it stands for.
 *
 * A short bend is over before the averaging settles, and would come out much too gentle. So each short
 * bend is first matched with a plain arc. Only what the arc doesn't explain gets averaged.
 */
import { bends } from './curves';
import type { Point } from './geo';

export interface SmoothLine {
  ds: number;
  x: Float64Array;
  y: Float64Array;
  psi: Float64Array;
  kappa: Float64Array;
}

/** The smooth line, plus where each of its points sits on the map's own line. The two stay within a metre or two. */
export interface SmoothedRoad extends SmoothLine {
  mapX: Float64Array;
  mapY: Float64Array;
}

const STEP = 2;
/** How far to blend directions along the road: this times the square root of the local radius, in metres. */
const BLEND = 1.35;
const SHORTEST = 3.5;
const LONGEST = 25;
/** The straight this close to a curve is blended as finely as the curve, so the curve doesn't smear into it. */
const SEE_AHEAD = 30;
/** How slowly the finished line is eased back onto the map, in metres. Far longer than any bend it could spoil. */
const EASE_BACK = 100;
/** A bend shorter than this many blend lengths gets its own arc. */
const SHORT_BEND = 6;
const SHORTEST_BEND = 8;
/** Map points sit on a grid this coarse, in metres. A bend that cuts its corner by less can't be measured. */
const MAP_STEP = 0.45;
/** A bend drawn as one lone corner only says "it turns about here", so it's eased by about this much. */
const LONE_CORNER = 1;

/** Signed angle from one direction to another. */
export function turn(ax: number, ay: number, bx: number, by: number): number {
  return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
}

function withoutRepeats(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.3) out.push(p);
  }
  return out;
}

/** A point where the mapped line turns: how far along it is, and by how much it turns. */
interface Corner {
  s: number;
  turn: number;
}

/** Replaces each straight piece with a shallow arc, but only where both ends bend the same way. */
function bow(points: readonly Point[]): { bowed: Point[]; corners: Corner[] } {
  const n = points.length;
  const turns = new Float64Array(n);
  const bend = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const ax = points[i].x - points[i - 1].x;
    const ay = points[i].y - points[i - 1].y;
    const bx = points[i + 1].x - points[i].x;
    const by = points[i + 1].y - points[i].y;
    turns[i] = turn(ax, ay, bx, by);
    bend[i] = (2 * turns[i]) / (Math.hypot(ax, ay) + Math.hypot(bx, by));
  }
  const bowed: Point[] = [points[0]];
  const corners: Corner[] = [];
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(length / STEP));
    const same = bend[i] * bend[i + 1] > 0;
    const k = same ? Math.sign(bend[i]) * Math.min(Math.abs(bend[i]), Math.abs(bend[i + 1])) : 0;
    const bulge = Math.max(-0.25, Math.min(0.25, (k * length) / 8));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const side = -4 * bulge * t * (1 - t);
      const before = bowed[bowed.length - 1];
      const point = { x: a.x + dx * t - dy * side, y: a.y + dy * t + dx * side };
      s += Math.hypot(point.x - before.x, point.y - before.y);
      bowed.push(point);
    }
    corners.push({ s, turn: turns[i + 1] });
  }
  return { bowed, corners };
}

interface Arc {
  middle: number;
  length: number;
  /** Radians. Left is positive. */
  turn: number;
  /** False when the road just outside keeps turning at much the same rate, so this is a piece of a longer curve. */
  alone: boolean;
}

/**
 * The single arc that best stands for the corners between two places on the line.
 *
 * On an arc the turning is spread evenly, so its average distance from the middle is a quarter of the
 * arc's length. That average barely notices map noise. When the middle falls between two corners, the
 * piece joining them cuts inside the arc, and the square root corrects for that.
 */
function arcThrough(corners: readonly Corner[], from: number, to: number): Arc {
  const inside = corners.filter((c) => c.s >= from && c.s <= to);
  const turned = inside.reduce((sum, c) => sum + c.turn, 0);
  const middle = inside.reduce((sum, c) => sum + c.turn * c.s, 0) / turned;
  const spread = inside.reduce((sum, c) => sum + c.turn * Math.abs(c.s - middle), 0) / turned;
  const before = Math.min(...inside.map((c) => (c.s <= middle ? middle - c.s : Infinity)));
  const after = Math.min(...inside.map((c) => (c.s >= middle ? c.s - middle : Infinity)));
  const length = 2 * spread + 2 * Math.sqrt(Math.max(0, spread ** 2 - before * after));
  const cut = inside.some((c) => c.turn / turned > 0.8) ? LONE_CORNER : MAP_STEP;
  const long = Math.max(length, SHORTEST_BEND, (8 * cut) / Math.abs(turned));
  // Long gentle curves are often drawn as a few far-apart corners. Each one is not a bend of its own.
  const goesOn = corners.some((c) => {
    const share = c.turn / turned;
    return (c.s < from || c.s > to) && share > 0.25 && (2 * Math.abs(c.s - middle)) / (1 + share) < 3.5 * long;
  });
  return { middle, length: long, turn: turned, alone: !goesOn };
}

/** Evenly spaced points along a line. The spacing is adjusted a touch so the last point lands on the end. */
function evenly(points: readonly Point[], spacing: number): { ds: number; x: Float64Array; y: Float64Array } {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const steps = Math.max(1, Math.round(length / spacing));
  const ds = length / steps;
  const x = new Float64Array(steps + 1);
  const y = new Float64Array(steps + 1);
  let seg = 1;
  let before = 0;
  for (let i = 0; i <= steps; i++) {
    const s = i * ds;
    let size = Math.hypot(points[seg].x - points[seg - 1].x, points[seg].y - points[seg - 1].y);
    while (seg < points.length - 1 && before + size < s) {
      before += size;
      seg++;
      size = Math.hypot(points[seg].x - points[seg - 1].x, points[seg].y - points[seg - 1].y);
    }
    const t = size > 0 ? Math.min(1, (s - before) / size) : 0;
    x[i] = points[seg - 1].x + (points[seg].x - points[seg - 1].x) * t;
    y[i] = points[seg - 1].y + (points[seg].y - points[seg - 1].y) * t;
  }
  return { ds, x, y };
}

/** Direction and bend at every point of an evenly spaced line. */
function measure(ds: number, x: Float64Array, y: Float64Array): SmoothLine {
  const n = x.length;
  const psi = new Float64Array(n);
  const kappa = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const ax = x[i] - x[i - 1];
    const ay = y[i] - y[i - 1];
    const bx = x[i + 1] - x[i];
    const by = y[i + 1] - y[i];
    psi[i] = Math.atan2(ay + by, ax + bx);
    kappa[i] = (2 * turn(ax, ay, bx, by)) / (Math.hypot(ax, ay) + Math.hypot(bx, by));
  }
  if (n > 2) {
    kappa[0] = kappa[1];
    kappa[n - 1] = kappa[n - 2];
    psi[0] = psi[1] - kappa[0] * ds;
    psi[n - 1] = psi[n - 2] + kappa[n - 1] * ds;
  } else psi.fill(Math.atan2(y[n - 1] - y[0], x[n - 1] - x[0]));
  // Keep directions continuous, so they can be blended between points.
  for (let i = 1; i < n; i++) psi[i] -= Math.round((psi[i] - psi[i - 1]) / (2 * Math.PI)) * 2 * Math.PI;
  return { ds, x, y, psi, kappa };
}

/** Average over a window of `reach` points each way. */
function average(values: Float64Array, reach: number): Float64Array {
  const n = values.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + values[i];
  return values.map((_, i) => {
    const a = Math.max(0, i - reach);
    const b = Math.min(n, i + reach + 1);
    return (sum[b] - sum[a]) / (b - a);
  });
}

/** The largest value within `reach` points each way. */
function tightestNearby(values: Float64Array, reach: number): Float64Array {
  // A sliding window that keeps only the points that could still be the largest, so each point is looked at twice at most.
  const n = values.length, out = new Float64Array(n), keep = new Int32Array(n);
  let [head, tail, next] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (; next < n && next <= i + reach; next++) {
      while (tail > head && values[keep[tail - 1]] <= values[next]) tail--;
      keep[tail++] = next;
    }
    while (keep[head] < i - reach) head++;
    out[i] = values[keep[head]];
  }
  return out;
}

/** Bell-shaped average whose width, in points, can change along the line. A steady slope passes through untouched. */
function blend(values: Float64Array, width: (i: number) => number): Float64Array {
  const n = values.length;
  // Past the ends, carry on as if the line were mirrored through its last point.
  const at = (i: number) => {
    if (i < 0) return 2 * values[0] - values[Math.min(n - 1, -i)];
    if (i >= n) return 2 * values[n - 1] - values[Math.max(0, 2 * n - 2 - i)];
    return values[i];
  };
  // Many points share a width, so each bell is worked out once.
  const bells = new Map<number, { g: Float64Array; weight: number }>();
  const bellOf = (w: number) => {
    let bell = bells.get(w);
    if (!bell) {
      const reach = Math.ceil(3 * w), g = new Float64Array(2 * reach + 1);
      let weight = 0;
      for (let k = -reach; k <= reach; k++) weight += g[k + reach] = Math.exp((-k * k) / (2 * w * w));
      bells.set(w, (bell = { g, weight }));
    }
    return bell;
  };
  return values.map((_, i) => {
    const { g, weight } = bellOf(width(i)), reach = (g.length - 1) / 2;
    let total = 0;
    if (i >= reach && i + reach < n) for (let k = 0; k < g.length; k++) total += g[k] * values[i - reach + k];
    else for (let k = 0; k < g.length; k++) total += g[k] * at(i - reach + k);
    return total / weight;
  });
}

/** Moves and turns a line, without bending it, so it lies as close as it can to another one. */
function settleOnto(x: Float64Array, y: Float64Array, ontoX: Float64Array, ontoY: Float64Array): Point[] {
  const n = x.length;
  const mean = (v: Float64Array) => v.reduce((sum, value) => sum + value, 0) / n;
  const [mx, my, ox, oy] = [mean(x), mean(y), mean(ontoX), mean(ontoY)];
  let along = 0;
  let across = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by] = [x[i] - mx, y[i] - my, ontoX[i] - ox, ontoY[i] - oy];
    along += ax * bx + ay * by;
    across += ax * by - ay * bx;
  }
  const size = Math.hypot(along, across) || 1;
  const [cos, sin] = [along / size, across / size];
  return Array.from(x, (px, i) => ({
    x: ox + (px - mx) * cos - (y[i] - my) * sin,
    y: oy + (px - mx) * sin + (y[i] - my) * cos,
  }));
}

/** Smooths a mapped road. Points are in metres. The result has a point about every 2 m. */
export function smooth(points: readonly Point[]): SmoothedRoad {
  const clean = withoutRepeats(points);
  if (clean.length < 2) throw new Error('A road needs at least two different points.');
  const { bowed, corners } = bow(clean);
  const { ds, x: mapX, y: mapY } = evenly(bowed, STEP);
  const rough = measure(ds, mapX, mapY);
  const n = mapX.length;
  if (n < 5) return { ...rough, mapX, mapY };

  // Learn roughly how tight each part is, then blend over a length that suits it.
  const first = blend(rough.psi, () => 10 / ds);
  const bend = first.map((_, i) => (first[Math.min(n - 1, i + 1)] - first[Math.max(0, i - 1)]) / (2 * ds));
  const tight = tightestNearby(average(bend.map(Math.abs), Math.round(10 / ds)), Math.round(SEE_AHEAD / ds));

  const arcs = new Float64Array(n);
  for (const [from, to] of bends(bend, ds)) {
    const { middle, length, turn: turned, alone } = arcThrough(corners, from * ds, to * ds);
    const short = length < SHORT_BEND * BLEND * Math.sqrt(length / Math.abs(turned));
    if (!short || !alone) continue;
    for (let i = 0; i < n; i++) arcs[i] += turned * Math.max(0, Math.min(1, (i * ds - middle) / length + 0.5));
  }
  const rest = rough.psi.map((angle, i) => angle - arcs[i]);
  const psi = blend(rest, (i) => Math.min(LONGEST, Math.max(SHORTEST, BLEND / Math.sqrt(Math.max(tight[i], 1e-5)))) / ds).map((angle, i) => angle + arcs[i]);

  // Walk along the blended directions to get the line back.
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const heading = (psi[i - 1] + psi[i]) / 2;
    x[i] = x[i - 1] + ds * Math.cos(heading);
    y[i] = y[i - 1] + ds * Math.sin(heading);
  }
  const path = settleOnto(x, y, mapX, mapY);
  // Small errors in direction add up over a long road, so ease the line back onto the map.
  const pull = (map: Float64Array, line: (p: Point) => number) => {
    const back = blend(map.map((m, i) => m - line(path[i])), () => EASE_BACK / ds);
    return back.map((b, i) => line(path[i]) + b);
  };
  return { ...measure(ds, pull(mapX, (p) => p.x), pull(mapY, (p) => p.y)), mapX, mapY };
}
