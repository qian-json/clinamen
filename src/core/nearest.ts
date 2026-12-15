/**
 * The nearest of every `step`th point of a line to a spot, the first of them on a tie: what a walk over all of them would
 * find, only without walking over all of them. The points are filed by squares once, and a spot only looks at the squares
 * around it, ring by ring outwards, until no farther ring could hold a nearer point.
 */
export interface Nearest {
  /** Which point, and its distance squared. Reused between calls, so copy what you keep. */
  (x: number, y: number): { i: number; d2: number };
}

/** Rings of squares looked at before giving up on them. */
const RINGS = 4;

/** The line must not change afterwards. */
export function nearestOf(xs: ArrayLike<number>, ys: ArrayLike<number>, count: number, step: number, cell = 48): Nearest {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += step) [x0, y0, x1, y1] = [Math.min(x0, xs[i]), Math.min(y0, ys[i]), Math.max(x1, xs[i]), Math.max(y1, ys[i])];
  const out = { i: 0, d2: Infinity };
  if (!(x1 >= x0)) return () => out;
  const w = Math.floor((x1 - x0) / cell) + 1, h = Math.floor((y1 - y0) / cell) + 1;
  const cellOf = (i: number) => Math.floor((ys[i] - y0) / cell) * w + Math.floor((xs[i] - x0) / cell);
  const start = new Int32Array(w * h + 1);
  for (let i = 0; i < count; i += step) start[cellOf(i) + 1]++;
  for (let c = 0; c < w * h; c++) start[c + 1] += start[c];
  const items = new Int32Array(start[w * h]), filled = start.slice(0, w * h);
  for (let i = 0; i < count; i += step) items[filled[cellOf(i)]++] = i;

  const walk = (x: number, y: number) => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < count; i += step) {
      const d = (xs[i] - x) ** 2 + (ys[i] - y) ** 2;
      if (d < bestD) [bestD, best] = [d, i];
    }
    out.i = best;
    out.d2 = bestD;
    return out;
  };
  return (x, y) => {
    const cx = Math.floor((x - x0) / cell), cy = Math.floor((y - y0) / cell);
    let best = 0, bestD = Infinity;
    const last = Math.max(cx, w - 1 - cx, cy, h - 1 - cy), first = Math.max(0, cx - w + 1, -cx, cy - h + 1, -cy);
    // Far from the line the rings get big and empty, and then walking over every point is quicker.
    if (first > RINGS) return walk(x, y);
    for (let r = first; r <= last; r++) {
      if (r > first + RINGS && bestD === Infinity) return walk(x, y);
      // The ring's top and bottom rows whole, then its two sides between them.
      for (let side = 0; side < 4; side++) {
        const row = side < 2, at = row ? cy + (side ? r : -r) : cx + (side === 2 ? -r : r);
        if ((r === 0 && side !== 0) || at < 0 || at >= (row ? h : w)) continue;
        const a = row ? Math.max(0, cx - r) : Math.max(0, cy - r + 1), b = row ? Math.min(w - 1, cx + r) : Math.min(h - 1, cy + r - 1);
        for (let k = a; k <= b; k++) {
          const c = row ? at * w + k : k * w + at;
          for (let m = start[c], end = start[c + 1]; m < end; m++) {
            const i = items[m], d = (xs[i] - x) ** 2 + (ys[i] - y) ** 2;
            if (d < bestD || (d === bestD && i < best)) [bestD, best] = [d, i];
          }
        }
      }
      if (bestD < (r * cell) ** 2) break;
    }
    out.i = best;
    out.d2 = bestD;
    return out;
  };
}
