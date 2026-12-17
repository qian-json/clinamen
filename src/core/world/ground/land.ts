import { overdue, type Work } from '../pieces';
import { mix, noise2, smoothstep } from '../random';
import { edgeAt, roadHeight, type Path } from './path';
import type { Valley } from './valley';

/** Height of the real land at a spot, in metres, with the same zero as the road's own heights. Null where nobody knows. */
export type Land = (x: number, y: number) => number | null;

/** Metres of road in one piece, and how far off a piece still shapes the ground. */
const PIECE = 5, NEARBY = 110;
/** Pieces this many apart are enough for ground farther away than that. */
const SPARSE = 8;
/**
 * Beside the road lies a strip that's nearly level, as far as a car slides. From there the ground may climb as steeply
 * as a cutting, or fall as steeply as a bank, until it meets the land.
 */
const STRIP = 12, TILT = 0.12, CUTTING = 1.15, EMBANKMENT = 0.72;
/** The land is moved up or down to meet the road, and lies where it really does from here on, in metres. */
const MOVED = [220, 700] as const;
/** The road goes on past its ends. There it follows the land, but never steeper than this. */
const STEEPEST = 0.08;

/** Numbers kept for each piece: where it starts, how it runs, one over its length squared, how far the land is off there, the width of its level strip, and half the width of the road. */
const KEPT = 10;

/**
 * The real land around a road. Measured heights are a few metres off and far apart, and the road has been smoothed, so
 * the road always wins: the land is moved to meet it, and held back from it on both sides.
 */
export function* makeLand(path: Path, land: Land, seed: number): Work<Valley> {
  const centre = (i: number) => {
    const s = path.first + i, middle = (edgeAt(path, s, 1) + edgeAt(path, s, -1)) / 2;
    return [path.x[i] - Math.sin(path.psi[i]) * middle, path.y[i] + Math.cos(path.psi[i]) * middle] as const;
  };
  yield* carryOn(path, land, centre);

  const count = Math.floor((path.count - 1) / PIECE), all = new Float64Array(count * KEPT), off = new Float64Array(count);
  let known = 0;
  for (let k = 0; k < count; k++) {
    if (overdue()) yield;
    const i = k * PIECE, [ax, ay] = centre(i), [bx, by] = centre(i + PIECE), [dx, dy] = [bx - ax, by - ay];
    const along = path.first + i + PIECE / 2, here = land((ax + bx) / 2, (ay + by) / 2);
    off[k] = here === null ? NaN : (path.z[i] + path.z[i + PIECE]) / 2 - here;
    if (here !== null) known++;
    all.set([ax, ay, path.z[i], dx, dy, path.z[i + PIECE] - path.z[i], 1 / (dx * dx + dy * dy || 1), 0, STRIP, (edgeAt(path, along, 1) - edgeAt(path, along, -1)) / 2], k * KEPT);
  }
  // Blended along the road, so a bump in the measurements doesn't become a bump beside it.
  for (let k = 0; k < count; k++) {
    if (k % 64 === 0 && overdue()) yield;
    let [sum, weights] = [0, 0];
    for (let j = Math.max(0, k - 8); j <= Math.min(count - 1, k + 8); j++) if (!Number.isNaN(off[j])) {
      const w = 1 - Math.abs(j - k) / 9;
      sum += off[j] * w;
      weights += w;
    }
    all[k * KEPT + 7] = weights ? sum / weights : 0;
  }
  const spare = yield* giveRoom(all, count);

  const pick = (kept: (o: number) => boolean) => {
    const list: number[] = [];
    for (let o = 0; o < all.length; o += KEPT) if (kept(o)) for (let c = 0; c < KEPT; c++) list.push(all[o + c]);
    return Float64Array.from(list);
  };
  const STRETCH = 16, around: Float64Array[] = [];
  for (let g = 0; g < Math.ceil(path.count / STRETCH); g++) {
    if (overdue()) yield;
    const i = g * STRETCH;
    around.push(pick((o) => (path.x[i] - all[o]) ** 2 + (path.y[i] - all[o + 1]) ** 2 < (NEARBY + 45) ** 2));
  }
  const sparse = pick((o) => (o / KEPT) % SPARSE === 0);

  /** The land, held to what the road allows. */
  function shaped(x: number, y: number, real: number | null, from: Float64Array): number {
    let [most, least, mostFar, leastFar, sum, level, weights, nearest, strip] = [Infinity, -Infinity, 0, 0, 0, 0, 0, Infinity, STRIP];
    // No two cuttings are the same, and none is one flat face.
    const uneven = noise2(x / 33, y / 33, seed + 62), up = CUTTING * (1 + 0.28 * uneven + 0.16 * noise2(x / 11, y / 11, seed + 63)), set = 1 - 0.16 * Math.abs(uneven);
    for (let o = 0; o < from.length; o += KEPT) {
      const px = x - from[o], py = y - from[o + 1], dx = from[o + 3], dy = from[o + 4];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) * from[o + 6])), ex = px - dx * t, ey = py - dy * t;
      const d = Math.max(0, Math.sqrt(ex * ex + ey * ey) - from[o + 9]), z = from[o + 2] + from[o + 5] * t, room = from[o + 8];
      const flat = TILT * Math.min(d, room), past = Math.max(0, d - room * set), high = z + flat + up * past, low = z - flat - EMBANKMENT * past;
      if (high < most) { most = high; mostFar = d; }
      if (low > least) { least = low; leastFar = d; }
      if (d < nearest) { nearest = d; strip = room; }
      const w = 1 / (d * d + 9) ** 2;
      sum += from[o + 7] * w;
      level += z * w;
      weights += w;
    }
    level /= weights;
    const moved = real === null ? level : real + (sum / weights) * (1 - smoothstep(MOVED[0], MOVED[1], nearest));
    // Between two stretches of road at different heights there can be no room for either slope. Then it's one slope across.
    const held = most < least ? mix(most, least, Math.max(mostFar, 0.01) / Math.max(mostFar + leastFar, 0.02)) : Math.min(most, Math.max(least, moved));
    // Steep ground is broken ground.
    const steep = smoothstep(0.25, 0.75, Math.abs(held - level) / Math.max(14, nearest)) * smoothstep(strip, strip + 9, nearest);
    return held + (steep ? (noise2(x / 6, y / 6, seed + 60) * 0.35 + noise2(x / 17, y / 17, seed + 61) * 1.1) * steep : 0);
  }

  const full = (x: number, y: number, s: number, past: number): number => {
    const real = land(x, y);
    const close = past < NEARBY ? shaped(x, y, real, around[Math.min(around.length - 1, Math.max(0, Math.round((s - path.first) / STRETCH)))]) : 0;
    return past > NEARBY - 30 ? mix(close, shaped(x, y, real, sparse), smoothstep(NEARBY - 30, NEARBY, past)) : close;
  };
  const near = remember(full);

  return (x, y, s, past) => {
    const own = roadHeight(path, s);
    if (past < 0.3 || !known) return own;
    // Between two stretches close together, the slope has to begin right at the edge.
    const ease = Math.min(1, spare[Math.min(count - 1, Math.max(0, Math.round((s - path.first) / PIECE)))] / 5);
    return mix(own, past < CLOSE ? near(x, y, s, past) : full(x, y, s, past), smoothstep(0.3 + 0.7 * ease, 0.6 + 4.4 * ease, past));
  };
}

