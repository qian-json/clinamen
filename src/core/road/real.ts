/**
 * Is it a curve in the road, or only a bend in the map's line? A map has lots of places where its line turns and no driver
 * would call it a curve: the ring of a roundabout, the spot where one line becomes the two sides of a divided road, a turn
 * at a junction, a U-turn, a kink between two points. They look like the worst curves of all, so they have to go.
 */
import type { Curve } from './curves';
import type { Point } from './geo';
import { turn } from './smooth';

/** Shorter than the length, in metres, with less of a turn than the angle, in degrees, is a kink in the drawing. */
const KINKS = [{ length: 22, angle: 45 }, { length: 30, angle: 30 }, { length: 40, angle: 24 }] as const;
/** Tighter than this in metres, while turning about a quarter, is a street corner. Mountain hairpins turn farther. */
const CORNER = { radius: 16, angle: 115 } as const;
/** On one side of a divided road, or on a one-way street, this tight and this far round is a place to turn back. */
const TURNAROUND = { radius: 26, angle: 115 } as const;

/** Judged by its size alone. */
export function isCurve({ start, end, radius, angle }: Pick<Curve, 'start' | 'end' | 'radius' | 'angle'>): boolean {
  if (KINKS.some((kink) => end - start < kink.length && angle < kink.angle)) return false;
  return radius >= CORNER.radius || angle > CORNER.angle;
}

/**
 * Bends as tight as a street corner that are real all the same. Either a few of them in a row, one way and the other, like
 * Lombard Street's, or a road that turns right back on itself, like the top of the Stelvio. The gap is in metres.
 */
const WINDING = { radius: 27, angle: 35, gap: 45, least: 4 } as const;
const HAIRPIN = { angle: 140, clear: 15 } as const;

/** The stretches of the road, in metres along, where tight bends count. No other road may join or leave in between, or it's corners after all. */
export function windings(curves: readonly Curve[], near: Surroundings): [number, number][] {
  const found: [number, number][] = [];
  const close = (row: readonly Curve[]) => {
    if (row.length >= WINDING.least && !joined(near, row[0].end, row[row.length - 1].start)) found.push([row[0].start, row[row.length - 1].end]);
  };
  let row: Curve[] = [];
  for (const curve of curves) {
    const last = row[row.length - 1];
    if (curve.radius < WINDING.radius && curve.angle > WINDING.angle) {
      if (last && (curve.start - last.end > WINDING.gap || curve.left === last.left)) {
        close(row);
        row = [];
      }
      row.push(curve);
    } else {
      close(row);
      row = [];
    }
    const { start, end, angle, radius } = curve;
    const oneWay = near.oneWay.some(([a, b]) => a <= end && b >= start);
    if (radius < CORNER.radius && angle > HAIRPIN.angle && !oneWay && !joined(near, start - HAIRPIN.clear, end + HAIRPIN.clear)) found.push([start, end]);
  }
  close(row);
  return found;
}

/** Any road around there, in the same metres. */
export interface Neighbour {
  points: readonly Point[];
  oneWay: boolean;
  /** A smaller kind of road than the one that's driven. */
  lesser: boolean;
}

export interface Surroundings {
  /** The road that's driven: points along it, and how far along each one is. */
  path: readonly Point[];
  along: readonly number[];
  /** Where one line becomes two sides of a divided road, or the other way round, in metres along. */
  splits: readonly number[];
  /** Stretches that only run one way. */
  oneWay: readonly (readonly [number, number])[];
  /** Everything that touches or comes close, the driven one too. No driveways. */
  roads: readonly Neighbour[];
}

/** A split pushes both lines aside within this many metres, by less than this many degrees. */
const SPLIT = { near: 45, angle: 50 } as const;
/**
 * A turn at a junction is tighter than this, in metres, and the other road goes on within this many degrees of straight.
 * A big road that bends where a small one goes straight on is a real curve, and a good one to know, unless it's really tight.
 */
const TURNOFF = { radius: 60, small: 24, straight: 32 } as const;
/** Bending this tightly, in metres, right where a road at least as big crosses is turning at a junction too. */
const CROSSING = 45;
/**
 * Where one-way roads meet, the short bends between them belong to the junction: slip roads, and squares you drive around.
 * Up to the first radius, in metres, one meeting is enough, and up to the second there's one at either end, this close.
 */
