import { finish, overdue, type Work } from '../pieces';
import { mix, noise2, smoothstep } from '../random';
import { edgeAt, locate, pastEdge, roadHeight, wideAt, type Path, type Spot } from './path';
import { makeLand, type Land } from './land';
import { makeValley, type Valley } from './valley';

/**
 * One formula for the height of the ground everywhere: flat road, then a ploughed bank of snow or a worn
 * verge with a shallow ditch, the field beyond, and hills far off. The road strip, the wide terrain, the props and the camera all read it, which
 * is why nothing floats and nothing pokes through.
 */
export interface Ground {
  path: Path;
  /** False when the whole road is at one height. */
  hilly: boolean;
  /** True when it takes its shape from the real land. */
  real: boolean;
  /** How much of the snow lies there now, 0 to 1. Only the first few metres beside the road change height with it. */
  deep: number;
  /** Height anywhere. Pass `near`, a distance along the road, when you know it. */
  at(x: number, y: number, near?: number, deep?: number): number;
  /** Height when the spot along the road is already known. Cheap enough for every frame. */
  on(s: number, n: number, x: number, y: number, deep?: number): number;
  locate(x: number, y: number, near?: number): Spot;
  /** How much of a town it is beside the road, 0 to 1, for a distance along it and a side: below 0 is right, above is left. */
  town(s: number, side: number): number;
}

const BANK = 0.62;
const FIELD = 0.34;
const DITCH = 0.17;
/** In a town: the height of the kerb, and where the pavement behind it ends, in metres past the edge of the road. */
const KERB = 0.13, PAVEMENT = 2.05;
/** Towns begin and end over this many metres. */
const FADE = 24;

/** How much of a town it is, from 0 to 1: the same everywhere, or for a spot. */
export type Town = number | ((x: number, y: number) => number);

/** `hills` is how much the land away from the road rises and falls, 0 to 1. With the real `land` that decides instead. */
export const makeGround = (path: Path, seed: number, hills = 1, land?: Land, town: Town = 0): Ground => finish(groundInSteps(path, seed, hills, land, town));

/** The same, a piece at a time: along a long road with the real land under it, that takes a while. */
export function* groundInSteps(path: Path, seed: number, hills = 1, land?: Land, town: Town = 0): Work<Ground> {
  const spot: Spot = { s: 0, n: 0, dist: 0 };

  const hilly = !!land || path.z.some((z) => Math.abs(z - path.z[0]) > 0.01);
  const valley: Valley = land ? yield* makeLand(path, land, seed) : hilly ? yield* makeValley(path) : (_x, _y, s) => roadHeight(path, s);

  function rolling(x: number, y: number, dist: number): number {
    const near = smoothstep(7, 70, dist);
    const far = smoothstep(130, 620, dist);
    const dunes = noise2(x / 13, y / 13, seed + 1) * (0.04 + 0.08 * hills) * smoothstep(4, 14, dist);
    if (near === 0 || hills === 0 || land) return dunes;
    const gentle = noise2(x / 74, y / 74, seed + 2) * 2.6 + noise2(x / 31, y / 31, seed + 3) * 0.7;
    const high = hills * hills;
    if (far === 0) return dunes + gentle * near * hills;
    const ranges = (noise2(x / 420, y / 420, seed + 4) * 0.6 + 0.62) * 58 + noise2(x / 170, y / 170, seed + 5) * 13;
    return dunes + gentle * near * hills + ranges * far * high;
  }

  const built = yield* townAlong(path, town);

  /** The ploughed ridge beside the road, uneven along its length. */
  function bank(past: number, s: number, side: number): number {
    if (past <= 0) return 0;
    const lumps = noise2(s / 5.5, side * 7 + past * 0.35, seed + 6) * 0.5 + noise2(s / 1.7, side * 3 + past * 0.9, seed + 7) * 0.2;
    const top = BANK * (1 + lumps) * (1 - 0.4 * built(s, side));
    const reach = 1.35 + noise2(s / 9, side * 11, seed + 8) * 0.3;
    return mix(top * smoothstep(0, reach, past), FIELD, smoothstep(reach * 0.95, reach + 3.4, past));
  }

  /** The same strip without snow: a level shoulder, a shallow ditch, and up to the field. */
  function verge(past: number, s: number, side: number): number {
    if (past <= 0) return 0;
    const uneven = noise2(s / 7, side * 5 + past * 0.4, seed + 9);
    const open = mix(-0.035 * smoothstep(0, 0.5, past) - DITCH * (1 + uneven * 0.5) * smoothstep(0.5, 1.9, past), FIELD, smoothstep(2.2, 5 + uneven * 0.4, past));
    const street = smoothstep(0.4, 0.6, built(s, side));
    return street ? mix(open, mix(KERB * smoothstep(0, 0.12, past), FIELD, smoothstep(PAVEMENT, 5, past)), street) : open;
  }

  const beside = (past: number, s: number, side: number, deep: number) =>
    deep === 1 ? bank(past, s, side) : deep === 0 ? verge(past, s, side) : mix(verge(past, s, side), bank(past, s, side), deep);

  const ground: Ground = {
    path,
    hilly,
    real: !!land,
    deep: 1,
    on(s, n, x, y, deep = ground.deep) {
      const past = pastEdge(path, s, n);
      return valley(x, y, s, past) + beside(past, s, n < 0 ? -1 : 1, deep) + (past > 0 ? rolling(x, y, past) : 0);
    },
    at(x, y, near, deep = ground.deep) {
      locate(path, x, y, spot, near);
      const beyond = Math.max(pastEdge(path, spot.s, spot.n), spot.dist - wideAt(path, spot.s));
      return valley(x, y, spot.s, beyond) + beside(beyond, spot.s, spot.n < 0 ? -1 : 1, deep) + (beyond > 0 ? rolling(x, y, beyond) : 0);
    },
    locate: (x, y, near) => locate(path, x, y, spot, near),
    town: built,
  };
  return ground;
}

/** Asks how built up it is a little way off the road, every few metres on both sides, and blends that along it. */
function* townAlong(path: Path, town: Town): Work<Ground['town']> {
  if (typeof town === 'number') return () => town;
  const STEP = 4, ASIDE = 14, reach = FADE / STEP / 2, count = Math.ceil(path.count / STEP);
  const sides: Float32Array[] = [];
  for (const side of [-1, 1]) {
    const raw: number[] = [];
    for (let k = 0; k < count; k++) {
      if (overdue()) yield;
      const i = Math.min(path.count - 1, k * STEP), n = edgeAt(path, path.first + i, side) + side * ASIDE;
      raw.push(town(path.x[i] - Math.sin(path.psi[i]) * n, path.y[i] + Math.cos(path.psi[i]) * n));
    }
    yield;
    sides.push(Float32Array.from(raw, (_, k) => {
      const part = raw.slice(Math.max(0, k - reach), k + reach + 1);
      return part.reduce((sum, t) => sum + t, 0) / part.length;
    }));
  }
  return (s, side) => {
    const at = Math.min(count - 1.001, Math.max(0, (s - path.first) / STEP)), k = Math.floor(at), values = sides[side < 0 ? 0 : 1];
    return mix(values[k], values[k + 1], at - k);
  };
}

/** How far down the ground goes here when the snow melts. Things that stand on it go down with it. */
export const melts = (ground: Ground, s: number, n: number, x: number, y: number) => ground.on(s, n, x, y, 1) - ground.on(s, n, x, y, 0);
