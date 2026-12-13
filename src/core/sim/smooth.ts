/** Turning a rough line of map points into a smooth, evenly spaced one. */

export interface Line {
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
}

interface Point {
  x: number;
  y: number;
  z?: number;
}

/**
 * Evenly spaced points along a curve that passes through every given point. Each piece is a cubic whose
 * slopes come from its neighbours, weighted by distance, so points on a circle give back nearly that circle.
 */
export function resample(points: readonly Point[], ds: number): Line {
  const p = points.filter((q, i) => i === 0 || Math.hypot(q.x - points[i - 1].x, q.y - points[i - 1].y) > 1e-6);
  if (p.length < 2) return { x: new Float64Array(0), y: new Float64Array(0), z: new Float64Array(0) };

  const gap = p.slice(1).map((q, i) => Math.hypot(q.x - p[i].x, q.y - p[i].y));
  const slopes = (get: (q: Point) => number): number[] => {
    const chord = gap.map((g, i) => (get(p[i + 1]) - get(p[i])) / g);
    return p.map((_, i) => {
      if (i === 0) return chord[0];
      if (i === p.length - 1) return chord[i - 1];
      return (chord[i - 1] * gap[i] + chord[i] * gap[i - 1]) / (gap[i - 1] + gap[i]);
    });
  };
  const getX = (q: Point): number => q.x;
  const getY = (q: Point): number => q.y;
  const getZ = (q: Point): number => q.z ?? 0;
  const mx = slopes(getX);
  const my = slopes(getY);

  // Walk each piece in fine steps to measure true length, then read off even spacing.
  const fine: number[][] = [[p[0].x, p[0].y, getZ(p[0]), 0]];
  for (let i = 0; i < gap.length; i++) {
    const steps = Math.max(8, Math.ceil((4 * gap[i]) / ds));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const h01 = t * t * (3 - 2 * t);
      const h10 = t * (1 - t) * (1 - t) * gap[i];
      const h11 = t * t * (t - 1) * gap[i];
      const x = (1 - h01) * p[i].x + h01 * p[i + 1].x + h10 * mx[i] + h11 * mx[i + 1];
      const y = (1 - h01) * p[i].y + h01 * p[i + 1].y + h10 * my[i] + h11 * my[i + 1];
      const z = getZ(p[i]) * (1 - t) + getZ(p[i + 1]) * t;
      const last = fine[fine.length - 1];
      fine.push([x, y, z, last[3] + Math.hypot(x - last[0], y - last[1])]);
    }
  }

  const total = fine[fine.length - 1][3];
  const n = Math.floor(total / ds + 1e-6) + 1;
  const out: Line = { x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n) };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * ds, total);
    while (j < fine.length - 2 && fine[j + 1][3] < s) j++;
    const [ax, ay, az, as] = fine[j];
    const [bx, by, bz, bs] = fine[j + 1];
    const t = bs > as ? (s - as) / (bs - as) : 0;
    out.x[i] = ax + (bx - ax) * t;
    out.y[i] = ay + (by - ay) * t;
    out.z[i] = az + (bz - az) * t;
  }
  return out;
}

/**
 * Smooth a line by finding the one that stays close to the points while changing its bend as little as
 * possible (penalised least squares on third differences). Because only a *change* of bend is
 * penalised, wiggles shorter than `wavelength(i)` points fade out near point i and steady curves keep
 * their radius.
 */
export function smoothLine(line: Line, wavelength: (i: number) => number): Line {
  const n = line.x.length;
  if (n < 8) return line;
  // I + D'WD is symmetric with seven diagonals. Store the lower four: band[k][i] = M[i][i-k].
  const diff = [-1, 3, -3, 1];
  const band = [0, 1, 2, 3].map(() => new Float64Array(n));
  for (let row = 0; row + 3 < n; row++) {
    const weight = (wavelength(row + 1.5) / (2 * Math.PI)) ** 6;
    for (let a = 0; a < 4; a++) for (let b = 0; b <= a; b++) band[a - b][row + a] += weight * diff[a] * diff[b];
  }
  for (let i = 0; i < n; i++) band[0][i] += 1;

  // Split into L D L', in place.
  for (let i = 0; i < n; i++) {
    for (let k = Math.min(3, i); k >= 1; k--) {
      const j = i - k;
      let sum = band[k][i];
      for (let m = k + 1; m <= Math.min(3, i); m++) sum -= band[m][i] * band[m - k][j] * band[0][i - m];
      band[k][i] = sum / band[0][j];
    }
    for (let m = 1; m <= Math.min(3, i); m++) band[0][i] -= band[m][i] ** 2 * band[0][i - m];
  }

  const solve = (values: Float64Array): Float64Array => {
    const w = values.slice();
    for (let i = 0; i < n; i++) for (let m = 1; m <= Math.min(3, i); m++) w[i] -= band[m][i] * w[i - m];
    for (let i = 0; i < n; i++) w[i] /= band[0][i];
    for (let i = n - 1; i >= 0; i--) for (let m = 1; m <= 3 && i + m < n; m++) w[i] -= band[m][i + m] * w[i + m];
    return w;
  };
  return { x: solve(line.x), y: solve(line.y), z: solve(line.z) };
}
