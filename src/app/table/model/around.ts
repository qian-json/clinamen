/** What really stands around the curve, turned with it and tidied up for a toy: only streets somebody would miss. */
import { beside, toBoard, type Cut, type Turned } from './cut';

/** What the map knows, in the metres of the road that was given. */
export interface Around {
  streets: readonly { line: readonly Point[]; width: number }[];
  buildings: readonly { corners: readonly Point[]; area: number }[];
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

/** Metres: a street that runs along the road closer than this is part of it, and one shorter than this is a driveway. */
const ALONG = 20;
const SHORT = 45;
/** Car parks and back lanes are this narrow. Only the long ones are worth having. */
const LANE = { width: 5, short: 130 } as const;
/** Metres over which an open end narrows, and how close something has to be for an end to count as joined. */
const NARROW = 30;
const JOINED = 11;

export function tidy(cut: Cut & Turned, around: Around | null): { streets: SideStreet[]; buildings: Footprint[]; woods: number } {
  if (!around) return { streets: [], buildings: [], woods: 0.35 };
  const turned = (list: readonly Point[]) => list.map(({ x, y }) => toBoard(cut, x, y));
  const pieces = around.streets.flatMap(({ line, width }) => apart(cut, turned(line), width < LANE.width ? LANE.short : SHORT).map((piece) => ({ piece, width })));
  const joined = (p: Point, own: Point[]) =>
    Math.abs(beside(cut, p.x, p.y).n) < JOINED || pieces.some(({ piece }) => piece !== own && piece.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < JOINED));
  return {
    streets: pieces.flatMap(({ piece, width }) => {
      const [first, last] = [joined(piece[0], piece), joined(piece.at(-1)!, piece)];
      const along = lengths(piece);
      const all = along.at(-1)!;
      // Open at both ends, a short one would only be a smudge.
      if (!first && !last && all < NARROW * 5) return [];
      return { line: piece.map((p, i) => ({ ...p, half: (width / 2) * Math.min(1, first ? 1 : along[i] / NARROW, last ? 1 : (all - along[i]) / NARROW) })) };
    }),
    buildings: around.buildings.map(({ corners, area }) => ({ corners: turned(corners), area })),
    woods: around.woods,
  };
}

function lengths(line: readonly Point[]): number[] {
  let far = 0;
  return line.map((p, i) => (far += i ? Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0));
}

/** The parts of a street that aren't the road itself under another name. */
function apart(cut: Cut, line: readonly Point[], short: number): Point[][] {
  const parts: Point[][] = [[]];
  line.forEach((p, i) => {
    const { n, out } = beside(cut, p.x, p.y);
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const away = Math.abs((b.x - a.x) * out.x + (b.y - a.y) * out.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    if (Math.abs(n) < ALONG && away < 0.45) parts.push([]);
    else parts.at(-1)!.push(p);
  });
  return parts.filter((part) => part.length > 2 && lengths(part).at(-1)! > short);
}
