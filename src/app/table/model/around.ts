/** What really stands around the curve, turned with it and tidied up for a toy: only streets somebody would miss. */
import { beside, spotAt, toBoard, type Cut, type Turned } from './cut';
import { dice } from './random';

/** What the map knows, in the metres of the road that was given. */
export interface Around {
  streets: readonly { line: readonly Point[]; width: number }[];
  buildings: readonly Footprint[];
  /** How much of the land is woods, 0 to 1. */
  woods: number;
}
interface Point {
  x: number;
  y: number;
}

/** `half` is half its width at every point. It narrows to nothing where the map stops knowing it. */
export interface SideStreet {
  line: readonly (Point & { half: number })[];
}
export interface Footprint {
  corners: readonly Point[];
  area: number;
}
export interface Tidy {
  streets: SideStreet[];
  buildings: readonly Footprint[];
  woods: number;
  /** How much of the land is town, 0 to 1. */
  town: number;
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
/** Metres of street in the middle of things for it to be a town through and through. */
const TOWN = 2600;
const NEAR = 230;

interface Piece {
  line: Point[];
  width: number;
}

/** `hills` is how hilly it is there, as in relief.ts. */
export function tidy(cut: Cut & Turned, around: Around | null, hills: number): Tidy {
  if (!around) return { streets: [], buildings: [], woods: 0.35, town: 0 };
  const turned = (list: readonly Point[]) => list.map(({ x, y }) => toBoard(cut, x, y));
  const own = around.streets.flatMap(({ line, width }) => offRoad(cut, turned(line)).map((piece) => ({ line: piece, width })));
  const pieces = merge(own);
  const joined = (p: Point, mine: Piece) =>
    Math.abs(beside(cut, p.x, p.y).n) < JOINED || pieces.some((piece) => piece !== mine && piece.line.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < JOINED));
  const streets = pieces.flatMap((piece) => {
    const { line, width } = piece;
    const [first, last] = [joined(line[0], piece), joined(line.at(-1)!, piece)];
    const along = lengths(line);
    const all = along.at(-1)!;
    // Open at both ends, a short one would only be a smudge.
    if (!first && !last && all < NARROW * 5) return [];
    return { line: line.map((p, i) => ({ ...p, half: (width / 2) * Math.min(1, first ? 1 : along[i] / NARROW, last ? 1 : (all - along[i]) / NARROW) })) };
  });
  const real = around.buildings.map(({ corners, area }) => ({ corners: turned(corners), area }));
  const central = streets.reduce((sum, { line }) => sum + lengths(line.filter(({ x, y }) => Math.hypot(x, y) < NEAR)).reduce((longest, v) => Math.max(longest, v), 0), 0);
  const town = Math.min(1, Math.max(central / TOWN, real.length / 60));
  const close = real.filter(({ corners: [p] }) => Math.hypot(p.x, p.y) < NEAR * 0.5).length;
  return { streets, buildings: close > FEW || town < VILLAGE || hills > STEEP ? real : [...real, ...madeUp(cut, streets, real)], woods: around.woods, town };
}

function lengths(line: readonly Point[]): number[] {
  let far = 0;
  return line.map((p, i) => (far += i ? Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0));
}

/** Which way a line runs at one of its points. */
function wayAt(line: readonly Point[], i: number): Point {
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
const offRoad = (cut: Cut, line: readonly Point[]): Point[][] => split(line, (p, i) => {
  const { n, out } = beside(cut, p.x, p.y);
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

/** With no more real buildings than this nearby, a town gets a few toy houses nobody claims are real. */
const FEW = 4;
const HOUSES = 40;
/** It takes this much town, on land no hillier than this. What looks like streets on a mountain is mostly ski runs and tracks. */
const [VILLAGE, STEEP] = [0.22, 0.55];
/** Metres between two places for a house along a street, and from the kerb to its middle. */
const LOT = 27;
const YARD = 13;

/** Scenery for a town whose buildings nobody has drawn on the map yet: small houses along its streets, with gaps. */
function madeUp(cut: Cut, streets: readonly SideStreet[], real: readonly Footprint[]): Footprint[] {
  const roll = dice(23);
  const spots: Point[] = real.map(({ corners }) => corners[0]);
  const houses: Footprint[] = [];
  // The road itself gets some too, on its far side, where they hide nothing.
  const main = { line: Array.from({ length: 62 }, (_, i) => ({ ...spotAt(cut, i * 6 - 210), half: 5 })), far: cut.left ? 1 : -1 };
  const lines: { line: SideStreet['line']; far?: number }[] = [main, ...streets];
  for (const { line, far } of lines) {
    const along = lengths(line);
    for (let s = LOT * (0.6 + roll() * 0.5), i = 0; s < along.at(-1)! && houses.length < HOUSES; s += LOT * (0.85 + roll() * 0.4)) {
      while (along[i] < s) i++;
      const way = wayAt(line, i);
      for (const side of [-1, 1]) {
        const [luck, long, wide] = [roll(), 10 + roll() * 5, 7.5 + roll() * 2];
        const out = line[i].half + YARD + roll() * 3;
        const p = { x: line[i].x - way.y * side * out, y: line[i].y + way.x * side * out };
        if (luck > 0.55 || (far && side !== far) || Math.abs(beside(cut, p.x, p.y).n) < (far ? 14 : 24)) continue;
        if (spots.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 22) || streets.some((street) => street.line.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < q.half + 9))) continue;
        spots.push(p);
        const corner = (u: number, v: number) => ({ x: p.x + way.x * u * long - way.y * v * wide, y: p.y + way.y * u * long + way.x * v * wide });
        houses.push({ corners: [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)], area: long * wide });
      }
    }
  }
  return houses;
}