/**
 * Beside the road the same ground is asked about over and over, by the strip, the grass, the posts and the car. So it's
 * worked out once on a fine grid, where and when it's needed, and read from there.
 */
const CLOSE = 24, GRID = 1.5, SIDE = 32;

function remember(height: Valley): Valley {
  const squares = new Map<number, Float32Array>();
  const corner = (i: number, j: number, s: number, past: number) => {
    const key = Math.floor(i / SIDE) * 1e6 + Math.floor(j / SIDE), at = (((i % SIDE) + SIDE) % SIDE) * SIDE + (((j % SIDE) + SIDE) % SIDE);
    let square = squares.get(key);
    if (!square) squares.set(key, (square = new Float32Array(SIDE * SIDE).fill(NaN)));
    if (Number.isNaN(square[at])) square[at] = height(i * GRID, j * GRID, s, past);
    return square[at];
  };
  return (x, y, s, past) => {
    const [u, v] = [x / GRID, y / GRID], [i, j] = [Math.floor(u), Math.floor(v)], [fx, fy] = [u - i, v - j];
    return mix(mix(corner(i, j, s, past), corner(i + 1, j, s, past), fx), mix(corner(i, j + 1, s, past), corner(i + 1, j + 1, s, past), fx), fy);
  };
}

/** Past both ends of the real road, lets the rest of it climb and fall with the land. */
function* carryOn(path: Path, land: Land, centre: (i: number) => readonly [number, number]): Work {
  const first = -path.first, last = first + Math.round(path.length);
  for (const [from, way] of [[first, -1], [last, 1]]) {
    const at = land(...centre(Math.min(path.count - 1, Math.max(0, from))));
    if (at === null) continue;
    const off = path.z[Math.min(path.count - 1, Math.max(0, from))] - at;
    let slope = 0;
    for (let i = from + way; i >= 0 && i < path.count; i += way) {
      if (overdue()) yield;
      // Looks ahead, and bends a little at a time, like a road would.
      const ahead = Math.min(path.count - 1, Math.max(0, i + way * 30)), there = land(...centre(ahead));
      const wanted = there === null ? 0 : Math.max(-STEEPEST, Math.min(STEEPEST, (there + off - path.z[i - way]) / 30));
      slope += Math.max(-0.002, Math.min(0.002, wanted - slope));
      path.z[i] = path.z[i - way] + slope;
    }
  }
}

/** Where two stretches of road lie close together, neither gets the full level strip. Returns half the gap between them, for every piece. */
function* giveRoom(all: Float64Array, count: number): Work<Float64Array> {
  const spare = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    if (overdue()) yield;
    let gap = Infinity;
    for (let j = 0; j < count; j += 2) {
      if (Math.abs(j - k) * PIECE < 50) continue;
      const apart = Math.hypot(all[j * KEPT] - all[k * KEPT], all[j * KEPT + 1] - all[k * KEPT + 1]);
      gap = Math.min(gap, apart - all[j * KEPT + 9] - all[k * KEPT + 9]);
    }
    spare[k] = Math.max(0.3, gap / 2);
    all[k * KEPT + 8] = Math.min(STRIP, spare[k] * 0.5);
  }
  // Narrower little by little, not in steps.
  for (const way of [1, -1]) for (let k = way > 0 ? 1 : count - 2; k >= 0 && k < count; k += way) {
    all[k * KEPT + 8] = Math.min(all[k * KEPT + 8], all[(k - way) * KEPT + 8] + PIECE * 0.2);
    spare[k] = Math.min(spare[k], spare[k - way] + PIECE * 0.4);
  }
  return spare;
}
