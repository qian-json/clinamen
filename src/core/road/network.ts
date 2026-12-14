/** Joins the loose pieces in map tiles into the road you'd actually drive along. */
import { TILE_UNITS, type Point } from './geo';
import { ROAD_KINDS, type RoadLine } from './tiles';
import { turn } from './smooth';

export interface Snap {
  line: RoadLine;
  /** The closest point on the road, and the map point just before it. */
  at: Point;
  index: number;
  /** In map units. */
  distance: number;
}

/** The closest point on one line. */
function snapTo(line: RoadLine, p: Point): Snap {
  const { points } = line;
  let best: Snap = { line, at: { x: points[0], y: points[1] }, index: 0, distance: Infinity };
  for (let i = 0; i + 3 < points.length; i += 2) {
    const dx = points[i + 2] - points[i];
    const dy = points[i + 3] - points[i + 1];
    const t = Math.max(0, Math.min(1, ((p.x - points[i]) * dx + (p.y - points[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
    const at = { x: points[i] + dx * t, y: points[i + 1] + dy * t };
    const distance = Math.hypot(at.x - p.x, at.y - p.y);
    if (distance < best.distance) best = { line, at, index: i / 2, distance };
  }
  return best;
}

/** Every road within reach of a point, closest first. */
export function snapAll(lines: readonly RoadLine[], p: Point, reach: number): Snap[] {
  const near: Snap[] = [];
  for (const line of lines) {
    const snap = snapTo(line, p);
    if (snap.distance <= reach) near.push(snap);
  }
  return near.sort((a, b) => a.distance - b.distance);
}

/** True when two pieces are the same street or the same numbered road. Two nameless lanes of a kind count too. */
export function sameRoad(a: RoadLine, b: RoadLine): boolean {
  if (a === b || (a.name && a.name === b.name) || a.refs.some((ref) => b.refs.includes(ref))) return true;
  return isNameless(a) && isNameless(b) && a.kind === b.kind;
}

export const isNameless = (line: RoadLine) => !line.name && !line.refs.length;

export interface Path {
  points: Point[];
  /** The pieces it runs along, in order, and how far along each one ends, in map units. */
  pieces: { line: RoadLine; end: number }[];
  /** How long one lap is, in map units, when it comes back to where it began. */
  lap: number | null;
  /** A map square this road runs into that isn't loaded yet. Load it and join again. */
  missing: { column: number; row: number } | null;
}

/** Map points within this many units of each other are the same junction. */
const TOUCH = 3;

export class Network {
  private readonly lines: RoadLine[] = [];
  private readonly tiles = new Set<string>();
  /** Which map points sit in each small cell: pairs of line number and point number. */
  private readonly cells = new Map<number, number[]>();

  /** Every line so far. */
  get all(): readonly RoadLine[] {
    return this.lines;
  }

  has = (column: number, row: number) => this.tiles.has(`${column}/${row}`);

  add(column: number, row: number, roads: readonly RoadLine[]): void {
    if (this.has(column, row)) return;
    this.tiles.add(`${column}/${row}`);
    for (const line of roads) {
      const id = this.lines.push(line) - 1;
      for (let i = 0; i < line.points.length; i += 2) {
        const key = this.cell(line.points[i], line.points[i + 1]);
        const here = this.cells.get(key);
        if (here) here.push(id, i / 2);
        else this.cells.set(key, [id, i / 2]);
      }
    }
  }

  /**
   * Follows the road from a snapped point, the way the map drew it (1) or the other way (-1).
   *
   * It never runs into a one-way piece the wrong way. `withTraffic` says which way round that is: true for
   * the road ahead, false for the road behind you, which you walk backwards.
   */
  follow(from: Snap, way: 1 | -1, reach: number, withTraffic: boolean): Path {
    const points: Point[] = [from.at];
    const pieces: Path['pieces'] = [];
    let line = from.line;
    let next = way === 1 ? from.index + 1 : from.index;
    let step: number = way;
    let travelled = 0;
    let lap: number | null = null;
    const seen = new Set<string>();
    const result = (missing: Path['missing']): Path => {
      pieces.push({ line, end: travelled });
      return { points: points.filter((p, i) => i === 0 || i === points.length - 1 || !onEdge(p)), pieces, lap, missing };
    };
    for (;;) {
      while (next >= 0 && next < line.points.length / 2) {
        const last = points[points.length - 1];
        const p = { x: line.points[next * 2], y: line.points[next * 2 + 1] };
        travelled += Math.hypot(p.x - last.x, p.y - last.y);
        points.push(p);
        if (travelled >= reach) return result(null);
        next += step;
      }
      const end = points[points.length - 1];
      const missing = this.unloadedBeside(end);
      if (missing) return result(missing);
      const on = this.bestWayOn(points, line, step, withTraffic, seen);
      if (!on) return result(null);
      seen.add(on.key);
      pieces.push({ line, end: travelled });
      if (on.line === from.line) lap ??= travelled;
      ({ line, next, step } = on);
    }
  }

  private cell = (x: number, y: number) => Math.floor(y / 4) * 2 ** 25 + Math.floor(x / 4);

  private unloadedBeside({ x, y }: Point): Path['missing'] {
    if (!onEdge({ x, y })) return null;
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const [column, row] = [Math.floor((x + dx) / TILE_UNITS), Math.floor((y + dy) / TILE_UNITS)];
        if (!this.has(column, row)) return { column, row };
      }
    }
    return null;
  }

  /** At the end of a piece, picks the piece a driver would carry on along. */
  private bestWayOn(points: readonly Point[], line: RoadLine, step: number, withTraffic: boolean, seen: ReadonlySet<string>) {
    const end = points[points.length - 1];
    const back = lookFrom(points.length - 1, -1, (i) => points[i]);
    if (!back) return null;
    let best: { line: RoadLine; next: number; step: number; key: string } | null = null;
    let lowest = Infinity;
    for (let cx = -1; cx <= 1; cx++) {
      for (let cy = -1; cy <= 1; cy++) {
        const found = this.cells.get(this.cell(end.x + cx * 4, end.y + cy * 4)) ?? [];
        for (let k = 0; k < found.length; k += 2) {
          const other = this.lines[found[k]];
          const index = found[k + 1];
          const at = (i: number) => (i >= 0 && i < other.points.length / 2 ? { x: other.points[i * 2], y: other.points[i * 2 + 1] } : undefined);
          const here = at(index)!;
          if (Math.hypot(here.x - end.x, here.y - end.y) > TOUCH) continue;
          // The drive ends at a roundabout. Everyone slows for one, and it isn't clear which way you'd leave.
          if (other.ring) return null;
          for (const way of [1, -1]) {
            const key = `${found[k]}/${way}`;
            if ((other === line && way === -step) || seen.has(key)) continue;
            if (other.oneWay && (other.oneWay === way) !== withTraffic) continue;
            const ahead = lookFrom(index, way, at);
            if (!ahead) continue;
            const bend = (Math.abs(turn(end.x - back.x, end.y - back.y, ahead.x - here.x, ahead.y - here.y)) * 180) / Math.PI;
            const same = other === line || (!isNameless(line) && sameRoad(line, other));
            if (bend > (same ? 75 : 50)) continue;
            const stepDown = Math.abs(ROAD_KINDS.indexOf(other.kind) - ROAD_KINDS.indexOf(line.kind));
            const score = bend + (same ? 0 : 35) + stepDown * 12 + (other.link !== line.link ? 40 : 0) + (other.oneWay && !line.oneWay ? 5 : 0);
            if (score < lowest) {
              lowest = score;
              best = { line: other, next: index + way, step: way, key };
            }
          }
        }
      }
    }
    return best;
  }
}

const onEdge = ({ x, y }: Point) => x % TILE_UNITS === 0 || y % TILE_UNITS === 0;

/** A point about 4 m along from a junction, so one tiny odd segment doesn't decide the direction. */
function lookFrom(index: number, way: number, at: (i: number) => Point | undefined): Point | undefined {
  const start = at(index)!;
  let point: Point | undefined;
  for (let i = index + way; ; i += way) {
    const p = at(i);
    if (!p) return point;
    point = p;
    if (Math.hypot(p.x - start.x, p.y - start.y) > 10) return point;
  }
}
