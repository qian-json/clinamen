/** Curves and smooth helpers the car's shape is drawn with. */

export type P2 = [number, number];

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const bump = (v: number, centre: number, width: number) => Math.exp(-(((v - centre) / width) ** 2));

/** 0 before a, 1 after b, with no visible start or stop in between. */
export function smooth(a: number, b: number, v: number) {
  const t = clamp((v - a) / (b - a));
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** Rounded maximum with continuous curvature, so reflections do not break where two surfaces meet. */
export function smax(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * h * k) / 6;
}
export const smin = (a: number, b: number, k: number) => -smax(-a, -b, k);

/** Distance to a flat box with round corners: half width w, half height h, corner radius r. */
export function box(u: number, v: number, w: number, h: number, r = 0.01) {
  const a = Math.abs(u) - w + r, b = Math.abs(v) - h + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r;
}

/** Uniform cubic B-spline through a control polygon. Never overshoots, curvature is continuous. */
export function bspline(points: P2[], closed: boolean, steps = 12): P2[] {
  const n = points.length, out: P2[] = [];
  // Past the ends of an open curve, carry on in a straight line.
  const at = (i: number): P2 => {
    if (closed) return points[((i % n) + n) % n];
    if (i < 0) return [2 * points[0][0] - points[-i][0], 2 * points[0][1] - points[-i][1]];
    if (i >= n) {
      const j = 2 * (n - 1) - i;
      return [2 * points[n - 1][0] - points[j][0], 2 * points[n - 1][1] - points[j][1]];
    }
    return points[i];
  };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const near = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const w = weights(s / steps), sum = (c: 0 | 1) => near.reduce((total, p, k) => total + p[c] * w[k], 0);
      out.push([sum(0), sum(1)]);
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

/** How much each of four neighbouring control points counts, a share t of the way along. */
function weights(t: number) {
  const t2 = t * t, t3 = t2 * t;
  return [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6];
}

/** A smooth function y(x) from control points sorted by x. Flat outside. */
export function graph(points: P2[]) {
  const line = bspline(points, false, 24), a = line[0][0], b = line[line.length - 1][0];
  const N = 1024, table = new Float64Array(N + 3);
  for (let i = 0, k = 0; i < N + 3; i++) {
    const x = clamp(a + ((b - a) * (i - 1)) / N, a, b);
    while (k < line.length - 2 && line[k + 1][0] < x) k++;
    const [x0, y0] = line[k], [x1, y1] = line[k + 1];
    table[i] = y0 + (y1 - y0) * clamp((x - x0) / (x1 - x0 || 1));
  }
  return (x: number) => {
    const u = clamp((x - a) / (b - a)) * N, i = Math.min(N - 1, Math.floor(u)), t = u - i;
    const p0 = table[i], p1 = table[i + 1], p2 = table[i + 2], p3 = i + 3 < N + 3 ? table[i + 3] : p2;
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  };
}

/** Signed distance to a closed outline, negative inside. */
export function outlineDistance(line: P2[], x: number, y: number) {
  let best = Infinity, inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [ax, ay] = line[j], [bx, by] = line[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1)), dx = wx - ex * t, dy = wy - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
    if (ay > y !== by > y && x < (ex * (y - ay)) / ey + ax) inside = !inside;
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}

/** The same distance stored on a grid, blurred a little and read back smoothly, so it has no facets. */
export function outlineField(line: P2[], x0: number, x1: number, y0: number, y1: number, cell = 0.01, blur = 1.3) {
  const w = Math.ceil((x1 - x0) / cell) + 4, h = Math.ceil((y1 - y0) / cell) + 4;
  let grid = new Float64Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) grid[j * w + i] = outlineDistance(line, x0 + (i - 1) * cell, y0 + (j - 1) * cell);
  }
  const reach = Math.ceil(blur * 3);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * blur * blur)));
  const sum = kernel.reduce((a, b) => a + b);
  const soften = (di: number, dj: number) => {
    const next = new Float64Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0;
      for (let k = -reach; k <= reach; k++) s += kernel[k + reach] * grid[clamp(j + dj * k, 0, h - 1) * w + clamp(i + di * k, 0, w - 1)];
      next[j * w + i] = s / sum;
    }
    grid = next;
  };
  soften(1, 0);
  soften(0, 1);
  return (x: number, y: number) => {
    const u = clamp((x - x0) / cell + 1, 1, w - 3.001), v = clamp((y - y0) / cell + 1, 1, h - 3.001);
    const i = Math.floor(u), j = Math.floor(v), a = weights(u - i), b = weights(v - j);
    let total = 0;
    for (let q = 0; q < 4; q++) {
      const o = (j - 1 + q) * w + i - 1;
      total += b[q] * (a[0] * grid[o] + a[1] * grid[o + 1] + a[2] * grid[o + 2] + a[3] * grid[o + 3]);
    }
    return total;
  };
}
