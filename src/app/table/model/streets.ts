/** The side streets around a road, tidied up for a toy: only the ones somebody would miss, and each of them once. */
import type { Road } from '../../../core/sim';
import { beside } from './cut';

export interface Point {
  x: number;
  y: number;
}

/** A street as the map has it. `width` is from kerb to kerb, in metres. */
export interface Street {
  line: readonly Point[];
  width: number;
}

/** `half` is half its width at every point. It narrows to nothing where the map stops knowing it. */
export interface SideStreet {
  line: readonly (Point & { half: number })[];
}

/** Metres: a street that runs along the road closer than this is part of it, and one shorter than this is a driveway. */
const ALONG = 24;
const SHORT = 60;
/** Car parks and back lanes are this narrow. Only the long ones are worth having. */
const LANE = { width: 5, short: 130 } as const;
/** Motorways come as many lines: two ways, frontage roads, ramps. They're this wide, and short bits of one are ramps. */
const FAST = { width: 10, short: 420 } as const;
/** Two streets side by side closer than this are drawn as one, in metres. Big roads swallow more. */
const TOGETHER = { street: 26, big: 48 } as const;
const BIG = 8.5;
/** Streets pointing within this of each other run side by side. The cosine of 25 degrees. */
const SAME_WAY = 0.906;
/** Metres over which an open end narrows, and how close something has to be for an end to count as joined. */
const NARROW = 30;
const JOINED = 14;

interface Piece {
  line: Point[];
  width: number;
}

/** All in the metres of `road`, the one they lie beside. */
export function tidyStreets(road: Road, streets: readonly Street[]): SideStreet[] {
  const pieces = merge(streets.flatMap(({ line, width }) => offRoad(road, line).map((piece) => ({ line: piece, width }))));
  const joined = (p: Point, mine: Piece) =>
    Math.abs(beside({ road }, p.x, p.y).n) < JOINED || pieces.some((piece) => piece !== mine && piece.line.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < JOINED));
  return pieces.flatMap((piece) => {
    const { line, width } = piece;
    const [first, last] = [joined(line[0], piece), joined(line.at(-1)!, piece)];
    const along = lengths(line);
    const all = along.at(-1)!;
    // Open at both ends, a short one would only be a smudge.
    if (!first && !last && all < NARROW * 5) return [];
    return { line: line.map((p, i) => ({ ...p, half: (width / 2) * Math.min(1, first ? 1 : along[i] / NARROW, last ? 1 : (all - along[i]) / NARROW) })) };
  });
}

/** How far along a line each of its points is. */
export function lengths(line: readonly Point[]): number[] {
  let far = 0;
  return line.map((p, i) => (far += i ? Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0));
}

/** Which way a line runs at one of its points. */
export function wayAt(line: readonly Point[], i: number): Point {
  const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
  const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
}

/**
 * A line without the stretches that belong to another one. `taken` gives the nearest spot on that other line, or null where
 * this one is on its own. What's left is joined to that spot, so no street stops just short of where it led.
 */
function split(line: readonly Point[], taken: (p: Point, i: number) => Point | null): Point[][] {
  const parts: Point[][] = [];
  let part: Point[] = [];
  let before: Point | null = null;
  line.forEach((p, i) => {
    const other = taken(p, i);
    if (other) {
      if (part.length > 2) parts.push([...part, other]);
      part = [];
    } else {
      if (!part.length && before) part.push(before);
      part.push(p);
    }
    before = other;
  });
  if (part.length > 2) parts.push(part);
  return parts;
}

/** The parts of a street that aren't the road itself under another name. */
const offRoad = (road: Road, line: readonly Point[]): Point[][] => split(line, (p, i) => {
  const { n, out } = beside({ road }, p.x, p.y);
  const way = wayAt(line, i);
  if (Math.abs(n) >= ALONG || Math.abs(way.x * out.x + way.y * out.y) > 0.5) return null;
  return { x: p.x - out.x * Math.abs(n), y: p.y - out.y * Math.abs(n) };
});

/** The biggest and longest first. Whatever runs right beside one of those is the same street to a toy. */
function merge(all: Piece[]): Piece[] {
  const longest = (piece: Piece) => lengths(piece.line).at(-1)!;
  const kept: (Piece & { ways: Point[] })[] = [];
  for (const { line, width } of [...all].sort((a, b) => b.width - a.width || longest(b) - longest(a))) {
    const beyond = split(line, (p, i) => {
      const way = wayAt(line, i);
      let [nearest, least]: [Point | null, number] = [null, Infinity];
      for (const big of kept) {
        const room = big.width >= BIG && width > BIG - 2 ? TOGETHER.big : TOGETHER.street;
        big.line.forEach((q, k) => {
          const far = Math.hypot(q.x - p.x, q.y - p.y);
          if (far < room && far < least && Math.abs(way.x * big.ways[k].x + way.y * big.ways[k].y) > SAME_WAY) [nearest, least] = [q, far];
        });
      }
      return nearest;
    });
    const short = width > FAST.width ? FAST.short : width < LANE.width ? LANE.short : SHORT;
    for (const part of beyond) if (lengths(part).at(-1)! > short) kept.push({ line: part, width: Math.min(BIG, width), ways: part.map((_, i) => wayAt(part, i)) });
  }
  return kept;
}
