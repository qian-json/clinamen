/**
 * Lines on the map as one smooth ribbon each, for drawing only. Every answer is worked out from the road's own points
 * elsewhere, so nothing here moves a sign.
 *
 * Map roads come as straight pieces between corners. `rounded` rounds off each bend, passing so close to the corner that
 * junctions stay where they are, and keeps real corners, like a street meeting another at a right angle, sharp.
 * `ribbon` lays each line as one strip of triangles with joined corners and a round cap at each end, so nothing overlaps
 * and no beads show where pieces meet.
 */

/** Corners sharper than this stay corners. */
const SHARP = (65 * Math.PI) / 180;
/** Each new piece of a curve turns by at most this much. */
const STEP = (5 * Math.PI) / 180;
/** Lines that would turn by more than 2 radians where they meet aren't joined, the same limit the map tiles cut U-turns at. */
const COS_U = Math.cos(Math.PI - 2);

/**
 * The same line with each bend rounded off, and no piece longer than `longest`. A rounded bend passes at most `close` from
 * its corner, in the line's own units, so a road that meets another there still meets it. Corners sharper than 65 degrees
 * stay as they are: those are streets meeting, not a road bending.
 */
export function rounded(points: ArrayLike<number>, longest: number, close = 2.5): number[] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const [x, y] = [points[i], points[i + 1]];
    if (xs.length && x === xs[xs.length - 1] && y === ys[ys.length - 1]) continue;
    xs.push(x);
    ys.push(y);
  }
  const m = xs.length;
  if (m < 3) return cut(xs, ys, longest);
  const closed = m > 3 && xs[0] === xs[m - 1] && ys[0] === ys[m - 1];
  // Each piece's direction and length.
  const [ux, uy, len]: number[][] = [[], [], []];
  for (let i = 0; i < m - 1; i++) {
    const [dx, dy] = [xs[i + 1] - xs[i], ys[i + 1] - ys[i]];
    const l = Math.sqrt(dx * dx + dy * dy);
    len.push(l);
    ux.push(dx / l);
    uy.push(dy / l);
  }
  // How far back along each piece a bend starts rounding, at every corner. Ends of an open line don't bend.
  const reach: number[] = new Array(m).fill(0);
  const sharp = Math.cos(SHARP);
  for (let i = closed ? 0 : 1; i < m - 1; i++) {
    const before = i > 0 ? i - 1 : m - 2;
    const cos = ux[before] * ux[i] + uy[before] * uy[i];
    if (cos < sharp || cos > 0.99996) continue;
    const half = Math.sqrt((1 - cos) / 2);
    // A curve that starts t before the corner and ends t after it passes t * sin(turn / 2) / 2 from the corner.
    reach[i] = Math.min(len[before] / 2, len[i] / 2, (2 * close) / half);
  }
  const line: number[] = [];
  const put = (x: number, y: number) => {
    const n = line.length;
    if (n && Math.abs(x - line[n - 2]) < 1e-6 && Math.abs(y - line[n - 1]) < 1e-6) return;
    line.push(x, y);
  };
  /** A rounded corner: the curve from t before it to t after it. */
  const bend = (i: number) => {
    const before = i > 0 ? i - 1 : m - 2;
    const t = reach[i];
    const [ax, ay, bx, by] = [xs[i] - ux[before] * t, ys[i] - uy[before] * t, xs[i] + ux[i] * t, ys[i] + uy[i] * t];
    const turn = Math.acos(Math.max(-1, Math.min(1, ux[before] * ux[i] + uy[before] * uy[i])));
    const steps = Math.max(2, Math.ceil(turn / STEP));
    for (let k = 0; k <= steps; k++) {
      const s = k / steps;
      const [p, q, r] = [(1 - s) * (1 - s), 2 * s * (1 - s), s * s];
      put(p * ax + q * xs[i] + r * bx, p * ay + q * ys[i] + r * by);
    }
  };
  if (closed && reach[0]) bend(0);
  else put(xs[0], ys[0]);
  for (let i = 1; i < m; i++) {
    const last = closed && i === m - 1;
    const corner = last ? 0 : i;
    const t = reach[corner];
    // The straight part up to where the next bend starts, cut so no piece is longer than `longest`.
    const [ex, ey] = t ? [xs[i] - ux[i - 1] * t, ys[i] - uy[i - 1] * t] : [xs[i], ys[i]];
    const [sx, sy] = [line[line.length - 2], line[line.length - 1]];
    const pieces = Math.max(1, Math.ceil(Math.hypot(ex - sx, ey - sy) / longest));
    for (let k = 1; k < pieces; k++) put(sx + ((ex - sx) * k) / pieces, sy + ((ey - sy) * k) / pieces);
    // A ring began with its first bend already, so it stops where that bend starts.
    if (t && !last) bend(corner);
    else put(ex, ey);
  }
  // A ring ends exactly where it began, so it's drawn joined up.
  if (closed) {
    line[line.length - 2] = line[0];
    line[line.length - 1] = line[1];
  }
  return line;
}

