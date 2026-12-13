/** The real shape of a curve, turned into the arrow on its sign. */
import type { Point } from '../../../core/road/geo';

export interface Arrow {
  /** Points around 0, 0 that fit a diamond reaching ROOM out, y down, driving up the sign. */
  line: Point[];
  /** Direction of the arrowhead, in radians on the page. */
  heading: number;
}

/** How many points the arrow is drawn with. */
const POINTS = 22;
/** The arrow's own measures: how wide its line is, how far the tip reaches past the end, and half the width of the head. */
const [WIDE, TIP, HEAD] = [0.46, 0.68, 0.56];
/** How far from the middle the whole arrow may reach toward a sign's four corners, so it keeps clear of the border. */
const ROOM = 1.98;
const LARGEST = 1.2;

/**
 * Takes the road just before, through and just after a curve, in driving order with y north, and fits it
 * on a sign with the way in pointing up.
 */
export function arrowFor(points: readonly Point[]): Arrow {
  const even = space(points, POINTS);
  const start = direction(even, 0, 3);
  const turn = Math.PI / 2 - start;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const upright = even.map(({ x, y }) => ({ x: x * c - y * s, y: -(x * s + y * c) }));
  const [xs, ys] = [upright.map((p) => p.x), upright.map((p) => p.y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(right - left, bottom - top) / 2 || 1;
  const line = upright.map((p) => ({ x: (p.x - (left + right) / 2) / size, y: (p.y - (top + bottom) / 2) / size }));
  return fit(line, direction(line, POINTS - 4, POINTS - 1));
}

/** Makes an arrow as big as a diamond sign has room for and puts the middle of its whole outline in the middle, head included. */
function fit(line: Point[], heading: number): Arrow {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const edge = (WIDE / 2) * Math.SQRT2;
  for (let grow = LARGEST; ; grow -= 0.02) {
    const sized = line.map((p) => ({ x: p.x * grow, y: p.y * grow }));
    const end = sized[sized.length - 1];
    const head = [[TIP, 0], [-WIDE / 2, HEAD], [-WIDE / 2, -HEAD]].map(([along, aside]) => ({ x: end.x + along * c - aside * s, y: end.y + along * s + aside * c }));
    // Measured along the sign's own two edges, which run diagonally.
    const reach = (way: (p: Point) => number) => {
      const [a, b] = [sized.map(way), head.map(way)];
      const [least, most] = [Math.min(Math.min(...a) - edge, ...b), Math.max(Math.max(...a) + edge, ...b)];
      return { middle: (least + most) / 2, half: (most - least) / 2 };
    };
    const [down, up] = [reach((p) => p.x + p.y), reach((p) => p.x - p.y)];
    if (Math.max(down.half, up.half) > ROOM && grow > 0.3) continue;
    const middle = { x: (down.middle + up.middle) / 2, y: (down.middle - up.middle) / 2 };
    return { line: sized.map((p) => ({ x: p.x - middle.x, y: p.y - middle.y })), heading };
  }
}

const direction = (p: readonly Point[], a: number, b: number) => Math.atan2(p[b].y - p[a].y, p[b].x - p[a].x);

function space(points: readonly Point[], count: number): Point[] {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const length = at[at.length - 1];
  let k = 1;
  return Array.from({ length: count }, (_, i) => {
    const want = (length * i) / (count - 1);
    while (k < points.length - 1 && at[k] < want) k++;
    const t = (want - at[k - 1]) / (at[k] - at[k - 1] || 1);
    return { x: points[k - 1].x + (points[k].x - points[k - 1].x) * t, y: points[k - 1].y + (points[k].y - points[k - 1].y) * t };
  });
}

/** An svg path for the line of an arrow, in a box of the given half size around a middle. */
export const arrowPath = ({ line }: Arrow, half: number, middle: number): string =>
  line.map((p, i) => `${i ? 'L' : 'M'}${(middle + p.x * half).toFixed(1)} ${(middle + p.y * half).toFixed(1)}`).join('');