const ONE_WAY = { tight: 50, wide: 75, near: 25 } as const;
/** Roundabouts up to this radius, in metres. Their way in and out bends too, this far around them. */
const RING = { most: 60, around: 45 } as const;
const DEGREES = 180 / Math.PI;

/** Judged by what's around it. `curve` is in metres along the path, as the path runs. */
export function isRealCurve(curve: Pick<Curve, 'start' | 'end' | 'radius' | 'angle'>, near: Surroundings): boolean {
  const { start, end, radius, angle } = curve;
  const middle = (start + end) / 2;
  if (angle < SPLIT.angle && near.splits.some((s) => s > start - SPLIT.near && s < end + SPLIT.near)) return false;
  if (radius < TURNAROUND.radius && angle > TURNAROUND.angle && near.oneWay.some(([a, b]) => a <= middle && b >= middle)) return false;
  if (radius < TURNOFF.radius && turnsOff(curve, near)) return false;
  if (radius < ONE_WAY.wide && near.oneWay.some(([a, b]) => a <= middle && b >= middle)) {
    const [first, last] = [meets(near, start), meets(near, end)];
    if ((first && last) || (radius < ONE_WAY.tight && (first || last))) return false;
  }
  return !rings(near, start - RING.around, end + RING.around);
}

/** How far either side of a split the line may be drawn aside, in metres, how far aside, and how much the road may turn there itself, in degrees. */
const ASIDE = { near: 45, most: 7, turn: 12 } as const;

/**
 * Where a straight road splits into its two sides, the map's line steps aside all at once and real traffic doesn't. This
 * draws it straight through, so nobody brakes for a bend that isn't there. A split in a curve is left as it is.
 */
export function ironed(path: readonly Point[], along: readonly number[], splits: readonly number[]): Point[] {
  let [points, at] = [[...path], [...along]];
  for (const s of splits) {
    const on = { path: points, along: at };
    const [from, to] = [Math.max(0, s - ASIDE.near), Math.min(at[at.length - 1], s + ASIDE.near)];
    if (s - from < 15 || to - s < 15) continue;
    const [a, b] = [spot(on, from), spot(on, to)];
    const [before, after] = [spot(on, from - 15), spot(on, to + 15)];
    const chord = [b.x - a.x, b.y - a.y] as const;
    const bends = [turn(a.x - before.x, a.y - before.y, ...chord), turn(...chord, after.x - b.x, after.y - b.y)];
    if (from > 15 && Math.abs(bends[0]) * DEGREES > ASIDE.turn || Math.abs(bends[0] + bends[1]) * DEGREES > ASIDE.turn) continue;
    const inside = points.filter((_, i) => at[i] > from && at[i] < to);
    if (!inside.length || inside.some((p) => offLine(p, a, b) > ASIDE.most)) continue;
    const keep = (i: number) => at[i] <= from || at[i] >= to;
    const first = at.findIndex((one) => one > from);
    points = points.filter((_, i) => keep(i));
    points.splice(first, 0, a, b);
    at = at.filter((_, i) => keep(i));
    at.splice(first, 0, from, to);
  }
  return points;
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function spot({ path, along }: Pick<Surroundings, 'path' | 'along'>, s: number): Point {
  let i = 1;
  while (i < along.length - 1 && along[i] < s) i++;
  const t = Math.max(0, Math.min(1, (s - along[i - 1]) / (along[i] - along[i - 1] || 1)));
  return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t };
}

/** Does any other road join, cross or leave between these two spots? */
function joined(near: Surroundings, from: number, to: number): boolean {
  const here = near.path.filter((_, i) => near.along[i] > from && near.along[i] < to);
  return near.roads.some(({ points }) => points.some((p, i) => here.some((q) => apart(p, q) < 2) && [-1, 1].some((way) => {
    const next = reach(points, i, way);
    return next && !onPath(near, next, from - 60, to + 60);
  })));
}

/** Does another road, at least as big, join or leave close to this spot? */
function meets(near: Surroundings, s: number): boolean {
  const here = near.path.filter((_, i) => Math.abs(near.along[i] - s) < ONE_WAY.near);
  return near.roads.some(({ points, lesser }) => !lesser && points.some((p, i) => here.some((q) => apart(p, q) < 2) && [-1, 1].some((way) => {
    const next = reach(points, i, way);
    return next && !onPath(near, next, s - 60, s + 60);
  })));
}