/** A line with no piece longer than `longest`. */
function cut(xs: readonly number[], ys: readonly number[], longest: number): number[] {
  const line = xs.length ? [xs[0], ys[0]] : [];
  for (let i = 1; i < xs.length; i++) {
    const pieces = Math.max(1, Math.ceil(Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) / longest));
    for (let k = 1; k <= pieces; k++) line.push(xs[i - 1] + ((xs[i] - xs[i - 1]) * k) / pieces, ys[i - 1] + ((ys[i] - ys[i - 1]) * k) / pieces);
  }
  return line;
}

/**
 * Which points of a finely spaced line are worth drawing: enough that it still turns smoothly, and none farther apart
 * than `longest`. The first and last always are.
 */
export function thinned(points: ArrayLike<number>, longest: number, turn = (1.5 * Math.PI) / 180): number[] {
  const n = points.length >> 1;
  if (n < 3) return Array.from({ length: n }, (_, i) => i);
  const keep = [0];
  let [heading, turned, run] = [NaN, 0, 0];
  for (let i = 1; i < n; i++) {
    const [dx, dy] = [points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]];
    const step = Math.hypot(dx, dy);
    if (!step) continue;
    const now = Math.atan2(dy, dx);
    if (!Number.isNaN(heading)) {
      let change = now - heading;
      change -= Math.round(change / (2 * Math.PI)) * 2 * Math.PI;
      turned += Math.abs(change);
    }
    heading = now;
    run += step;
    // Keep the point before this step when the line has turned enough, or gone far enough, since the last one kept.
    const last = keep[keep.length - 1];
    if ((turned > turn || run > longest) && i - 1 > last) {
      keep.push(i - 1);
      [turned, run] = [0, step];
    }
  }
  if (keep[keep.length - 1] !== n - 1) keep.push(n - 1);
  return keep;
}

export interface RibbonLine {
  /** x0, y0, x1, y1 and so on. */
  points: ArrayLike<number>;
  style: number;
  /** How far along each point is, in metres. Left out, all are 0. */
  along?: ArrayLike<number>;
  /** True for one that comes and goes: its reach is set later. Otherwise it's -1, always there. */
  reaches?: boolean;
  /** For one that comes and goes, how far along it ends. */
  end?: number;
  /** Ends cut square instead of round, first and last: where a line was cut off at the edge of its map square. */
  flat?: readonly [boolean, boolean];
}

export interface Ribbon {
  /** This point, the one before it and the one after it, counted from the origin. Two vertices share each. */
  point: Float32Array;
  before: Float32Array;
  after: Float32Array;
  /** Side, past which end, style, metres along. */
  shape: Float32Array;
  /** How far back it reaches, and where it ends. */
  reach: Float32Array;
  index: Uint32Array;
  /** First vertex and number of vertices of each line, in the order given. */
  ranges: [number, number][];
  /** Where each line's triangles start in the index. */
  starts: number[];
}

/**
 * Every line as one strip: a pair of vertices at each point, one each side, and a pair past each end for its round cap.
 * A line that comes back to where it began is joined up instead, with no caps.
 */