/** At a junction in the curve, does some other road carry straight on where this one turns? */
function turnsOff({ start, end, radius }: Pick<Curve, 'start' | 'end' | 'radius'>, near: Surroundings): boolean {
  const [before, first, last, after] = [start - 14, start - 2, end + 2, end + 14].map((s) => spot(near, s));
  const [inX, inY, outX, outY] = [first.x - before.x, first.y - before.y, after.x - last.x, after.y - last.y];
  const here = near.path.filter((_, i) => near.along[i] > start - 10 && near.along[i] < end + 10);
  if (radius < CROSSING) {
    let crossing = 0;
    for (const { points, lesser } of near.roads) {
      if (lesser) continue;
      points.forEach((p, i) => {
        if (!here.some((q) => apart(p, q) < 2)) return;
        for (const way of [-1, 1]) {
          const next = reach(points, i, way);
          if (next && !onPath(near, next, start - 45, end + 45)) crossing++;
        }
      });
    }
    if (crossing > 1) return true;
  }
  return near.roads.some(({ points, lesser }) => (!lesser || radius < TURNOFF.small) && points.some((p, i) => {
    if (!here.some((q) => apart(p, q) < 2)) return false;
    return [-1, 1].some((way) => {
      const next = reach(points, i, way);
      if (!next || onPath(near, next, start - 45, end + 45)) return false;
      const [x, y] = [next.x - p.x, next.y - p.y];
      // Straight on from the way in, or straight into the way out.
      return Math.min(Math.abs(turn(inX, inY, x, y)), Math.abs(turn(outX, outY, -x, -y))) * DEGREES < TURNOFF.straight;
    });
  }));
}

const onPath = (near: Surroundings, p: Point, from: number, to: number) =>
  near.path.some((q, i) => i > 0 && near.along[i] > from && near.along[i - 1] < to && offLine(p, near.path[i - 1], q) < 3);

function offLine(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

/** A point some 20 m along a line, or its end. Nothing when it's only a stub. */
function reach(points: readonly Point[], from: number, way: number): Point | null {
  for (let i = from + way; i >= 0 && i < points.length; i += way) if (apart(points[i], points[from]) > 20 || ((i === 0 || i === points.length - 1) && apart(points[i], points[from]) > 9)) return points[i];
  return null;
}

/** Is there a small ring of one-way road along this stretch? It may be drawn in any number of pieces. */
function rings(near: Surroundings, from: number, to: number): boolean {
  const [a, b] = [spot(near, from), spot(near, to)];
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const wide = (to - from) / 2 + RING.most;
  const pieces = near.roads.filter(({ oneWay }) => oneWay).map(({ points }) => points);
  for (const points of pieces) {
    for (let i = 1; i < points.length - 1; i++) {
      if (apart(points[i], middle) > wide) continue;
      const centre = centreOf(points[i - 1], points[i], points[i + 1]);
      if (!centre || centre.radius > RING.most || centre.radius < 4 || apart(centre, middle) > wide) continue;
      if (goesRound(pieces, centre)) return true;
    }
  }
  return false;
}

/** The circle through three points, or null when they're as good as in a line. */
function centreOf(a: Point, b: Point, c: Point): (Point & { radius: number }) | null {
  const twice = 2 * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  if (Math.abs(twice) < 1) return null;
  const [p, q] = [(b.x - a.x) * (b.x + a.x) + (b.y - a.y) * (b.y + a.y), (c.x - a.x) * (c.x + a.x) + (c.y - a.y) * (c.y + a.y)];
  const centre = { x: (p * (c.y - a.y) - q * (b.y - a.y)) / twice, y: (q * (b.x - a.x) - p * (c.x - a.x)) / twice };
  return { ...centre, radius: apart(centre, a) };
}

/** Looks all the way round for one-way road at about that distance. */
function goesRound(pieces: readonly (readonly Point[])[], { x, y, radius }: Point & { radius: number }): boolean {
  const seen = new Set<number>();
  for (const points of pieces) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const steps = Math.ceil(apart(a, b) / 3);
      if (Math.min(apart(a, { x, y }), apart(b, { x, y })) > radius * 2 + 30) continue;
      for (let k = 0; k <= steps; k++) {
        const [px, py] = [a.x + ((b.x - a.x) * k) / steps - x, a.y + ((b.y - a.y) * k) / steps - y];
        const off = Math.hypot(px, py) / radius;
        if (off > 0.8 && off < 1.2) seen.add(Math.floor((Math.atan2(py, px) / Math.PI + 1) * 8));
      }
    }
  }
  return seen.size >= 14;
}