export function ribbon(lines: readonly RibbonLine[], originX: number, originY: number): Ribbon {
  let vertices = 0;
  let triangles = 0;
  const kept = lines.map((line) => {
    const n = line.points.length >> 1;
    const closed = n > 3 && line.points[0] === line.points[n * 2 - 2] && line.points[1] === line.points[n * 2 - 1];
    const count = closed ? n - 1 : n;
    const pairs = count < 2 ? 0 : closed ? count : count + 2;
    vertices += pairs * 2;
    triangles += pairs < 2 ? 0 : (closed ? pairs : pairs - 1) * 2;
    return { line, closed, count, pairs };
  });
  const [point, before, after] = [new Float32Array(vertices * 2), new Float32Array(vertices * 2), new Float32Array(vertices * 2)];
  const shape = new Float32Array(vertices * 4);
  const reach = new Float32Array(vertices * 2);
  const index = new Uint32Array(triangles * 3);
  const ranges: [number, number][] = [];
  const starts: number[] = [];
  let [v, t] = [0, 0];
  for (const { line, closed, count, pairs } of kept) {
    const first = v;
    ranges.push([first, pairs * 2]);
    starts.push(t);
    if (!pairs) continue;
    const { points, style, along, reaches, end = 0, flat = [false, false] } = line;
    const put = (i: number, past: number) => {
      // At an end there's nothing before or after it: that neighbour is the point itself. Its cap uses the same.
      const b = i > 0 ? i - 1 : closed ? count - 1 : i;
      const a = i < count - 1 ? i + 1 : closed ? 0 : i;
      const [x, y, bx, by, ax, ay] = [points[i * 2] - originX, points[i * 2 + 1] - originY, points[b * 2] - originX, points[b * 2 + 1] - originY, points[a * 2] - originX, points[a * 2 + 1] - originY];
      const metres = along ? along[i] : 0;
      for (let side = -1; side <= 1; side += 2) {
        const [two, four] = [v * 2, v * 4];
        point[two] = x;
        point[two + 1] = y;
        before[two] = bx;
        before[two + 1] = by;
        after[two] = ax;
        after[two + 1] = ay;
        shape[four] = side;
        shape[four + 1] = past;
        shape[four + 2] = style;
        shape[four + 3] = metres;
        reach[two] = reaches ? 0 : -1;
        reach[two + 1] = end;
        v++;
      }
    };
    if (!closed) put(0, flat[0] ? 0 : -1);
    for (let i = 0; i < count; i++) put(i, 0);
    if (!closed) put(count - 1, flat[1] ? 0 : 1);
    const joins = closed ? pairs : pairs - 1;
    for (let k = 0; k < joins; k++) {
      const [a, b] = [first + k * 2, first + ((k + 1) % pairs) * 2];
      index.set([a, a + 1, b, a + 1, b + 1, b], t);
      t += 6;
    }
  }
  return { point, before, after, shape, reach, index, ranges, starts };
}

/**
 * Lines that simply carry on from one another, end to end with nothing else meeting there, as one line each. Map data
 * splits a road wherever anything about it changes, and every split would otherwise be two round ends lying over each other.
 * Lines only join others with the same `style`. Order within the result follows the first line of each.
 */
export function joined<T extends { points: ArrayLike<number>; style: number }>(lines: readonly T[]): (T & { points: number[] })[] {
  const key = (points: ArrayLike<number>, end: number) => {
    const i = end ? points.length - 2 : 0;
    return `${points[i]},${points[i + 1]}`;
  };
  const ends = new Map<string, number[]>();
  lines.forEach(({ points }, i) => {
    if (points.length < 4) return;
    for (const end of [0, 1]) {
      const k = key(points, end);
      const here = ends.get(k);
      if (here) here.push(i * 2 + end);
      else ends.set(k, [i * 2 + end]);
    }
  });
  /** The way a line heads away from one of its ends. */
  const heading = (points: ArrayLike<number>, end: number): [number, number] => {
    const [a, b] = end ? [points.length - 2, points.length - 4] : [0, 2];
    return [points[b] - points[a], points[b + 1] - points[a + 1]];
  };
  /**
   * The line end that carries on from this one, or -1. Not where the two turn back on each other: the map cuts a line at
   * a U-turn on purpose, and a joined corner that sharp would stick out past the road.
   */
  const next = (i: number, end: number): number => {
    const here = ends.get(key(lines[i].points, end)) ?? [];
    if (here.length !== 2) return -1;
    const other = here[0] === i * 2 + end ? here[1] : here[0];
    if (other >> 1 === i || lines[other >> 1].style !== lines[i].style) return -1;
    const [[ax, ay], [bx, by]] = [heading(lines[i].points, end), heading(lines[other >> 1].points, other & 1)];
    // Both head away from the shared point, so carrying straight on gives -1, and a full U-turn gives 1.
    const [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    return la && lb && (ax * bx + ay * by) / (la * lb) > COS_U ? -1 : other;
  };
  const used = new Uint8Array(lines.length);
  const result: (T & { points: number[] })[] = [];
  const walk = (first: number, from: number) => {
    const points: number[] = [];
    let [i, end] = [first, from];
    while (i >= 0 && !used[i]) {
      used[i] = 1;
      const p = lines[i].points;
      const n = p.length >> 1;
      for (let k = points.length ? 1 : 0; k < n; k++) {
        const at = end ? n - 1 - k : k;
        points.push(p[at * 2], p[at * 2 + 1]);
      }
      const on = next(i, 1 - end);
      [i, end] = on < 0 ? [-1, 0] : [on >> 1, on & 1];
    }
    result.push({ ...lines[first], points });
  };
  // Start from lines with a loose end first, so a chain is walked from one end to the other.
  lines.forEach((line, i) => {
    if (used[i] || line.points.length < 4) return;
    if (next(i, 0) < 0) walk(i, 0);
    else if (next(i, 1) < 0) walk(i, 1);
  });
  // What's left are rings of lines.
  lines.forEach((line, i) => {
    if (!used[i] && line.points.length >= 4) walk(i, 0);
  });
  return result;
}
